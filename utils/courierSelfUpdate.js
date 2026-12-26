/** Поля, которые курьер меняет сам из приложения. Доход, рейтинг, статус — только CRM */
const COURIER_SELF_FIELDS = Object.freeze([
    "point",
    "onTheLine",
    "notificationPushToken",
    "appVersion",
    "capacities",
    "cardData",
    "carData",
    "order.step",
    "order.products",
]);

/** После crmOrOwnCourier: req.role есть только у токена самого курьера */
export function courierSelfFieldsOnly(req, res, next) {
    if (req.role === "courier" && !COURIER_SELF_FIELDS.includes(req.body?.changeField)) {
        return res.status(403).json({ success: false, message: "Это поле нельзя изменить" });
    }
    return next();
}
