import mongoose from "mongoose";
import AquaMarket from "../Models/AquaMarket.js";
import CourierAggregator from "../Models/CourierAggregator.js";
import User from "../Models/User.js";
import { normalizeForeignStock, parseForeignStockInput, parseQueueInput, sumForeign } from "../utils/bottleOwnership.js";
import { loadFranchiseeBottleLocations, replaceForeignStock } from "../utils/bottleOwnershipStore.js";
import { FRANCHISEE_ROLE } from "../utils/departmentBottleLedger.js";

/**
 * «Чьи бутыли где» — просмотр и ручная правка суперадмином (все роуты за checkAuth + requireSuperAdmin).
 * Правка задаёт только разбивку по владельцам; общие остатки курьера и аквамаркета не меняются.
 */

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const sendError = (res, error, context) => {
    if (error?.statusCode && error.statusCode < 500) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    console.error(`[${context}]`, error);
    return res.status(500).json({ success: false, message: "Что-то пошло не так" });
};

function parseId(value, message) {
    if (!mongoose.isValidObjectId(value)) throw httpError(400, message);
    return value;
}

function parseVersion(value) {
    const version = Number(value ?? 0);
    if (!Number.isInteger(version) || version < 0) throw httpError(400, "Неверная версия склада");
    return version;
}

/** Владелец → франчайзи из базы (клиенту не доверяем); null — цех */
async function resolveOwners(rows) {
    const ids = [...new Set(rows.map((row) => row.aquaMarketId).filter(Boolean))];
    if (ids.length === 0) return rows.map((row) => ({ ...row, franchiseeId: null }));
    const markets = await AquaMarket.find({ _id: { $in: ids } }).select("_id franchisee").lean();
    const franchiseeByMarket = new Map(markets.map((market) => [String(market._id), market.franchisee ?? null]));
    if (franchiseeByMarket.size !== ids.length) throw httpError(400, "Аквамаркет-владелец не найден");
    return rows.map((row) => ({ ...row, franchiseeId: row.aquaMarketId ? franchiseeByMarket.get(String(row.aquaMarketId)) : null }));
}

/** Список возможных владельцев для выбора в CRM (все аквамаркеты; «Цех» добавляет клиент) */
export const getBottleOwnersAdmin = async (req, res) => {
    try {
        const markets = await AquaMarket.find({}).select("_id userName address franchisee").populate("franchisee", "fullName").lean();
        const owners = markets.map((market) => ({
            _id: market._id,
            name: market.userName || market.address || "Аквамаркет",
            franchisee: market.franchisee?.fullName || "",
        }));
        return res.json({ success: true, owners });
    } catch (error) {
        return sendError(res, error, "getBottleOwnersAdmin");
    }
};

export const getFranchiseeBottleLocations = async (req, res) => {
    try {
        const franchiseeId = parseId(req.body.franchisee, "Не выбран франчайзи");
        const isFranchisee = await User.exists({ _id: franchiseeId, role: FRANCHISEE_ROLE });
        if (!isFranchisee) throw httpError(404, "Франчайзи не найден");
        const locations = await loadFranchiseeBottleLocations(franchiseeId);
        return res.json({ success: true, ...locations });
    } catch (error) {
        return sendError(res, error, "getFranchiseeBottleLocations");
    }
};

const COURIER_QUEUE_FIELDS = "_id fullName capacity12 capacity19 emptyBottles12 emptyBottles19 bottleQueue emptyQueue";

export const getCourierBottleQueuesAdmin = async (req, res) => {
    try {
        const courierId = parseId(req.body.courierId, "Курьер не найден");
        const courier = await CourierAggregator.findById(courierId).select(COURIER_QUEUE_FIELDS).lean();
        if (!courier) throw httpError(404, "Курьер не найден");
        return res.json({ success: true, courier });
    } catch (error) {
        return sendError(res, error, "getCourierBottleQueuesAdmin");
    }
};

export const setCourierBottleQueuesAdmin = async (req, res) => {
    try {
        const courierId = parseId(req.body.courierId, "Курьер не найден");
        const bottleQueue = await resolveOwners(parseQueueInput(req.body.bottleQueue));
        const emptyQueue = await resolveOwners(parseQueueInput(req.body.emptyQueue));

        const courier = await CourierAggregator.findByIdAndUpdate(
            courierId,
            { $set: { bottleQueue, emptyQueue } },
            { new: true },
        ).select(COURIER_QUEUE_FIELDS).lean();
        if (!courier) throw httpError(404, "Курьер не найден");
        return res.json({ success: true, courier });
    } catch (error) {
        return sendError(res, error, "setCourierBottleQueuesAdmin");
    }
};

const MARKET_STOCK_FIELDS = "_id userName full empty foreignStock foreignStockVersion";

const toStockView = (market) => ({
    _id: market._id,
    name: market.userName || "",
    full: market.full,
    empty: market.empty,
    foreignStock: normalizeForeignStock(market.foreignStock, { full: market.full, empty: market.empty }),
    foreignStockVersion: market.foreignStockVersion ?? 0,
});

export const getAquaMarketForeignStockAdmin = async (req, res) => {
    try {
        const marketId = parseId(req.body.aquaMarketId, "Аквамаркет не найден");
        const market = await AquaMarket.findById(marketId).select(MARKET_STOCK_FIELDS).lean();
        if (!market) throw httpError(404, "Аквамаркет не найден");
        return res.json({ success: true, aquaMarket: toStockView(market) });
    } catch (error) {
        return sendError(res, error, "getAquaMarketForeignStockAdmin");
    }
};

const exceeds = (sum, total) => sum.b12 > (Number(total?.b12) || 0) || sum.b19 > (Number(total?.b19) || 0);

export const setAquaMarketForeignStockAdmin = async (req, res) => {
    try {
        const marketId = parseId(req.body.aquaMarketId, "Аквамаркет не найден");
        const expectedVersion = parseVersion(req.body.foreignStockVersion);
        const rows = parseForeignStockInput(req.body.foreignStock);
        if (rows.some((row) => String(row.aquaMarketId) === String(marketId))) {
            throw httpError(400, "Свои бутыли аквамаркета не указываются в чужих");
        }
        const foreignStock = await resolveOwners(rows);

        const market = await AquaMarket.findById(marketId).select(MARKET_STOCK_FIELDS).lean();
        if (!market) throw httpError(404, "Аквамаркет не найден");
        if (exceeds(sumForeign(foreignStock, "full"), market.full) || exceeds(sumForeign(foreignStock, "empty"), market.empty)) {
            throw httpError(400, "Чужих бутылей не может быть больше, чем всего на складе");
        }

        const updated = await replaceForeignStock({ marketId, foreignStock, expectedVersion });
        return res.json({ success: true, aquaMarket: toStockView({ ...updated, userName: market.userName }) });
    } catch (error) {
        return sendError(res, error, "setAquaMarketForeignStockAdmin");
    }
};
