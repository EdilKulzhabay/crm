import jwt from "jsonwebtoken";
import Client from "../Models/Client.js";
import Order from "../Models/Order.js";
import { AUTH_ERROR_CODES } from "./checkAuth.js";
import { clientIdFromPayload } from "./clientSessions.js";

/**
 * Доступ к запросам клиентского приложения: клиент — только из подписанного токена.
 *
 * Версии приложения до сессий (ноябрь 2026) не умеют обновлять токен, поэтому здесь принимается
 * и просроченный, но не дольше EXPIRED_TOKEN_GRACE_MS (срок жизни refresh-токена). Подпись
 * проверяется всегда. Для оплаты сохранённой картой использовать строгий checkAuth.
 */
export const EXPIRED_TOKEN_GRACE_MS = 180 * 24 * 60 * 60 * 1000;

const DELETED_STATUS = "deleted";
const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;

const readToken = (req) => (req.headers?.authorization || "").replace(/Bearer\s?/, "").trim();
const deny = (res, code) => res.status(403).json({ success: false, message: "Нет доступа", code });

/** @returns {{ clientId: string } | { code: string }} */
export function resolveClientToken(token, now = Date.now()) {
    let decoded;
    try {
        decoded = jwt.verify(token, process.env.SecretKey, { ignoreExpiration: true });
    } catch {
        return { code: AUTH_ERROR_CODES.invalid };
    }
    const clientId = clientIdFromPayload(decoded);
    if (!OBJECT_ID_PATTERN.test(clientId)) return { code: AUTH_ERROR_CODES.invalid };
    if (decoded.exp && now - decoded.exp * 1000 > EXPIRED_TOKEN_GRACE_MS) return { code: AUTH_ERROR_CODES.expired };
    return { clientId };
}

const defaultFindClientStatus = (id) => Client.findById(id).select("status").lean();
const defaultOwnsOrder = (orderId, clientId) => Order.exists({ _id: orderId, client: clientId });

/**
 * `clientId` из тела запроса заменяется на клиента из токена, чужой id подставить нельзя.
 * @param {{ findClientStatus?: (id: string) => Promise<{ status?: string } | null> }} [deps]
 */
export function createClientAppAuth({ findClientStatus = defaultFindClientStatus } = {}) {
    return async (req, res, next) => {
        const token = readToken(req);
        if (!token) return deny(res, AUTH_ERROR_CODES.missing);
        const { clientId, code } = resolveClientToken(token);
        if (!clientId) return deny(res, code);

        let client;
        try {
            client = await findClientStatus(clientId);
        } catch (error) {
            console.error("[clientAppAuth]", req.path, error?.message || error);
            return res.status(500).json({ success: false, message: "Сервис временно недоступен, попробуйте позже" });
        }
        if (!client || client.status === DELETED_STATUS) return deny(res, AUTH_ERROR_CODES.userNotFound);

        req.userId = clientId;
        req.userType = "client";
        req.body = { ...req.body, clientId };
        return next();
    };
}

/**
 * После clientApp: заказ `orderId` из тела принадлежит этому клиенту.
 * @param {{ ownsOrder?: (orderId: string, clientId: string) => Promise<unknown> }} [deps]
 */
export function createOwnOrder({ ownsOrder = defaultOwnsOrder } = {}) {
    return async (req, res, next) => {
        const orderId = req.body?.orderId;
        try {
            // Только строка: объект вида {"$ne": null} иначе стал бы условием запроса
            const isOwn =
                typeof orderId === "string" && OBJECT_ID_PATTERN.test(orderId) && (await ownsOrder(orderId, req.userId));
            if (!isOwn) return res.status(404).json({ success: false, message: "Заказ не найден" });
        } catch (error) {
            console.error("[ownOrder]", req.path, error?.message || error);
            return res.status(500).json({ success: false, message: "Сервис временно недоступен, попробуйте позже" });
        }
        return next();
    };
}

export const clientApp = createClientAppAuth();
export const ownOrder = createOwnOrder();

/**
 * Push-токен: приложения до исправления шлют его без Authorization. Токен есть — проверяем строго,
 * нет — пропускаем, иначе у них пропали бы уведомления.
 * TODO: заменить на clientApp, когда старые версии выйдут из обращения.
 */
export const clientAppIfToken = (req, res, next) => (readToken(req) ? clientApp(req, res, next) : next());
