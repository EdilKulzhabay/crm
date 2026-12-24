import { FINISHED_ORDER_STATUSES } from "./orderCourierAssignment.js";
import { getCurrentStop, toBottles, toPoint } from "./dispatchSnapshot.js";

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const TEXT_MAX_LENGTH = 500;
const MAX_ROUTES = 100;
const MAX_STOPS = 200;
const MAX_UNASSIGNED = 1000;
const MAX_BOTTLES = 1000;

/** Ошибка в присланном плане: текст уходит агенту, чтобы он мог исправиться */
export class DispatchPlanError extends Error {}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const parseId = (value, field) => {
    if (typeof value !== "string" || !OBJECT_ID_PATTERN.test(value)) {
        throw new DispatchPlanError(`${field}: некорректный id`);
    }
    return value.toLowerCase();
};

const parseText = (value, field) => {
    if (value == null) return "";
    if (typeof value !== "string") throw new DispatchPlanError(`${field}: нужна строка`);
    return value.trim().slice(0, TEXT_MAX_LENGTH);
};

const parseList = (value, field, max) => {
    if (!Array.isArray(value)) throw new DispatchPlanError(`${field}: нужен массив`);
    if (value.length > max) throw new DispatchPlanError(`${field}: не больше ${max}`);
    value.forEach((item, index) => {
        if (!isObject(item)) throw new DispatchPlanError(`${field}[${index}]: нужен объект`);
    });
    return value;
};

const parseCount = (value, field) => {
    if (value == null) return 0;
    if (!Number.isInteger(value) || value < 0 || value > MAX_BOTTLES) {
        throw new DispatchPlanError(`${field}: нужно целое число от 0 до ${MAX_BOTTLES}`);
    }
    return value;
};

const parseStop = (stop, field) => {
    const reason = parseText(stop.reason, `${field}.reason`);
    if (stop.type === "order") {
        return { type: "order", orderId: parseId(stop.orderId, `${field}.orderId`), reason };
    }
    if (stop.type === "aquaMarket") {
        return {
            type: "aquaMarket",
            aquaMarketId: parseId(stop.aquaMarketId, `${field}.aquaMarketId`),
            take: { b12: parseCount(stop.take?.b12, `${field}.take.b12`), b19: parseCount(stop.take?.b19, `${field}.take.b19`) },
            reason,
        };
    }
    throw new DispatchPlanError(`${field}.type: order или aquaMarket`);
};

const assertUnique = (ids, label) => {
    const seen = new Set();
    ids.forEach((id) => {
        if (seen.has(id)) throw new DispatchPlanError(`${label} ${id} указан в плане дважды`);
        seen.add(id);
    });
};

/** Проверяет форму плана и убирает лишние поля */
export function parseDispatchPlan(body) {
    if (!isObject(body)) throw new DispatchPlanError("Нужен JSON-объект с планом");

    const routes = parseList(body.routes, "routes", MAX_ROUTES).map((route, index) => {
        const field = `routes[${index}]`;
        return {
            courierId: parseId(route.courierId, `${field}.courierId`),
            reason: parseText(route.reason, `${field}.reason`),
            stops: parseList(route.stops, `${field}.stops`, MAX_STOPS)
                .map((stop, stopIndex) => parseStop(stop, `${field}.stops[${stopIndex}]`)),
        };
    });
    const unassigned = parseList(body.unassigned ?? [], "unassigned", MAX_UNASSIGNED).map((item, index) => ({
        orderId: parseId(item.orderId, `unassigned[${index}].orderId`),
        reason: parseText(item.reason, `unassigned[${index}].reason`),
    }));

    const plan = {
        agentModel: parseText(body.model, "model"),
        summary: parseText(body.summary, "summary"),
        routes,
        unassigned,
    };
    assertUnique(routes.map((route) => route.courierId), "Курьер");
    assertUnique(planOrderIds(plan), "Заказ");
    return plan;
}

const routeStopIds = (route, key) => route.stops.map((stop) => stop[key]).filter(Boolean).map(String);

export const planOrderIds = (plan) => [
    ...plan.routes.flatMap((route) => routeStopIds(route, "orderId")),
    ...plan.unassigned.map((item) => String(item.orderId)),
];
export const planCourierIds = (plan) => plan.routes.map((route) => String(route.courierId));
export const planAquaMarketIds = (plan) => [...new Set(plan.routes.flatMap((route) => routeStopIds(route, "aquaMarketId")))];

