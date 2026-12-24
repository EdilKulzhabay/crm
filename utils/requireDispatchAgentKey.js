import crypto from "crypto";

const digest = (value) => crypto.createHash("sha256").update(value).digest();

/**
 * Доступ ИИ-диспетчера (Mac mini): отдельный ключ DISPATCH_AGENT_API_KEY в заголовке x-api-key.
 * Ключ открывает только /dispatchAgent/* — читать заказы и присылать план, но не назначать.
 */
export default function requireDispatchAgentKey(req, res, next) {
    const expectedKey = process.env.DISPATCH_AGENT_API_KEY;
    if (!expectedKey) {
        console.error("[dispatchAgent] DISPATCH_AGENT_API_KEY не задан в .env");
        return res.status(503).json({ success: false, message: "Сервис временно недоступен" });
    }

    const providedKey = req.headers["x-api-key"];
    if (typeof providedKey !== "string" || !crypto.timingSafeEqual(digest(providedKey), digest(expectedKey))) {
        return res.status(401).json({ success: false, message: "Нет доступа" });
    }
    return next();
}
