/**
 * Оценки курьера-агрегатора для CRM: кто, когда и за какой заказ поставил.
 *
 * Отдельно у курьера не хранятся: оценка уже лежит в заказе (Order.clientReview) вместе с клиентом
 * и курьером, поэтому видны и старые оценки. Выборка идёт по индексу { courierAggregator: 1, "date.d": -1 }
 * и читает только заказы одного курьера.
 */

export const REVIEWS_PAGE_SIZE = 30;
const MAX_PAGE = 1000;

export const REVIEW_ORDER_FIELDS = "client clientReview clientReviewComment clientNotes date.d address.actual";
export const REVIEW_CLIENT_FIELDS = "fullName userName phone";

/** Так до декабря 2026 смена пароля клиента в CRM помечала все его заказы (убрано, старые записи остались) */
const AUTO_REVIEW_RATING = 5;
const AUTO_REVIEW_NOTE = "Быстрая доставка";

/** Те же заказы, по которым считается рейтинг (utils/courierRating.js) */
export const buildCourierReviewsFilter = (courierId) => ({
    courierAggregator: courierId,
    status: "delivered",
    clientReview: { $gt: 0 },
});

/** @returns {number | null} номер страницы с 1; null — некорректный */
export const parseReviewsPage = (value) => {
    const page = Number(value ?? 1);
    return Number.isInteger(page) && page >= 1 && page <= MAX_PAGE ? page : null;
};

/** Похоже, что пятёрку поставил не клиент, а CRM при смене пароля */
const isAutoReview = (order) =>
    order.clientReview === AUTO_REVIEW_RATING &&
    !order.clientReviewComment &&
    order.clientNotes?.length === 1 &&
    order.clientNotes[0] === AUTO_REVIEW_NOTE;

/** @param {object} order заказ с populate("client"); client = null, если клиента удалили */
export const toCourierReview = (order) => ({
    orderId: String(order._id),
    rating: order.clientReview,
    comment: order.clientReviewComment || "",
    isAuto: isAutoReview(order),
    date: order.date?.d || "",
    address: order.address?.actual || "",
    client: order.client
        ? {
            id: String(order.client._id),
            name: order.client.fullName || order.client.userName || "",
            phone: order.client.phone || "",
        }
        : null,
});