export const indexById = (items) => new Map(items.map((item) => [String(item._id), item]));

const assertKnown = (ids, known, label) => {
    const missing = ids.find((id) => !known.has(id));
    if (missing) throw new DispatchPlanError(`${label} ${missing} не найден`);
};

/** Остаток воды после заказов из очереди курьера, о которых в плане ни слова: их он всё равно развезёт */
const initialStock = (courier, plannedOrderIds) =>
    (courier.orders ?? [])
        .filter((stop) => stop.stopType !== "aquaMarket" && !plannedOrderIds.has(String(stop.orderId)))
        .map((stop) => toBottles(stop.products))
        .reduce(
            (stock, used) => ({ b12: stock.b12 - used.b12, b19: stock.b19 - used.b19 }),
            { b12: courier.capacity12 || 0, b19: courier.capacity19 || 0 }
        );

/** Заказ, доставленный, пока ИИ думал, воды уже не требует */
const orderBottles = (order) => toBottles(FINISHED_ORDER_STATUSES.includes(order.status) ? null : order.products);

const findWaterShortage = (route, courier, ordersById, plannedOrderIds) => {
    let stock = initialStock(courier, plannedOrderIds);
    for (const [index, stop] of route.stops.entries()) {
        const isOrder = stop.type === "order";
        const change = isOrder ? orderBottles(ordersById.get(stop.orderId)) : stop.take;
        const sign = isOrder ? -1 : 1;
        stock = { b12: stock.b12 + sign * change.b12, b19: stock.b19 + sign * change.b19 };
        if (isOrder && (stock.b12 < 0 || stock.b19 < 0)) {
            const missing = [
                stock.b12 < 0 && `12 л: ${-stock.b12}`,
                stock.b19 < 0 && `19 л: ${-stock.b19}`,
            ].filter(Boolean).join(", ");
            return `на остановке ${index + 1} не хватает воды (${missing})`;
        }
    }
    return null;
};

/** Нельзя отдать другому заказ, к которому курьер уже едет, или поставить что-то перед ним */
const findCurrentStopProblems = (route, courier, ordersById) => {
    const currentOrderId = String(getCurrentStop(courier)?.orderId ?? "");
    return route.stops.flatMap((stop, index) => {
        if (stop.type !== "order") return [];
        if (stop.orderId === currentOrderId) {
            return index > 0 ? [`остановка ${index + 1} должна быть первой, курьер туда уже едет`] : [];
        }
        return ordersById.get(stop.orderId).status === "onTheWay"
            ? [`остановку ${index + 1} нельзя передать, туда уже едет другой курьер`]
            : [];
    });
};

/**
 * Сверяет план с базой. Несуществующие id — ошибка (план не сохраняем), а промахи в расчётах —
 * предупреждения: начальник должен видеть, где ИИ ошибается.
 */
export function reviewDispatchPlan(plan, { orders, couriers, aquaMarkets }) {
    const ordersById = indexById(orders);
    const couriersById = indexById(couriers);
    assertKnown(planOrderIds(plan), ordersById, "Заказ");
    assertKnown(planCourierIds(plan), couriersById, "Курьер");
    assertKnown(planAquaMarketIds(plan), indexById(aquaMarkets), "Аквамаркет");

    const plannedOrderIds = new Set(planOrderIds(plan));
    const warnings = plan.routes.flatMap((route) => {
        const courier = couriersById.get(route.courierId);
        const problems = [
            !courier.onTheLine && "не на линии",
            ...findCurrentStopProblems(route, courier, ordersById),
            findWaterShortage(route, courier, ordersById, plannedOrderIds),
        ].filter(Boolean);
        return problems.map((problem) => `${courier.fullName || "Курьер"}: ${problem}`);
    });

    const routes = plan.routes.map((route) => {
        const startPoint = toPoint(couriersById.get(route.courierId).point);
        const stops = route.stops.map((stop) => {
            const previousCourierId = stop.type === "order" && ordersById.get(stop.orderId).courierAggregator;
            return previousCourierId ? { ...stop, previousCourierId: String(previousCourierId) } : stop;
        });
        return { ...route, stops, ...(startPoint && { startPoint }) };
    });
    return { ...plan, routes, warnings };
}
