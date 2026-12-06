/**
 * Учёт бутылей между цехом (ДП) и франчайзи (ФР) — чистые правила, без обращения к базе.
 *
 * User.b12kol / User.b19kol — сколько полных бутылей франчайзи ещё может забрать («доступно к получению»).
 * Может уйти в минус: выдачу сверх лимита не блокируем, а помечаем (DepartmentHistory.overLimit).
 * User.defective — сколько бракованных бутылей франчайзи сдал за всё время.
 *
 * Операции (DepartmentHistory.operation):
 *   give       — цех отпустил полные:      лимит −N, полные на руках +N
 *   receive    — цех принял пустые:        лимит +N, пустые на руках −N
 *   defect     — цех принял брак:          лимит −N, пустые на руках −N, брак +N
 *   adjustment — суперадмин поправил лимит (±N, с причиной), остатки не меняются
 */

export const OPERATIONS = Object.freeze({
    give: "give",
    receive: "receive",
    defect: "defect",
    adjustment: "adjustment",
    // Суперадмин возмещает франчайзи бутыли, которые клиенты не вернули курьерам (User.bottlesToCompensate)
    compensation: "compensation",
});
export const OPERATION_VALUES = Object.freeze(Object.values(OPERATIONS));

export const BOTTLE_KEYS = Object.freeze(["b12kol", "b19kol"]);
/** Защита от опечаток при вводе (лишние нули), а не бизнес-ограничение */
export const MAX_BOTTLES_PER_OPERATION = 100000;
export const MAX_COMMENT_LENGTH = 500;

const SIZE_BY_KEY = Object.freeze({ b12kol: "b12", b19kol: "b19" });

/** Как операция меняет франчайзи: знак лимита и какие счётчики (с каким знаком) двигаются вместе с ним */
const OPERATION_EFFECTS = Object.freeze({
    [OPERATIONS.give]: { limitSign: -1, counters: { fullBottles: 1 } },
    [OPERATIONS.receive]: { limitSign: 1, counters: { emptyBottles: -1 } },
    [OPERATIONS.defect]: { limitSign: -1, counters: { emptyBottles: -1, defective: 1 } },
    [OPERATIONS.adjustment]: { limitSign: 1, counters: {} },
    [OPERATIONS.compensation]: { limitSign: 1, counters: { bottlesToCompensate: -1 }, guardCounter: "bottlesToCompensate" },
});

/** Статус фильтра истории в CRM → операция */
const HISTORY_STATUS_OPERATIONS = Object.freeze({
    receiving: OPERATIONS.receive,
    giving: OPERATIONS.give,
    defect: OPERATIONS.defect,
    adjustment: OPERATIONS.adjustment,
    compensation: OPERATIONS.compensation,
});

export class BottleInputError extends Error {
    constructor(message) {
        super(message);
        this.name = "BottleInputError";
        this.statusCode = 400;
    }
}

/** Данные устарели (например, лимит изменился, пока страница была открыта) */
export class BottleConflictError extends BottleInputError {
    constructor(message) {
        super(message);
        this.name = "BottleConflictError";
        this.statusCode = 409;
    }
}

function toInteger(value) {
    if (value === undefined || value === null || value === "") return 0;
    const number = typeof value === "string" ? Number(value.trim()) : value;
    if (!Number.isInteger(number)) {
        throw new BottleInputError("Количество бутылей должно быть целым числом");
    }
    if (Math.abs(number) > MAX_BOTTLES_PER_OPERATION) {
        throw new BottleInputError(`Количество бутылей не может быть больше ${MAX_BOTTLES_PER_OPERATION}`);
    }
    return number;
}

function parseCounts(data, { allowNegative }) {
    const source = data && typeof data === "object" ? data : {};
    const counts = Object.fromEntries(BOTTLE_KEYS.map((key) => [key, toInteger(source[key])]));
    if (!allowNegative && BOTTLE_KEYS.some((key) => counts[key] < 0)) {
        throw new BottleInputError("Количество бутылей должно быть целым неотрицательным числом");
    }
    if (BOTTLE_KEYS.every((key) => counts[key] === 0)) {
        throw new BottleInputError("Укажите количество бутылей");
    }
    return counts;
}

/**
 * Количества для выдачи / приёма / брака: целые ≥ 0, хотя бы одно > 0.
 * @param {unknown} data — { b12kol, b19kol } из запроса
 * @returns {{ b12kol: number, b19kol: number }}
 */
export function parseBottleCounts(data) {
    return parseCounts(data, { allowNegative: false });
}

/** Корректировка лимита: целые со знаком, хотя бы одно ≠ 0 */
export function parseAdjustmentCounts(data) {
    return parseCounts(data, { allowNegative: true });
}

/**
 * Итоговое значение лимита «доступно к получению»: целые со знаком (лимит бывает отрицательным), 0 допустим.
 * @param {unknown} data — { b12kol, b19kol }
 * @param {string} label — для сообщения об ошибке
 */
export function parseLimitCounts(data, label) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new BottleInputError(`${label}: неверный формат`);
    }
    return Object.fromEntries(BOTTLE_KEYS.map((key) => [key, toInteger(data[key])]));
}

const SIZE_LABELS = Object.freeze({ b12kol: "12,5 л", b19kol: "18,9 л" });

/**
 * Ручная установка лимита как корректировка на разницу: target − expected (expected — что видел суперадмин).
 * @returns {{ counts: {b12kol: number, b19kol: number}, comment: string }}
 */
