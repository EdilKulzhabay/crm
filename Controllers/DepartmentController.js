import mongoose from "mongoose";
import Department from "../Models/Department.js";
import DepartmentHistory from "../Models/DepartmentHistory.js";
import Queue from "../Models/Queue.js";
import User from "../Models/User.js";
import CourierAggregator from "../Models/CourierAggregator.js";
import bcrypt from "bcrypt";
import { sendEmailAboutAggregator } from "./SendEmailOrder.js";
import {
    BottleInputError,
    OPERATIONS,
    parseBottleCounts,
    parseAdjustmentCounts,
    parseLimitCounts,
    limitChange,
    expectedLimitGuard,
    parseComment,
    operationForDepartment,
    deletableOperationsFor,
    historyStatusFilter,
    departmentTotalsGroup,
} from "../utils/departmentBottles.js";
import { bottleLedger, FranchiseeNotFoundError, FRANCHISEE_ROLE } from "../utils/departmentBottleLedger.js";
import AquaMarket from "../Models/AquaMarket.js";
import AquaMarketHistory from "../Models/AquaMarketHistory.js";
import {
    REALIZATION_HINT_GROUP,
    realizationHintMatch,
    resolveHintPeriod,
    summarizeRealizationRows,
} from "../utils/realizedBottles.js";
import { parseReportRange } from "../utils/bottleReport.js";
import { loadBottleReport } from "../utils/bottleReportLoader.js";
import { activeFranchiseeFilter } from "../utils/franchiseeFilter.js";
import Order from "../Models/Order.js";
import { shortfallOrdersMatch, toShortfallOrderRow } from "../utils/orderEmptyBottles.js";

// Маппинг между франчайзи и курьерами по fullName
const franchiseeCourierMapping = {
    'Сапарбаев Бекет': 'Бекет Сапарбаев',
    'Яковлев Василий': 'Василий Яковлев',
    'Таскын Абикен': 'Тасқын Әбікен',
    // 'Таскын Абикен': 'Идрис Межидов ',
    'Сандыбаев Айдынбек': 'Айдынбек Сандыбаев',
    'Кудайберди Кулжабай': 'Кұдайберді Медетұлы'
};

