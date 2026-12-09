import AquaMarket from "../Models/AquaMarket.js";
import CourierAggregator from "../Models/CourierAggregator.js";
import { foreignHoldingsOf, planCourierExchange, summarizeFranchiseeLots } from "./bottleOwnership.js";

/**
 * Запись разбивки «чьи бутыли» в аквамаркете. Без транзакций: остаток ($inc с guard по остатку)
 * и foreignStock пишутся одним findOneAndUpdate, foreignStock — под оптимистичной блокировкой
 * foreignStockVersion. Гонка → перечитываем и пересчитываем (до MAX_ATTEMPTS раз).
 */

const MAX_ATTEMPTS = 3;
const MARKET_FIELDS = "_id franchisee full empty foreignStock foreignStockVersion";

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const negateInc = (inc) => Object.fromEntries(Object.entries(inc).map(([key, value]) => [key, -value]));
/** Версия 0 совпадает и с отсутствующим полем (аквамаркеты до введения учёта) */
const versionFilter = (version) => (version === 0 ? { $in: [0, null] } : version);

/** Остаток после $inc вида {"full.b12": n, "empty.b19": m} */
function stockAfterInc(market, inc) {
    const stock = {
        full: { b12: Number(market.full?.b12) || 0, b19: Number(market.full?.b19) || 0 },
        empty: { b12: Number(market.empty?.b12) || 0, b19: Number(market.empty?.b19) || 0 },
    };
    for (const [path, value] of Object.entries(inc)) {
        const [kind, size] = path.split(".");
        if (stock[kind] && size in stock[kind]) stock[kind][size] += value;
    }
    return stock;
}

const isStockNegative = (stock) => [stock.full, stock.empty].some((pair) => pair.b12 < 0 || pair.b19 < 0);

/**
 * Обмен с курьером: склад аквамаркета + разбивка чужих. Очереди курьера возвращаются в plan —
 * их записывает вызывающий (вместе с остальным обновлением курьера), при сбое — revertExchange.
 * @param {{ filter: object, inc: object, insufficientMessage: string, courier: object,
 *           giveFull?: object, receiveFull?: object, receiveEmpty?: object }} params
 *   filter — фильтр с _id и guard по остатку (stockFilter)
 */
export async function applyMarketExchange({ filter, inc, insufficientMessage, courier, giveFull, receiveFull, receiveEmpty }) {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        const market = await AquaMarket.findById(filter._id).select(MARKET_FIELDS).lean();
        if (!market) throw httpError(404, "Аквамаркет не найден");

        const stockAfter = stockAfterInc(market, inc);
        if (isStockNegative(stockAfter)) throw httpError(400, insufficientMessage);

        const plan = planCourierExchange({ market, courier, giveFull, receiveFull, receiveEmpty, stockAfter });
        const version = market.foreignStockVersion ?? 0;
        const updated = await AquaMarket.findOneAndUpdate(
            { ...filter, foreignStockVersion: versionFilter(version) },
            { $inc: { ...inc, foreignStockVersion: 1 }, $set: { foreignStock: plan.foreignStock } },
            { new: true },
        ).select("-password");

        if (updated) {
            return { updated, plan, undo: { marketId: filter._id, inc, foreignStock: market.foreignStock ?? [], version: version + 1 } };
        }
    }
    throw httpError(409, "Склад аквамаркета сейчас меняется, повторите операцию");
}

/** Откат applyMarketExchange (курьера обновить не удалось). Разбивку возвращаем, только если её никто не менял. */
export async function revertExchange({ marketId, inc, foreignStock, version }) {
    try {
        const result = await AquaMarket.updateOne(
            { _id: marketId, foreignStockVersion: version },
            { $inc: { ...negateInc(inc), foreignStockVersion: 1 }, $set: { foreignStock } },
        );
        if (result.matchedCount === 0) {
            // Разбивку уже изменили — откатываем только остаток, разбивка нормализуется по остатку при чтении
            await AquaMarket.updateOne({ _id: marketId }, { $inc: negateInc(inc) });
        }
    } catch (error) {
        console.error(`[bottleOwnership] НЕ удалось откатить склад ${marketId}`, inc, error);
    }
}

/** Разбивку целиком задаёт суперадмин; expectedVersion — что он видел (иначе 409) */
export async function replaceForeignStock({ marketId, foreignStock, expectedVersion }) {
    const updated = await AquaMarket.findOneAndUpdate(
        { _id: marketId, foreignStockVersion: versionFilter(expectedVersion) },
        { $set: { foreignStock }, $inc: { foreignStockVersion: 1 } },
        { new: true },
    ).select(MARKET_FIELDS).lean();
    if (!updated) throw httpError(409, "Склад аквамаркета изменился, пока страница была открыта. Обновите страницу");
    return updated;
}

const sumPairs = (pairs) => pairs.reduce((sum, pair) => ({ b12: sum.b12 + pair.b12, b19: sum.b19 + pair.b19 }), { b12: 0, b19: 0 });
const hasBottles = (pair) => pair.b12 > 0 || pair.b19 > 0;
const courierName = (courier) => courier.fullName || [courier.firstName, courier.lastName].filter(Boolean).join(" ");

/**
 * Где сейчас бутыли франчайзи: у курьеров (по очередям) и в чужих аквамаркетах (по разбивке).
 * @returns {Promise<{ couriers: {total: {full, empty}, list: object[]}, aquaMarkets: object[] }>}
 */
export async function loadFranchiseeBottleLocations(franchiseeId) {
    const [couriers, markets] = await Promise.all([
        CourierAggregator.find({ $or: [{ "bottleQueue.franchiseeId": franchiseeId }, { "emptyQueue.franchiseeId": franchiseeId }] })
            .select("_id fullName firstName lastName bottleQueue emptyQueue")
            .lean(),
        AquaMarket.find({ "foreignStock.franchiseeId": franchiseeId })
            .select("_id userName address franchisee full empty foreignStock")
            .populate("franchisee", "fullName")
            .lean(),
    ]);

    const courierList = couriers
        .map((courier) => ({
            _id: courier._id,
            name: courierName(courier),
            full: summarizeFranchiseeLots(courier.bottleQueue || [], franchiseeId),
            empty: summarizeFranchiseeLots(courier.emptyQueue || [], franchiseeId),
        }))
        .filter((row) => hasBottles(row.full) || hasBottles(row.empty));

    const aquaMarkets = markets
        .map((market) => ({
            _id: market._id,
            name: market.userName || market.address || "Аквамаркет",
            address: market.address || "",
            holder: market.franchisee?.fullName || "",
            ...foreignHoldingsOf(market, franchiseeId),
        }))
        .filter((row) => hasBottles(row.full) || hasBottles(row.empty));

    return {
        couriers: {
            total: { full: sumPairs(courierList.map((row) => row.full)), empty: sumPairs(courierList.map((row) => row.empty)) },
            list: courierList,
        },
        aquaMarkets,
    };
}
