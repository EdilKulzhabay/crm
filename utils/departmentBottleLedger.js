import User from "../Models/User.js";
import DepartmentHistory from "../Models/DepartmentHistory.js";
import { BOTTLE_KEYS, BottleConflictError, BottleInputError, franchiseeDeltaFor, franchiseeGuardFor, invertDelta, isOverLimit } from "./departmentBottles.js";

// Франчайзи в CRM — пользователь с ролью "admin"
export const FRANCHISEE_ROLE = "admin";

export class FranchiseeNotFoundError extends Error {
    constructor() {
        super("Франчайзи не найден");
        this.name = "FranchiseeNotFoundError";
        this.statusCode = 404;
    }
}

export const defaultBottleLedgerRepository = {
    /** Атомарный $inc только у франчайзи (и только если выполнен guard); возвращает лимиты после изменения или null */
    incFranchisee: (franchiseeId, delta, guard = {}) =>
        User.findOneAndUpdate({ _id: franchiseeId, role: FRANCHISEE_ROLE, ...guard }, { $inc: delta }, { new: true })
            .select("_id fullName b12kol b19kol")
            .lean(),
    franchiseeExists: async (franchiseeId) => Boolean(await User.exists({ _id: franchiseeId, role: FRANCHISEE_ROLE })),
    revertFranchisee: (franchiseeId, delta) => User.updateOne({ _id: franchiseeId }, { $inc: delta }),
    createHistory: async (doc) => (await DepartmentHistory.create(doc)).toObject(),
    /** Удаление первым шагом: повторный запрос не найдёт запись и не откатит её второй раз */
    deleteHistory: (filter) => DepartmentHistory.findOneAndDelete(filter).lean(),
    restoreHistory: (doc) => DepartmentHistory.collection.insertOne(doc),
};

/**
 * Запись и откат операций с бутылями франчайзи. Без транзакций (как и остальной проект):
 * сначала атомарный $inc франчайзи, затем запись в истории; если запись не создалась — $inc откатывается.
 */
export function createBottleLedger(repository = defaultBottleLedgerRepository) {
    return {
        /**
         * @param {{ operation: string, franchiseeId: unknown, counts: {b12kol: number, b19kol: number},
         *           departmentId?: unknown, authorId?: unknown, comment?: string }} params
         * @returns {Promise<{ history: object, franchisee: { _id: unknown, fullName: string, b12kol: number, b19kol: number } }>}
         */
        async record({
            operation, franchiseeId, counts, departmentId = null, authorId = null, comment = "",
            guard: extraGuard = {}, conflictMessage = null,
        }) {
            const delta = franchiseeDeltaFor(operation, counts);
            // extraGuard — условия вызывающего (например, лимит не изменился с момента, как его видели)
            const guard = { ...franchiseeGuardFor(operation, counts), ...extraGuard };
            const franchisee = await repository.incFranchisee(franchiseeId, delta, guard);
            if (!franchisee) {
                const isGuarded = Object.keys(guard).length > 0;
                if (isGuarded && (await repository.franchiseeExists(franchiseeId))) {
                    if (conflictMessage) throw new BottleConflictError(conflictMessage);
                    throw new BottleInputError("Нельзя возместить больше, чем накоплено к возмещению");
                }
                throw new FranchiseeNotFoundError();
            }

            const limitAfter = Object.fromEntries(BOTTLE_KEYS.map((key) => [key, franchisee[key] ?? 0]));
            try {
                const history = await repository.createHistory({
                    operation,
                    franchisee: franchiseeId,
                    department: departmentId,
                    author: authorId,
                    comment,
                    data: counts,
                    overLimit: isOverLimit(operation, counts, limitAfter),
                    limitAfter,
                });
                return { history, franchisee };
            } catch (error) {
                await repository.revertFranchisee(franchiseeId, invertDelta(delta));
                throw error;
            }
        },

        /**
         * Удаляет операцию и откатывает её у франчайзи. null — записи нет, она уже удалена
         * или её тип не входит в allowedOperations (null — любые).
         */
        async remove({ id, allowedOperations }) {
            const filter = allowedOperations ? { _id: id, operation: { $in: allowedOperations } } : { _id: id };
            const history = await repository.deleteHistory(filter);
            if (!history) return null;

            try {
                await repository.revertFranchisee(history.franchisee, invertDelta(franchiseeDeltaFor(history.operation, history.data)));
            } catch (error) {
                // Откат не прошёл — возвращаем запись, чтобы история и счётчики не разошлись
                await repository.restoreHistory(history);
                throw error;
            }
            return history;
        },
    };
}

export const bottleLedger = createBottleLedger();
