import { parseAlmatyDayRange } from "./almatyDateRange.js";
import { BottleInputError } from "./departmentBottles.js";

/**
 * «Реализованные» бутыли: курьер закрыл заказ, и бутыли, взятые им в аквамаркете (FIFO bottleQueue),
 * считаются проданными за франчайзи этого аквамаркета. Каждое закрытие пишется в AquaMarketHistory
 * с actionType "realized" — по этим записям суперадмин видит, на сколько поднять лимит франчайзи.
 */

export const REALIZED_ACTION = "realized";
/** Действия курьеров с аквамаркетом, из которых собирается подсказка */
const HINT_ACTIONS = Object.freeze([REALIZED_ACTION, "giving", "receiving"]);

/**
 * @param {{ updates: Array<{aquaMarketId: unknown, franchiseeId?: unknown, b12: number, b19: number}>, orderId: unknown, courierId: unknown }} params
 * @returns {object[]} документы AquaMarketHistory для insertMany
 */
export function buildRealizedHistoryDocs({ updates, orderId, courierId }) {
    return updates
        // aquaMarketId = null — бутыли цеха (utils/bottleOwnership.js): реализация аквамаркетам не засчитывается
        .filter(({ aquaMarketId, b12, b19 }) => aquaMarketId != null && (b12 > 0 || b19 > 0))
        .map(({ aquaMarketId, franchiseeId, b12, b19 }) => ({
            aquaMarket: aquaMarketId,
            actionType: REALIZED_ACTION,
            franchisee: franchiseeId ?? null,
            bottles: { b12, b19 },
            courierAggregator: courierId,
            order: orderId,
        }));
}

/**
 * Период подсказки. Без дат — с последней корректировки лимита (то, что ещё не начислено),
 * а если корректировок не было — за всё время.
 * @param {{ startDate?: unknown, endDate?: unknown }} dates дни Алматы ГГГГ-ММ-ДД
 * @param {Date|null} lastAdjustmentAt
 * @param {Date} now
 * @returns {{ start: Date|null, end: Date, source: "custom"|"lastAdjustment"|"all" }}
 */
export function resolveHintPeriod({ startDate, endDate }, lastAdjustmentAt, now) {
    const hasStart = Boolean(startDate);
    const hasEnd = Boolean(endDate);
    if (hasStart || hasEnd) {
        const range = hasStart && hasEnd ? parseAlmatyDayRange(startDate, endDate) : null;
        if (!range) throw new BottleInputError("Неверный период");
        return { start: range.start, end: range.end, source: "custom" };
    }
    if (lastAdjustmentAt) return { start: lastAdjustmentAt, end: now, source: "lastAdjustment" };
    return { start: null, end: now, source: "all" };
}

/**
 * Фильтр $match. Начало исключительное: операция в момент корректировки уже учтена ею.
 * @param {unknown[]} aquaMarketIds
 * @param {{ start: Date|null, end: Date }} period
 */
export function realizationHintMatch(aquaMarketIds, { start, end }) {
    const createdAt = start ? { $gt: start, $lte: end } : { $lte: end };
    return {
        aquaMarket: { $in: aquaMarketIds },
        actionType: { $in: [...HINT_ACTIONS] },
        createdAt,
    };
}

/** $group для realizationHintMatch: суммы полных и пустых по типу действия */
export const REALIZATION_HINT_GROUP = Object.freeze({
    _id: "$actionType",
    full12: { $sum: "$bottles.b12" },
    full19: { $sum: "$bottles.b19" },
    empty12: { $sum: "$emptyBottles.b12" },
    empty19: { $sum: "$emptyBottles.b19" },
});

const ZERO_ROW = Object.freeze({ full12: 0, full19: 0, empty12: 0, empty19: 0 });

/**
 * Пустые курьер сдаёт и при выдаче (обмен), и при отдельном приёме — поэтому они суммируются.
 * @param {Array<{_id: string, full12: number, full19: number, empty12: number, empty19: number}>} rows
 */
export function summarizeRealizationRows(rows) {
    const byAction = new Map(rows.map((row) => [row._id, row]));
    const row = (action) => byAction.get(action) ?? ZERO_ROW;
    const full = (action) => ({ b12: row(action).full12, b19: row(action).full19 });

    const giving = row("giving");
    const receiving = row("receiving");
    return {
        realized: full(REALIZED_ACTION),
        givenToCouriers: full("giving"),
        returnedFullByCouriers: full("receiving"),
        emptiesFromCouriers: {
            b12: giving.empty12 + receiving.empty12,
            b19: giving.empty19 + receiving.empty19,
        },
    };
}
