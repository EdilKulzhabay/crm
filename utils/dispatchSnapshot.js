/** Данные для ИИ-диспетчера. Имена, телефоны и адреса не передаём: они уходят во внешнюю модель. */

const MINUTE_MS = 60 * 1000;
const COMMENT_MAX_LENGTH = 300;
/** Телефоны в комментариях: 7 и более цифр, в том числе через пробелы, скобки и дефисы */
const PHONE_PATTERN = /\+?\d(?:[\s()-]*\d){6,}/g;

const minutesSince = (date, now) =>
    date ? Math.max(0, Math.round((now - new Date(date).getTime()) / MINUTE_MS)) : null;

export const toBottles = (value) => ({ b12: Number(value?.b12) || 0, b19: Number(value?.b19) || 0 });

export const toPoint = (point) =>
    Number.isFinite(point?.lat) && Number.isFinite(point?.lon) ? { lat: point.lat, lon: point.lon } : null;

export const maskPhones = (text) =>
    String(text ?? "").replace(PHONE_PATTERN, "[телефон]").slice(0, COMMENT_MAX_LENGTH);

/** Куда курьер уже едет: эту остановку нельзя передать другому. null — курьер свободен */
export const getCurrentStop = (courier) =>
    courier.order?.orderId || courier.order?.stopType === "aquaMarket" ? courier.order : null;

const toStop = (stop) => {
    if (stop.stopType === "aquaMarket") {
        return { type: "aquaMarket", aquaMarketId: stop.aquaMarketId ? String(stop.aquaMarketId) : null };
    }
    return {
        type: "order",
        orderId: String(stop.orderId),
        point: toPoint(stop.clientPoints),
        bottles: toBottles(stop.products),
        deliveryWindow: stop.date?.time || null,
    };
};

export function buildDispatchSnapshot({ orders, couriers, aquaMarkets, date, now = Date.now() }) {
    return {
        generatedAt: new Date(now).toISOString(),
        date,
        orders: orders.map((order) => ({
            orderId: String(order._id),
            /** У какого курьера заказ сейчас в очереди; null — не назначен. Передать можно любой */
            currentCourierId: order.courierAggregator ? String(order.courierAggregator) : null,
            point: toPoint(order.address?.point),
            bottles: toBottles(order.products),
            deliveryWindow: order.date?.time || null,
            isUrgent: Boolean(order.isUrgent),
            waitingMinutes: minutesSince(order.createdAt, now),
            comment: maskPhones(order.comment),
        })),
        couriers: couriers.map((courier) => ({
            courierId: String(courier._id),
            point: toPoint(courier.point),
            pointAgeMinutes: minutesSince(courier.point?.timestamp, now),
            /** Полные бутыли на руках, включая воду для currentStop */
            fullBottles: { b12: courier.capacity12 || 0, b19: courier.capacity19 || 0 },
            currentStop: getCurrentStop(courier) ? toStop(getCurrentStop(courier)) : null,
        })),
        aquaMarkets: aquaMarkets.map((market) => ({
            aquaMarketId: String(market._id),
            point: toPoint(market.point),
            fullBottles: toBottles(market.full),
        })),
    };
}
