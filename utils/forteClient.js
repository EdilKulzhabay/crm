/**
 * ForteBank e-Commerce (оплата картой на платёжной странице банка, одностадийно).
 * Спецификация: «Краткая спецификация по проведению одностадийной операции» v1.3,
 * сводка — Forte_Payment_Integration.md в корне репозитория.
 *
 * Запросы — только с сервера: Basic-авторизация логином терминала.
 * Вебхука у банка нет, статус узнаём через getOrder (utils/forteSync.js).
 */

import { randomUUID } from "crypto";

const REQUEST_TIMEOUT_MS = 15_000;
const ORDER_TYPE_PURCHASE = "Order_RID";
export const FORTE_CURRENCY = "KZT";

export class ForteError extends Error {
    /**
     * @param {number} httpStatus
     * @param {string} code
     * @param {string} description
     */
    constructor(httpStatus, code, description) {
        super(`Forte ${httpStatus} ${code}: ${description}`);
        this.name = "ForteError";
        this.httpStatus = httpStatus;
        this.code = code;
    }
}

/** Конфиг читается при каждом вызове: без FORTE_* сервер стартует, а оплата Forte просто недоступна */
function readConfig(env = process.env) {
    return {
        apiUrl: (env.FORTE_API_URL || "").trim().replace(/\/+$/, ""),
        hppUrl: (env.FORTE_HPP_URL || "").trim().replace(/\/+$/, ""),
        // Пробел/перевод строки, скопированные вместе с ключом, банк отвергает как InvalidLogin
        login: (env.FORTE_LOGIN || "").trim(),
        password: (env.FORTE_PASSWORD || "").trim(),
    };
}

/** @returns {boolean} */
export function isForteConfigured(env = process.env) {
    const { apiUrl, login, password } = readConfig(env);
    return Boolean(apiUrl && login && password);
}

/**
 * Сумма для банка: тенге с двумя знаками ("5500.00"), как во всех примерах спецификации.
 * @param {number} tenge
 * @returns {string}
 */
export function toForteAmount(tenge) {
    return Number(tenge).toFixed(2);
}

/**
 * Ссылка на платёжную страницу. Боевой API отдаёт hppUrl уже с "/flex", в PDF — без него.
 * @param {string} hppUrl
 * @param {string|number} id
 * @param {string} password
 * @returns {string}
 */
export function buildFortePaymentUrl(hppUrl, id, password) {
    const base = String(hppUrl).replace(/\/+$/, "").replace(/\/flex$/, "");
    const params = new URLSearchParams({ id: String(id), password });
    return `${base}/flex/?${params}`;
}

/**
 * @param {{ fetchImpl?: typeof fetch, env?: NodeJS.ProcessEnv }} [deps]
 */
export function createForteClient({ fetchImpl = fetch, env = process.env } = {}) {
    async function request(method, path, body) {
        const config = readConfig(env);
        if (!isForteConfigured(env)) {
            throw new ForteError(0, "NotConfigured", "не заданы FORTE_API_URL / FORTE_LOGIN / FORTE_PASSWORD");
        }
        const auth = Buffer.from(`${config.login}:${config.password}`).toString("base64");
        const res = await fetchImpl(`${config.apiUrl}${path}`, {
            method,
            headers: {
                Authorization: `Basic ${auth}`,
                "Content-Type": "application/json",
                ...(method === "POST" && { "TXPG-Idempotence-Key": randomUUID() }),
            },
            body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new ForteError(res.status, data.errorCode ?? "Unknown", data.errorDescription ?? "");
        }
        return data;
    }

    /**
     * CreateOrder → заказ в статусе Preparing и ссылка на оплату.
     * @param {{ amount: number, description: string, redirectUrl: string }} params
     */
    async function createOrder({ amount, description, redirectUrl }) {
        const { order } = await request("POST", "/order", {
            order: {
                typeRid: ORDER_TYPE_PURCHASE,
                language: "ru",
                amount: toForteAmount(amount),
                currency: FORTE_CURRENCY,
                hppRedirectUrl: redirectUrl,
                description,
                title: "Тибетская",
            },
        });
        if (!order?.id || !order?.password) {
            throw new ForteError(200, "InvalidResponse", "в ответе нет id или password заказа");
        }
        // В примерах банка пароль с пробелами: " k9xpta0t2b3i "
        const password = String(order.password).trim();
        const hppUrl = order.hppUrl || readConfig(env).hppUrl;
        return {
            forteOrderId: String(order.id),
            fortePassword: password,
            status: order.status,
            paymentUrl: buildFortePaymentUrl(hppUrl, order.id, password),
        };
    }

    /**
     * getOrder — текущий статус заказа у банка.
     * @param {string} forteOrderId
     * @param {string} fortePassword
     * @returns {Promise<{ id: number, status: string, amount: number, currency: string }>}
     */
    async function getOrder(forteOrderId, fortePassword) {
        const params = new URLSearchParams({ password: fortePassword, tranDetailLevel: "1" });
        const { order } = await request("GET", `/order/${encodeURIComponent(forteOrderId)}?${params}`);
        return order;
    }

    return { createOrder, getOrder };
}

export const forteClient = createForteClient();

/** Статус банка → статус PaymentSession. Неизвестные и промежуточные — ждём дальше */
const STATUS_MAP = Object.freeze({
    FullyPaid: "success",
    Closed: "success",
    Declined: "fail",
    Rejected: "fail",
    Refused: "fail",
    Cancelled: "fail",
    Expired: "fail",
});

/**
 * @param {string} forteStatus
 * @returns {"success" | "fail" | "pending"}
 */
export function mapForteStatus(forteStatus) {
    return STATUS_MAP[forteStatus] ?? "pending";
}
