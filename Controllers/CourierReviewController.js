import mongoose from "mongoose";
import Order from "../Models/Order.js";
import {
    REVIEWS_PAGE_SIZE,
    REVIEW_CLIENT_FIELDS,
    REVIEW_ORDER_FIELDS,
    buildCourierReviewsFilter,
    parseReviewsPage,
    toCourierReview,
} from "../utils/courierReviews.js";

/** На одну запись больше страницы — чтобы узнать, есть ли следующая, без отдельного подсчёта */
const findReviewedOrders = (courierId, page) =>
    Order.find(buildCourierReviewsFilter(courierId))
        .sort({ "date.d": -1, _id: -1 })
        .skip((page - 1) * REVIEWS_PAGE_SIZE)
        .limit(REVIEWS_PAGE_SIZE + 1)
        .select(REVIEW_ORDER_FIELDS)
        .populate("client", REVIEW_CLIENT_FIELDS)
        .lean();

export function createCourierReviewController({ findOrders = findReviewedOrders, logger = console } = {}) {
    /** Оценки курьера с клиентами, новые сверху (роут за checkAuth + requireSuperAdmin) */
    const getCourierReviewsAdmin = async (req, res) => {
        try {
            const { courierId } = req.body ?? {};
            const page = parseReviewsPage(req.body?.page);
            if (typeof courierId !== "string" || !mongoose.isValidObjectId(courierId) || page === null) {
                return res.status(400).json({ success: false, message: "Некорректный запрос" });
            }

            const orders = await findOrders(courierId, page);
            return res.json({
                success: true,
                reviews: orders.slice(0, REVIEWS_PAGE_SIZE).map(toCourierReview),
                hasMore: orders.length > REVIEWS_PAGE_SIZE,
            });
        } catch (error) {
            logger.error("[getCourierReviewsAdmin]", error);
            return res.status(500).json({ success: false, message: "Не удалось загрузить оценки" });
        }
    };

    return { getCourierReviewsAdmin };
}

export const { getCourierReviewsAdmin } = createCourierReviewController();
