import mongoose from "mongoose";
import AquaMarket from "../Models/AquaMarket.js";
import CourierAggregator from "../Models/CourierAggregator.js";
import DispatchPlan from "../Models/DispatchPlan.js";
import Order from "../Models/Order.js";
import { getDateAlmaty } from "../utils/dateUtils.js";
import { FRANCHISEES_OUTSIDE_DISPATCH } from "../utils/dispatchFranchisees.js";
import {
    DispatchPlanError,
    parseDispatchPlan,
    planAquaMarketIds,
    planCourierIds,
    planOrderIds,
    reviewDispatchPlan,
} from "../utils/dispatchPlan.js";
import { buildDispatchSnapshot } from "../utils/dispatchSnapshot.js";
import { FINISHED_ORDER_STATUSES } from "../utils/orderCourierAssignment.js";

const PLAN_HISTORY_LIMIT = 100;
const VIEW_ORDER_FIELDS = "address.actual address.point products date status isUrgent comment client courierAggregator createdAt";
const VIEW_COURIER_FIELDS = "fullName point capacity12 capacity19 onTheLine";

const sendServerError = (res, scope, error) => {
    console.error(`[dispatchPlan] ${scope}:`, error);
    return res.status(500).json({ success: false, message: "Ошибка на стороне сервера" });
};

/** Недоставленные заказы на сегодня. `courier` — старый курьер, такие заказы идут мимо агрегатора */
const activeFilter = (date) => ({
    "date.d": date,
    franchisee: { $nin: FRANCHISEES_OUTSIDE_DISPATCH },
    status: { $nin: FINISHED_ORDER_STATUSES },
    courier: null,
});
/** Их можно отдать любому курьеру: к ним ещё никто не едет, даже если они уже в чьей-то очереди */
const movableFilter = (date) => ({ ...activeFilter(date), status: "awaitingOrder" });

/** GET /dispatchAgent/snapshot — что нужно распределить прямо сейчас */
export const getDispatchSnapshot = async (req, res) => {
    try {
        const date = getDateAlmaty();
        const [orders, couriers, aquaMarkets] = await Promise.all([
            Order.find(movableFilter(date)).select("address.point products date isUrgent createdAt comment courierAggregator").sort({ createdAt: 1 }).lean(),
            CourierAggregator.find({ onTheLine: true }).select("point capacity12 capacity19 order").lean(),
            AquaMarket.find({ onTheLine: true }).select("point full").lean(),
        ]);
        return res.json({ success: true, ...buildDispatchSnapshot({ orders, couriers, aquaMarkets, date }) });
    } catch (error) {
        return sendServerError(res, "snapshot", error);
    }
};

/** POST /dispatchAgent/plan — сохраняет план для просмотра, ничего не назначает */
export const saveDispatchPlan = async (req, res) => {
    try {
        const plan = parseDispatchPlan(req.body);
        const date = getDateAlmaty();
        const [orders, couriers, aquaMarkets] = await Promise.all([
            Order.find({ _id: { $in: planOrderIds(plan) } }).select("products status courierAggregator").lean(),
            CourierAggregator.find({ _id: { $in: planCourierIds(plan) } }).select("fullName onTheLine point capacity12 capacity19 order orders").lean(),
            AquaMarket.find({ _id: { $in: planAquaMarketIds(plan) } }).select("_id").lean(),
        ]);
        const reviewed = reviewDispatchPlan(plan, { orders, couriers, aquaMarkets });
        const saved = await DispatchPlan.create({ ...reviewed, date });
        return res.status(201).json({ success: true, planId: saved._id, warnings: reviewed.warnings });
    } catch (error) {
        if (error instanceof DispatchPlanError) {
            return res.status(400).json({ success: false, message: error.message });
        }
        return sendServerError(res, "save", error);
    }
};

const loadPlan = (planId, date) =>
    planId ? DispatchPlan.findById(planId).lean() : DispatchPlan.findOne({ date }).sort({ createdAt: -1 }).lean();

/** GET /dispatchPlan?planId= — план (по умолчанию последний за сегодня) и всё, что нужно для карты */
export const getDispatchPlan = async (req, res) => {
    try {
        const { planId } = req.query;
        if (planId !== undefined && !mongoose.isObjectIdOrHexString(planId)) {
            return res.status(400).json({ success: false, message: "Некорректный id плана" });
        }

        const date = getDateAlmaty();
        const [plan, history] = await Promise.all([
            loadPlan(planId, date),
            DispatchPlan.find({ date }).select("createdAt").sort({ createdAt: -1 }).limit(PLAN_HISTORY_LIMIT).lean(),
        ]);
        if (planId && !plan) {
            return res.status(404).json({ success: false, message: "План не найден" });
        }

        const [orders, couriers, aquaMarkets] = await Promise.all([
            Order.find({ $or: [activeFilter(date), { _id: { $in: plan ? planOrderIds(plan) : [] } }] })
                .select(VIEW_ORDER_FIELDS)
                .populate("client", "fullName")
                .populate("courierAggregator", "fullName")
                .lean(),
            CourierAggregator.find({ $or: [{ onTheLine: true }, { _id: { $in: plan ? planCourierIds(plan) : [] } }] })
                .select(VIEW_COURIER_FIELDS)
                .lean(),
            AquaMarket.find({ _id: { $in: plan ? planAquaMarketIds(plan) : [] } }).select("address point").lean(),
        ]);
        return res.json({ success: true, plan, history, orders, couriers, aquaMarkets });
    } catch (error) {
        return sendServerError(res, "view", error);
    }
};