export const addDepartment = async (req, res) => {
    try {
        const { fullName, userName, receiving } = req.body;

        const candidate = await Department.findOne({ userName });

        if (candidate) {
            return res.status(409).json({
                success: false,
                message: "Сотрудник цеха с таким именем уже существует",
            });
        }

        const salt = await bcrypt.genSalt(10);
        const hash = await bcrypt.hash(req.body.password, salt);

        const doc = new Department({
            fullName,
            password: hash,
            userName,
            receiving
        });

        await doc.save();

        res.json({
            success: true,
            message: "Сотрудник цеха успешно добавлен",
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

export const getDepartments = async (req, res) => {
    try {
        const departments = await Department.find().select("-password").lean()

        res.json({departments})
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
}

export const getDepartmentData = async (req, res) => {
    try {
        const { id } = req.body
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ success: false, message: "Неверный сотрудник" });
        }
        const department = await Department.findById(id).select("-password").lean();
        if (!department) {
            return res.status(404).json({ success: false, message: "Сотрудник не найден" });
        }

        res.json({department})
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
}

const EDITABLE_DEPARTMENT_FIELDS = Object.freeze(["fullName", "userName"]);
const MAX_DEPARTMENT_FIELD_LENGTH = 100;

export const updateDepartmentData = async (req, res) => {
    try {
        const { departmentId, field, value } = req.body;
        // Из CRM меняются только эти поля (DepartmentPage); пароль, роль и прочее — нет
        if (!EDITABLE_DEPARTMENT_FIELDS.includes(field)) {
            return res.status(400).json({ success: false, message: "Это поле нельзя изменить" });
        }
        const trimmed = typeof value === "string" ? value.trim() : "";
        if (!trimmed || trimmed.length > MAX_DEPARTMENT_FIELD_LENGTH) {
            return res.status(400).json({ success: false, message: "Введите значение до 100 символов" });
        }
        if (!mongoose.Types.ObjectId.isValid(departmentId)) {
            return res.status(400).json({ success: false, message: "Неверный сотрудник" });
        }

        const department = await Department.findByIdAndUpdate(departmentId, { $set: { [field]: trimmed } });
        if (!department) {
            return res.status(404).json({ success: false, message: "Сотрудник не найден" });
        }

        res.json({ success: true, message: "Данные успешно изменены" });
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
}

export const deleteDepartment = async (req, res) => {
    try {
        const { id } = req.body
        const delRes = await Department.findByIdAndDelete(id);

        if (!delRes) {
            return res.status(400).json({
                success: false,
                message: "Не удалось удалить сотрудника",
            });
        }
        res.json({
            success: true,
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
}

const sendBottleError = (res, error, context) => {
    if (error instanceof BottleInputError || error instanceof FranchiseeNotFoundError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    console.error(`[${context}]`, error);
    return res.status(500).json({ success: false, message: "Что-то пошло не так" });
};

function parseFranchiseeId(franchisee) {
    if (!mongoose.isValidObjectId(franchisee)) {
        throw new BottleInputError("Не выбран франчайзи");
    }
    return franchisee;
}

/** Выданные франчайзи полные бутыли сразу попадают к его курьеру (если он есть в маппинге) */
async function addGivenBottlesToMappedCourier(franchiseeName, counts) {
    const courierFullName = franchiseeCourierMapping[franchiseeName];
    if (!courierFullName) return;

    const courier = await CourierAggregator.findOneAndUpdate(
        { fullName: courierFullName },
        { $inc: { capacity12: counts.b12kol, capacity19: counts.b19kol } },
        { new: true }
    ).select("_id").lean();

    if (!courier) {
        console.warn(`[departmentAction] курьер ${courierFullName} для франчайзи ${franchiseeName} не найден`);
        return;
    }
    sendEmailAboutAggregator(process.env.SENDINFOTOEMAIL, "bottles", `${courierFullName} отпустили бутыли`);
}

/**
 * Цех отпускает полные (department.receiving = false) или принимает пустые (true).
 * Тип операции берётся из профиля сотрудника цеха, а не из запроса.
 * Выдача сверх лимита проходит, но помечается (overLimit) — это видно в ответе и в истории.
 */
export const departmentAction = async (req, res) => {
    try {
        const franchiseeId = parseFranchiseeId(req.body.franchisee);
        const counts = parseBottleCounts(req.body.data);
        const operation = operationForDepartment(req.department);

        const { history, franchisee } = await bottleLedger.record({
            operation,
            franchiseeId,
            counts,
            departmentId: req.department._id,
        });

        if (operation === OPERATIONS.give) {
            // Бутыли франчайзи уже учтены: сбой у курьера не должен отменять операцию и провоцировать повтор
            await addGivenBottlesToMappedCourier(franchisee.fullName, counts).catch((error) =>
                console.error("[departmentAction] не удалось обновить курьера:", error)
            );
        }

        return res.json({ success: true, overLimit: history.overLimit, limitAfter: history.limitAfter });
    } catch (error) {
        return sendBottleError(res, error, "departmentAction");
    }
}

/**
 * Брак: франчайзи сдал бракованные бутыли. Лимит −N, пустые на руках −N, счётчик брака +N.
 * Записывает приёмщик цеха или суперадмин (тогда он — автор операции).
 */
export const departmentDefect = async (req, res) => {
    try {
        if (req.department && req.department.receiving !== true) {
            return res.status(403).json({ success: false, message: "Брак записывает приёмщик" });
        }
        const franchiseeId = parseFranchiseeId(req.body.franchisee);
        const counts = parseBottleCounts(req.body.data);

        const { history } = await bottleLedger.record({
            operation: OPERATIONS.defect,
            franchiseeId,
            counts,
            departmentId: req.department?._id ?? null,
            authorId: req.department ? null : req.userId,
        });

        return res.json({ success: true, limitAfter: history.limitAfter });
    } catch (error) {
        return sendBottleError(res, error, "departmentDefect");
    }
}

/**
 * Ручная корректировка лимита «доступно к получению» суперадмином: ±N с обязательной причиной.
 * Например, курьеры продали бутыли франчайзи, деньги ушли админу — франчайзи может забрать больше.
 */
export const adjustFranchiseeBottleLimit = async (req, res) => {
    try {
        const franchiseeId = parseFranchiseeId(req.body.franchisee);
        const counts = parseAdjustmentCounts(req.body.data);
        const comment = parseComment(req.body.comment);

        const { history } = await bottleLedger.record({
            operation: OPERATIONS.adjustment,
            franchiseeId,
            counts,
            authorId: req.userId,
            comment,
        });

        return res.json({ success: true, limitAfter: history.limitAfter });
    } catch (error) {
        return sendBottleError(res, error, "adjustFranchiseeBottleLimit");
    }
}

const LIMIT_CONFLICT_MESSAGE = "Лимит уже изменился (пока страница была открыта). Обновите страницу и введите значение заново";

/**
 * Суперадмин вводит итоговое значение «доступно к получению». В истории это корректировка на разницу
 * (target − expected) с автоматической причиной «было → стало». expected — значение, которое видел
 * суперадмин: если лимит за это время изменился (цех выдал/принял), запрос отклоняется с 409.
 */
export const setFranchiseeBottleLimit = async (req, res) => {
    try {
        const franchiseeId = parseFranchiseeId(req.body.franchisee);
        const expected = parseLimitCounts(req.body.expected, "Текущий лимит");
        const target = parseLimitCounts(req.body.target, "Новый лимит");
        const { counts, comment: autoComment } = limitChange({ expected, target });
        const reason = req.body.comment ? parseComment(req.body.comment) : "";
        const comment = reason ? `${autoComment}. ${reason}` : autoComment;

        const { history } = await bottleLedger.record({
            operation: OPERATIONS.adjustment,
            franchiseeId,
            counts,
            authorId: req.userId,
            comment,
            guard: expectedLimitGuard(expected),
            conflictMessage: LIMIT_CONFLICT_MESSAGE,
        });

        return res.json({ success: true, limitAfter: history.limitAfter });
    } catch (error) {
        return sendBottleError(res, error, "setFranchiseeBottleLimit");
    }
}

/**
 * Подсказка суперадмину перед корректировкой лимита: сколько бутылей курьеры реализовали
 * из аквамаркетов франчайзи за период (по умолчанию — с последней корректировки).
 */
export const getFranchiseeRealizationHint = async (req, res) => {
    try {
        const franchiseeId = parseFranchiseeId(req.body.franchisee);
        const [lastAdjustment, aquaMarkets] = await Promise.all([
            DepartmentHistory.findOne({ franchisee: franchiseeId, operation: OPERATIONS.adjustment })
                .sort({ createdAt: -1 })
                .select("createdAt data comment")
                .lean(),
            AquaMarket.find({ franchisee: franchiseeId }).select("_id").lean(),
        ]);
        const period = resolveHintPeriod(req.body, lastAdjustment?.createdAt ?? null, new Date());

        const rows = aquaMarkets.length === 0 ? [] : await AquaMarketHistory.aggregate([
            { $match: realizationHintMatch(aquaMarkets.map(({ _id }) => _id), period) },
            { $group: REALIZATION_HINT_GROUP },
        ]);

        return res.json({
            success: true,
            period,
            aquaMarketCount: aquaMarkets.length,
            lastAdjustment,
            ...summarizeRealizationRows(rows),
        });
    } catch (error) {
        return sendBottleError(res, error, "getFranchiseeRealizationHint");
    }
}

const DEFAULT_COMPENSATION_COMMENT = "Возмещение невозвращённых клиентами бутылей";

/**
 * Возмещение франчайзи бутылей, которые клиенты не вернули курьерам: «к возмещению» −N, лимит +N.
 * Больше накопленного возместить нельзя (проверяется атомарно в bottleLedger).
 */
export const compensateFranchiseeBottles = async (req, res) => {
    try {
        const franchiseeId = parseFranchiseeId(req.body.franchisee);
        const counts = parseBottleCounts(req.body.data);
        const comment = req.body.comment ? parseComment(req.body.comment) : DEFAULT_COMPENSATION_COMMENT;

        const { history } = await bottleLedger.record({
            operation: OPERATIONS.compensation,
            franchiseeId,
            counts,
            authorId: req.userId,
            comment,
        });
        return res.json({ success: true, limitAfter: history.limitAfter });
    } catch (error) {
        return sendBottleError(res, error, "compensateFranchiseeBottles");
    }
}

const MAX_SHORTFALL_ROWS = 300;

/** Заказы за период, где клиент вернул пустых меньше, чем получил полных, ещё не просмотренные (суперадмин) */
export const getEmptyShortfallOrders = async (req, res) => {
    try {
        const range = parseReportRange(req.body.startDate, req.body.endDate);
        const orders = await Order.find(shortfallOrdersMatch(range))
            .select("_id deliveredTime products emptyBottles address.actual client franchisee courierAggregator")
            .populate("client", "fullName userName")
            .populate("franchisee", "fullName")
            .populate("courierAggregator", "fullName")
            .sort({ deliveredTime: -1 })
            .limit(MAX_SHORTFALL_ROWS + 1)
            .lean();

        const isTruncated = orders.length > MAX_SHORTFALL_ROWS;
        const rows = orders.slice(0, MAX_SHORTFALL_ROWS).map(toShortfallOrderRow);
        return res.json({ success: true, orders: rows, isTruncated });
    } catch (error) {
        return sendBottleError(res, error, "getEmptyShortfallOrders");
    }
}

/** «Просмотрено»: заказ пропадает из списка недостачи пустых (данные заказа не меняются) */
export const markShortfallOrderReviewed = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.body.orderId)) throw new BottleInputError("Заказ не найден");
        const result = await Order.updateOne(
            { _id: req.body.orderId, shortfallReviewedAt: null },
            { $set: { shortfallReviewedAt: new Date() } },
        );
        if (result.matchedCount === 0 && !(await Order.exists({ _id: req.body.orderId }))) {
            return res.status(404).json({ success: false, message: "Заказ не найден" });
        }
        return res.json({ success: true });
    } catch (error) {
        return sendBottleError(res, error, "markShortfallOrderReviewed");
    }
}

/** Отчёт по бутылям за период по всем франчайзи и их аквамаркетам (суперадмин) */
export const getBottleReport = async (req, res) => {
    try {
        const range = parseReportRange(req.body.startDate, req.body.endDate);
        const report = await loadBottleReport({ range });
        return res.json({ success: true, ...report });
    } catch (error) {
        return sendBottleError(res, error, "getBottleReport");
    }
}

export const departmentSkip = async (req, res) => {
    try {
        const firstDoc = await Queue.findOne() // Assuming sorting by _id brings the oldest to the top

        if (!firstDoc) {
            console.log("No document found in the queue.");
            return res.json({
                success: false
            });
        }

        await Queue.deleteOne({ _id: firstDoc._id });

        const newDoc = new Queue(firstDoc.toObject());
        await newDoc.save();

        res.json({
            success: true
        })
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
}

export const getFirstQueue = async (req, res) => {
    try {
        const queue = await Queue.findOne({})

        let franchisee = null
        if (queue) {
            const id = queue.franchisee
            franchisee = await User.findById(id).select("_id fullName b12kol b19kol").lean()
        }

        if (franchisee === null) {
            return res.json({
                success: false
            })
        }

        res.json({
            success: true,
            franchisee
        })
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
}

/** Связанные документы для истории — только имена (без паролей и прочих полей) */
const populateHistory = (query) => query
    .populate("department", "fullName")
    .populate("franchisee", "fullName")
    .populate("author", "fullName")

export const getDepartmentHistory = async (req, res) => {
    try {
        const {startDate, endDate, franchisee, status} = req.body
        const eDate = new Date(`${endDate}T23:59:59`)

        const filter = {
            "createdAt": { $gte: startDate, $lte: eDate },
        };

        if (franchisee !== "all") {
            filter.franchisee = franchisee
        }

        Object.assign(filter, historyStatusFilter(status))

        const history = await populateHistory(DepartmentHistory.find(filter).sort({ createdAt: -1 })).lean()

        res.json({history})
    } catch (error) {
        return sendBottleError(res, error, "getDepartmentHistory");
    }
}

export const getDepartmentInfo = async (req, res) => {
    try {
        const {startDate, endDate} = req.body

        const sDate = new Date(startDate);
        sDate.setHours(0, 0, 0, 0);

        const eDate = new Date(endDate);
        eDate.setHours(23, 59, 59, 999);


        const filter = {
            createdAt: { $gte: sDate, $lte: eDate },
        }

        const stats = await DepartmentHistory.aggregate([
            { $match: filter },
            {
                $group: { _id: null, ...departmentTotalsGroup() }
            }
        ])

        const franchisees = await User.find(activeFranchiseeFilter()).select("_id fullName b12kol b19kol defective")

        res.json({franchisees, stats: stats[0] || {}})
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
}

export const getDepartmentInfoFranchisee = async (req, res) => {
    try {
        const {id, date} = req.body

        const today = new Date(date);
        today.setHours(0, 0, 0, 0);

        const tomorrow = new Date(today);
        tomorrow.setDate(today.getDate() + 1);
        tomorrow.setHours(0, 0, 0, 0);

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({ success: false, message: "Неверный идентификатор франчайзи" });
        }
        const franchisee = await User.findById(id).select("-password").lean()
        if (!franchisee) {
            return res.status(404).json({ success: false, message: "Франчайзи не найден" });
        }

        const filter = {
            franchisee: new mongoose.Types.ObjectId(id),
            createdAt: { $gte: today, $lte: tomorrow },
        }

        const stats = await DepartmentHistory.aggregate([
            { $match: filter },
            {
                $group: { _id: null, ...departmentTotalsGroup() }
            }
        ])

        const history = await populateHistory(DepartmentHistory.find(filter).sort({ createdAt: -1 })).lean()

        if (stats.length > 0){
            const {_id, ...bottles} = stats[0]
            const info = {...franchisee, ...bottles}
            return res.json({info, history})
        }

        res.json({info: franchisee, history})
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
}

/**
 * Удаляет операцию и откатывает её у франчайзи ровно теми полями, которые она меняла (utils/departmentBottleLedger.js).
 * Приёмщик удаляет приёмки и брак, выдающий — выдачи, суперадмин — любые (в т.ч. корректировки).
 */
export const deleteDepartmentHistory = async (req, res) => {
    try {
        const { id } = req.body
        if (!mongoose.isValidObjectId(id)) {
            throw new BottleInputError("Неверный идентификатор операции");
        }

        const removed = await bottleLedger.remove({ id, allowedOperations: deletableOperationsFor(req.department) });
        if (!removed) {
            return res.status(404).json({ success: false, message: "Операция не найдена или уже удалена" });
        }

        res.json({
            success: true,
            message: "Удаление прошло успешно"
        })
    } catch (error) {
        return sendBottleError(res, error, "deleteDepartmentHistory");
    }
}

export const getReceivHistory = async (req, res) => {
    try {
        const {id} = req.body
        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({ success: false, message: "Неверный идентификатор франчайзи" });
        }

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const tomorrow = new Date(today);
        tomorrow.setDate(today.getDate() + 1);
        tomorrow.setHours(0, 0, 0, 0);

        const filter = {
            franchisee: new mongoose.Types.ObjectId(id),
            createdAt: { $gte: today, $lte: tomorrow },
            operation: { $in: deletableOperationsFor(req.department) },
        }

        const history = await populateHistory(DepartmentHistory.find(filter).sort({ createdAt: -1 })).lean()

        res.json({history})
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
}

// Функция для синхронизации данных между франчайзи и курьерами
export const syncFranchiseeCourierData = async (req, res) => {
    try {
        let syncResults = [];
        
        for (const [franchiseeName, courierName] of Object.entries(franchiseeCourierMapping)) {
            // Находим франчайзи
            const franchisee = await User.findOne({ fullName: franchiseeName });
            if (!franchisee) {
                syncResults.push({
                    franchisee: franchiseeName,
                    courier: courierName,
                    status: 'error',
                    message: 'Франчайзи не найден'
                });
                continue;
            }
            
            // Находим курьера
            const courier = await CourierAggregator.findOne({ fullName: courierName });
            if (!courier) {
                syncResults.push({
                    franchisee: franchiseeName,
                    courier: courierName,
                    status: 'error',
                    message: 'Курьер не найден'
                });
                continue;
            }
            
            // Синхронизируем данные
            const oldCapacity12 = courier.capacity12 || 0;
            const oldCapacity19 = courier.capacity19 || 0;
            
            courier.capacity12 = franchisee.b12kol || 0;
            courier.capacity19 = franchisee.b19kol || 0;
            
            await courier.save();
            
            syncResults.push({
                franchisee: franchiseeName,
                courier: courierName,
                status: 'success',
                changes: {
                    capacity12: { old: oldCapacity12, new: courier.capacity12 },
                    capacity19: { old: oldCapacity19, new: courier.capacity19 }
                }
            });
        }
        
        res.json({
            success: true,
            message: 'Синхронизация завершена',
            results: syncResults
        });
        
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Ошибка при синхронизации данных",
            error: error.message
        });
    }
};