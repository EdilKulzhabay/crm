const ROUTE_COLORS = ["#2563eb", "#dc2626", "#16a34a", "#9333ea", "#ea580c", "#0891b2", "#db2777", "#854d0e", "#4f46e5", "#0f766e"];

export const hasPoint = (point) => Number.isFinite(point?.lat) && Number.isFinite(point?.lon);

export const toLatLng = (point) => [point.lat, point.lon];

export const formatTime = (date) =>
    new Date(date).toLocaleTimeString("ru-RU", { timeZone: "Asia/Almaty", hour: "2-digit", minute: "2-digit" });

export const formatBottles = (bottles) =>
    [bottles?.b19 > 0 && `19 л × ${bottles.b19}`, bottles?.b12 > 0 && `12 л × ${bottles.b12}`].filter(Boolean).join(", ") || "без воды";

const indexById = (items) => new Map(items.map((item) => [item._id, item]));

/**
 * Что сделал диспетчер с заказом, который ИИ отдал курьеру courierId.
 * previousCourierId — у кого заказ был до плана: если он там и остался, ИИ предлагает передать.
 */
export const getDispatcherChoice = (order, courierId, previousCourierId) => {
    if (order?.status === "cancelled") return { label: "Заказ отменён", isMatch: null };
    const actual = order?.courierAggregator;
    if (!actual) return { label: "Диспетчер ещё не назначил", isMatch: null };
    const isMatch = actual._id === courierId;
    if (!isMatch && actual._id === previousCourierId) {
        return { label: `ИИ предлагает передать, сейчас у курьера: ${actual.fullName}`, isMatch, isTransfer: true };
    }
    return { label: isMatch ? "Диспетчер назначил так же" : `Диспетчер назначил: ${actual.fullName}`, isMatch };
};

/** Собирает ответ /dispatchPlan в то, что рисуют карта и список */
export const buildPlanView = ({ plan, orders, couriers, aquaMarkets }) => {
    const ordersById = indexById(orders);
    const couriersById = indexById(couriers);
    const marketsById = indexById(aquaMarkets);

    const routes = (plan?.routes ?? []).map((route, index) => {
        const stops = route.stops.map((stop, stopIndex) => {
            const order = stop.type === "order" ? ordersById.get(stop.orderId) : null;
            const market = stop.type === "aquaMarket" ? marketsById.get(stop.aquaMarketId) : null;
            return {
                ...stop,
                key: `${route.courierId}-${stopIndex}`,
                number: stopIndex + 1,
                order,
                market,
                point: order?.address?.point ?? market?.point,
                choice: order ? getDispatcherChoice(order, route.courierId, stop.previousCourierId) : null,
            };
        });
        return {
            ...route,
            stops,
            color: ROUTE_COLORS[index % ROUTE_COLORS.length],
            courierName: couriersById.get(route.courierId)?.fullName || "Курьер удалён",
            line: [route.startPoint, ...stops.map((stop) => stop.point)].filter(hasPoint).map(toLatLng),
        };
    });

    const plannedIds = new Set(routes.flatMap((route) => route.stops.map((stop) => stop.orderId)).filter(Boolean));
    const reasons = new Map((plan?.unassigned ?? []).map((item) => [item.orderId, item.reason]));
    const outsidePlan = orders
        .filter((order) => !plannedIds.has(order._id))
        .map((order) => ({ order, reason: reasons.get(order._id) || "" }));

    const choices = routes.flatMap((route) => route.stops.map((stop) => stop.choice)).filter((choice) => choice && choice.isMatch !== null);
    return {
        routes,
        outsidePlan,
        idleCouriers: couriers.filter((courier) => !routes.some((route) => route.courierId === courier._id)),
        comparison: { decided: choices.length, matched: choices.filter((choice) => choice.isMatch).length, transfers: choices.filter((choice) => choice.isTransfer).length },
    };
};