export function limitChange({ expected, target }) {
    const counts = Object.fromEntries(BOTTLE_KEYS.map((key) => [key, target[key] - expected[key]]));
    const changed = BOTTLE_KEYS.filter((key) => counts[key] !== 0);
    if (changed.length === 0) throw new BottleInputError("Значение не изменилось");
    const details = changed.map((key) => `${SIZE_LABELS[key]} ${expected[key]} → ${target[key]}`).join(", ");
    return { counts, comment: `Установлено вручную: ${details}` };
}

/** Условие «лимит не изменился»: 0 совпадает и с отсутствующим полем (франчайзи до введения лимита) */
export function expectedLimitGuard(expected) {
    return Object.fromEntries(BOTTLE_KEYS.map((key) => [key, expected[key] === 0 ? { $in: [0, null] } : expected[key]]));
}

/** Причина корректировки — обязательна */
export function parseComment(comment) {
    const text = typeof comment === "string" ? comment.trim() : "";
    if (!text) throw new BottleInputError("Укажите причину");
    if (text.length > MAX_COMMENT_LENGTH) {
        throw new BottleInputError(`Причина не может быть длиннее ${MAX_COMMENT_LENGTH} символов`);
    }
    return text;
}

/** Сотрудник цеха с receiving = true принимает пустые, остальные отпускают полные */
export function operationForDepartment(department) {
    return department?.receiving === true ? OPERATIONS.receive : OPERATIONS.give;
}

/**
 * Изменения франчайзи для $inc от одной операции.
 * @param {string} operation — одно из OPERATIONS
 * @param {{ b12kol?: number, b19kol?: number }} counts
 * @returns {Record<string, number>}
 */
export function franchiseeDeltaFor(operation, counts) {
    const effect = OPERATION_EFFECTS[operation];
    if (!effect) throw new Error(`Неизвестная операция с бутылями: ${operation}`);

    return BOTTLE_KEYS.reduce((delta, key) => {
        const count = counts?.[key] || 0;
        const counterChanges = Object.fromEntries(
            Object.entries(effect.counters).map(([counter, sign]) => [`${counter}.${SIZE_BY_KEY[key]}`, sign * count])
        );
        return { ...delta, [key]: effect.limitSign * count, ...counterChanges };
    }, {});
}

/**
 * Условия для фильтра findOneAndUpdate: счётчика guardCounter должно хватать на операцию
 * (возместить можно не больше накопленного). Для операций без guardCounter — {}.
 */
export function franchiseeGuardFor(operation, counts) {
    const counter = OPERATION_EFFECTS[operation]?.guardCounter;
    if (!counter) return {};
    return Object.fromEntries(
        BOTTLE_KEYS.filter((key) => (counts?.[key] || 0) > 0)
            .map((key) => [`${counter}.${SIZE_BY_KEY[key]}`, { $gte: counts[key] }])
    );
}

/** Обратные изменения: откат операции при её удалении */
export function invertDelta(delta) {
    return Object.fromEntries(Object.entries(delta).map(([field, value]) => [field, -value]));
}

/** Выдача ушла за лимит: по какому-то из выданных размеров лимит после операции < 0 */
export function isOverLimit(operation, counts, limitAfter) {
    if (operation !== OPERATIONS.give) return false;
    return BOTTLE_KEYS.some((key) => (counts[key] || 0) > 0 && (limitAfter?.[key] ?? 0) < 0);
}

/**
 * Какие операции может удалить пользователь. null — любые (суперадмин).
 * Приёмщик — приёмки и брак, выдающий — выдачи. Корректировки удаляет только суперадмин.
 */
export function deletableOperationsFor(department) {
    if (!department) return null;
    return department.receiving === true ? [OPERATIONS.receive, OPERATIONS.defect] : [OPERATIONS.give];
}

/** Фильтр истории по статусу из CRM ("all" | "receiving" | "giving" | "defect" | "adjustment") */
export function historyStatusFilter(status) {
    if (!status || status === "all") return {};
    const operation = HISTORY_STATUS_OPERATIONS[status];
    if (!operation) throw new BottleInputError("Неизвестный статус истории");
    return { operation };
}

const dataValue = (key) => ({ $ifNull: [`$data.${key}`, 0] });
const sumFor = (operation, key) => ({ $sum: { $cond: [{ $eq: ["$operation", operation] }, dataValue(key), 0] } });

/** Поля $group: сколько полных франчайзи забрал из цеха */
export function tookAwayTotalsGroup() {
    return {
        totalTookAwayB12: sumFor(OPERATIONS.give, "b12kol"),
        totalTookAwayB19: sumFor(OPERATIONS.give, "b19kol"),
    };
}

/** Поля $group: итоги по каждой операции и размеру */
export function departmentTotalsGroup() {
    return {
        totalGivenB12: sumFor(OPERATIONS.give, "b12kol"),
        totalGivenB19: sumFor(OPERATIONS.give, "b19kol"),
        totalReceivedB12: sumFor(OPERATIONS.receive, "b12kol"),
        totalReceivedB19: sumFor(OPERATIONS.receive, "b19kol"),
        totalDefectB12: sumFor(OPERATIONS.defect, "b12kol"),
        totalDefectB19: sumFor(OPERATIONS.defect, "b19kol"),
        totalAdjustmentB12: sumFor(OPERATIONS.adjustment, "b12kol"),
        totalAdjustmentB19: sumFor(OPERATIONS.adjustment, "b19kol"),
        totalCompensationB12: sumFor(OPERATIONS.compensation, "b12kol"),
        totalCompensationB19: sumFor(OPERATIONS.compensation, "b19kol"),
    };
}
