/**
 * Пустые бутыли при закрытии заказа курьером.
 * - Пустых меньше полных: клиент оставил себе тару франчайзи. Недостача записывается франчайзи,
 *   из чьего аквамаркета были полные (по владельцам: доставлено − записанные им пустые), и копится
 *   в User.bottlesToCompensate — компания потом возмещает её операцией compensation.
 * - Такие заказы суперадмин видит списком на главной CRM, пока не отметит «просмотрено».
 */

import { REALIZED_ACTION } from "./realizedBottles.js";

export const EMPTY_SHORTFALL_ACTION = "emptyShortfall";
/** Учётные записи AquaMarketHistory (не движение склада) — не показываются в общих списках и графиках истории */
export const ACCOUNTING_HISTORY_ACTIONS = Object.freeze([REALIZED_ACTION, EMPTY_SHORTFALL_ACTION]);
const SIZES = Object.freeze(["b12", "b19"]);

const count = (value) => Math.max(0, Number(value) || 0);

/**
 * Недостача по владельцам: доставлено из аквамаркета минус пустые, записанные этому владельцу.
 * Пустые раскладываются FIFO так же, как в allocateCollectedEmpties (utils/bottleOwnership.js),
 * поэтому «вернули» и «не вернули» по каждому владельцу в сумме дают доставленное.
 * @param {{ updates: Array<{aquaMarketId: unknown, franchiseeId?: unknown, b12: number, b19: number}>,
 *           delivered?: {b12?: number, b19?: number}, empties: {b12?: number, b19?: number} }} params
 *   updates — раскладка доставленных бутылей по аквамаркетам (deductBottleQueue);
 *   delivered не нужен для расчёта (недостача считается только по бутылям из аквамаркетов), оставлен для вызывающих
 * @returns {Array<{aquaMarketId: unknown, franchiseeId: unknown, b12: number, b19: number}>}
 */
export function allocateEmptyShortfall({ updates, empties }) {
    const remainingEmpties = Object.fromEntries(SIZES.map((size) => [size, count(empties?.[size])]));

    return updates.flatMap((update) => {
        const missing = Object.fromEntries(SIZES.map((size) => {
            const returned = Math.min(remainingEmpties[size], count(update[size]));
            remainingEmpties[size] -= returned;
            return [size, count(update[size]) - returned];
        }));
        const hasShortfall = missing.b12 > 0 || missing.b19 > 0;
        return hasShortfall && update.aquaMarketId && update.franchiseeId
            ? [{ aquaMarketId: update.aquaMarketId, franchiseeId: update.franchiseeId, ...missing }]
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

const emptiesFewer = (size) => ({
    $lt: [{ $ifNull: [`$emptyBottles.${size}`, 0] }, { $ifNull: [`$products.${size}`, 0] }],
});

/** Фильтр Order: доставленные за период, ещё не просмотренные, где хоть по одному объёму пустых вернули меньше полных */
export function shortfallOrdersMatch({ start, end }) {
    return {
        status: "delivered",
        deliveredTime: { $gte: start, $lte: end },
        shortfallReviewedAt: null,
        $expr: { $or: SIZES.map(emptiesFewer) },
    };
}

const pairOf = (value) => ({ b12: count(value?.b12), b19: count(value?.b19) });

/** Строка списка для CRM (order — lean-документ с populate client/franchisee/courierAggregator) */
export function toShortfallOrderRow(order) {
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
        missing: { b12: Math.max(0, full.b12 - empty.b12), b19: Math.max(0, full.b19 - empty.b19) },
    };
}
