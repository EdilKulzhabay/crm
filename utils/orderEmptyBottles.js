/**
 * Пустые бутыли при закрытии заказа курьером.
 * - Пустых меньше полных: клиент оставил себе тару франчайзи. Недостача записывается франчайзи,
 *   из чьего аквамаркета были полные (та же FIFO-раскладка, что и «реализовано»), и копится
 *   в User.bottlesToCompensate — компания потом возмещает её операцией compensation.
 * - Пустых больше полных: клиент сдал лишнюю тару — такие заказы суперадмин видит отдельным списком.
 */

import { REALIZED_ACTION } from "./realizedBottles.js";

export const EMPTY_SHORTFALL_ACTION = "emptyShortfall";
/** Учётные записи AquaMarketHistory (не движение склада) — не показываются в общих списках и графиках истории */
export const ACCOUNTING_HISTORY_ACTIONS = Object.freeze([REALIZED_ACTION, EMPTY_SHORTFALL_ACTION]);
const SIZES = Object.freeze(["b12", "b19"]);

const count = (value) => Math.max(0, Number(value) || 0);

/**
 * @param {{ updates: Array<{aquaMarketId: unknown, franchiseeId?: unknown, b12: number, b19: number}>,
 *           delivered: {b12?: number, b19?: number}, empties: {b12?: number, b19?: number} }} params
 *   updates — раскладка доставленных бутылей по аквамаркетам (deductBottleQueue)
 * @returns {Array<{aquaMarketId: unknown, franchiseeId: unknown, b12: number, b19: number}>}
 */
export function allocateEmptyShortfall({ updates, delivered, empties }) {
    const remaining = Object.fromEntries(SIZES.map((size) => [size, Math.max(0, count(delivered?.[size]) - count(empties?.[size]))]));

    return updates.flatMap((update) => {
        const taken = Object.fromEntries(SIZES.map((size) => {
            const amount = Math.min(remaining[size], count(update[size]));
            remaining[size] -= amount;
            return [size, amount];
        }));
        const hasShortfall = taken.b12 > 0 || taken.b19 > 0;
        return hasShortfall && update.franchiseeId
            ? [{ aquaMarketId: update.aquaMarketId, franchiseeId: update.franchiseeId, ...taken }]
            : [];
    });
}

/** Документы AquaMarketHistory для insertMany */
export function buildShortfallHistoryDocs({ allocations, orderId, courierId }) {
    return allocations.map(({ aquaMarketId, franchiseeId, b12, b19 }) => ({
        aquaMarket: aquaMarketId,
        actionType: EMPTY_SHORTFALL_ACTION,
        franchisee: franchiseeId,
        bottles: { b12, b19 },
        courierAggregator: courierId,
        order: orderId,
    }));
}

const emptiesExceed = (size) => ({
    $gt: [{ $ifNull: [`$emptyBottles.${size}`, 0] }, { $ifNull: [`$products.${size}`, 0] }],
});

/** Фильтр Order: доставленные за период, где хоть по одному объёму пустых вернули больше полных */
export function extraEmptiesMatch({ start, end }) {
    return {
        status: "delivered",
        deliveredTime: { $gte: start, $lte: end },
        $expr: { $or: SIZES.map(emptiesExceed) },
    };
}

const pairOf = (value) => ({ b12: count(value?.b12), b19: count(value?.b19) });

/** Строка списка для CRM (order — lean-документ с populate client/franchisee/courierAggregator) */
export function toExtraEmptiesRow(order) {
    const full = pairOf(order.products);
    const empty = pairOf(order.emptyBottles);
    return {
        _id: order._id,
        deliveredTime: order.deliveredTime ?? null,
        client: order.client?.fullName || order.client?.userName || "",
        franchisee: order.franchisee?.fullName || "",
        courier: order.courierAggregator?.fullName || "",
        address: order.address?.actual || "",
        full,
        empty,
        extra: { b12: Math.max(0, empty.b12 - full.b12), b19: Math.max(0, empty.b19 - full.b19) },
    };
}
