/**
 * ForteBank e-Commerce — пополнение баланса картой (тестовая кнопка «Оплата через Forte»
 * в клиентском приложении; основной способ «Банковская карта» по-прежнему PayPlus).
 *
 * - POST /api/payment/forte/widget-config — checkAuth, клиент из токена: заказ в Forte, ссылка на оплату
 * - GET  /api/payment/forte/return?orderId= — сюда банк возвращает клиента; статус проверяем у банка
 * - POST /api/payment/forte/diagnostics — что увидела платёжная страница в приложении (Google Pay)
 * Опрос приложения — общий /api/payment/session-status (PaymentController), cron — utils/forteSessionsWatcher.js
 */

import { randomBytes } from "crypto";
import PaymentSession from "../PaymentSession.js";
import { forteClient, FORTE_CURRENCY, isForteConfigured } from "../utils/forteClient.js";
import { FORTE_ORDER_PREFIX, syncForteSession } from "../utils/forteSync.js";
import Client from "../Models/Client.js";
import { toStoredPendingOrderDraft } from "../utils/pendingOrderDraft.js";
import { CouponPurchaseError, resolveCouponPurchase, toStoredCouponPurchase } from "../utils/couponPurchase.js";
import PaymentDiagnostic from "../Models/PaymentDiagnostic.js";
import { createAttemptLimiter } from "../utils/attemptLimiter.js";
import {
    PaymentDiagnosticsError,
    formatDiagnosticLogLine,
    parseDiagnosticsReport,
} from "../utils/paymentDiagnostics.js";

const API_BASE_URL = process.env.API_BASE_URL || "https://api.tibetskayacrm.kz";
export const FORTE_MIN_TOP_UP = 100;
export const FORTE_MAX_TOP_UP = 500_000;
const ORDER_ID_PATTERN = /^FB[0-9a-f]{8,40}$/;
/** Страница «Проверяем оплату» обновляется каждые 3 с, не дольше ~2 минут */
const RETURN_REFRESH_SECONDS = 3;
const RETURN_MAX_ATTEMPTS = 40;

function generateForteOrderId() {
    return `${FORTE_ORDER_PREFIX}${Date.now()}${randomBytes(4).toString("hex")}`;
}

/**
 * @param {unknown} raw
 * @returns {number | null} сумма в тенге или null, если вне лимитов
 */
export function parseTopUpAmount(raw) {
    if (raw === null || raw === undefined || raw === "") return null;
    const amount = Math.round(Number(raw) * 100) / 100;
    if (!Number.isFinite(amount) || amount < FORTE_MIN_TOP_UP || amount > FORTE_MAX_TOP_UP) return null;
    return amount;
}

function redirectUrlFor(orderId) {
    const base = process.env.FORTE_REDIRECT_URL || `${API_BASE_URL}/api/payment/forte/return`;
    return `${base}?${new URLSearchParams({ orderId })}`;
}

/**
 * POST /api/payment/forte/widget-config { amount, pendingOrderDraft? }
 * Ответ как у PayPlus widget-config, чтобы PaymentWebView работал одинаково.
 * pendingOrderDraft — заказ, который сервер создаст сам сразу после зачисления (utils/forteSync.js).
 * purchaseCoupons: true — докупить недостающие на этот заказ талоны: сумму считает сервер
 * (utils/couponPurchase.js), amount из запроса не используется.
 */
export const createForteWidgetConfig = async (req, res) => {
    if (!isForteConfigured()) {
        return res.status(503).json({ success: false, message: "Оплата через Forte пока не настроена" });
    }
    const pendingOrderDraft = toStoredPendingOrderDraft(req.body?.pendingOrderDraft);
    let couponPlan = null;
    if (req.body?.purchaseCoupons === true) {
        try {
            couponPlan = await resolveCouponPurchase({ ClientModel: Client, clientId: req.userId, draft: pendingOrderDraft });
        } catch (error) {
            if (error instanceof CouponPurchaseError) {
                return res.status(400).json({ success: false, message: error.message });
            }
            console.error("[Forte] покупка талонов:", { clientId: String(req.userId), error: error?.message });
            return res.status(500).json({ success: false, message: "Не удалось создать платёж. Попробуйте позже." });
        }
    }
    const amount = parseTopUpAmount(couponPlan ? couponPlan.amount : req.body?.amount);
    if (amount === null) {
        return res.status(400).json({
            success: false,
            message: `Сумма пополнения — от ${FORTE_MIN_TOP_UP} до ${FORTE_MAX_TOP_UP} ₸`,
        });
    }

    const orderId = generateForteOrderId();
    try {
        const order = await forteClient.createOrder({
            amount,
            description: "Пополнение баланса Тибетская",
            redirectUrl: redirectUrlFor(orderId),
        });
        await PaymentSession.create({
            orderId,
            clientId: req.userId,
            amount,
            currency: FORTE_CURRENCY,
            provider: "forte",
            forteOrderId: order.forteOrderId,
            fortePassword: order.fortePassword,
            forteStatus: order.status,
            pendingOrderDraft,
            couponPurchase: toStoredCouponPurchase(couponPlan),
        });
        return res.json({ success: true, paymentUrl: order.paymentUrl, orderId });
    } catch (error) {
        console.error("[Forte] createForteWidgetConfig:", { orderId, clientId: String(req.userId), error: error?.message });
        return res.status(502).json({ success: false, message: "Не удалось создать платёж. Попробуйте позже." });
    }
};

/** @param {boolean} isFinal */
function checkingPage(isFinal) {
    const title = isFinal ? "Оплата обрабатывается" : "Подождите";
    const text = isFinal
        ? "Банк ещё не подтвердил оплату. Можно закрыть окно — баланс пополнится автоматически, когда банк подтвердит платёж."
        : "Проверяем оплату в банке…";
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Проверка оплаты</title>
</head>
<body style="font-family:sans-serif;text-align:center;padding:40px;">
  <h2>${title}</h2>
  <p>${text}</p>
</body>
</html>`;
}

/**
 * GET /api/payment/forte/return?orderId=FB…&attempt=n
 * Возврат на этот адрес не доказывает оплату (его можно открыть руками) — статус только от банка.
 */
export const forteReturn = async (req, res) => {
    const orderId = String(req.query.orderId || "");
    if (!ORDER_ID_PATTERN.test(orderId)) {
        return res.redirect(302, "/api/payment/error");
    }
    const attempt = Math.max(0, Number.parseInt(req.query.attempt, 10) || 0);

    let status;
    try {
        status = await syncForteSession(orderId, { force: attempt === 0 });
    } catch (error) {
        console.error("[Forte] forteReturn: банк недоступен", { orderId, error: error?.message });
        status = "pending";
    }

    if (status === null || status === "fail") return res.redirect(302, "/api/payment/error");
    if (status === "success") return res.redirect(302, "/api/payment/success");

    const isFinal = attempt >= RETURN_MAX_ATTEMPTS;
    if (!isFinal) {
        const next = new URLSearchParams({ orderId, attempt: String(attempt + 1) });
        res.setHeader("Refresh", `${RETURN_REFRESH_SECONDS}; url=/api/payment/forte/return?${next}`);
    }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    return res.send(checkingPage(isFinal));
};

/** Не больше 60 отчётов диагностики за 10 минут на клиента — защита базы от засорения */
const diagnosticsLimiter = createAttemptLimiter({ maxFailures: 60, windowMs: 10 * 60 * 1000 });

/**
 * POST /api/payment/forte/diagnostics {orderId?, provider?, events[]}
 * Что увидела платёжная страница в приложении клиента (utils/paymentDiagnostics.js).
 * Клиент — только из токена. Пишем в PaymentDiagnostic (30 дней) и строкой `[PaymentDiag]` в лог.
 */
export const saveForteDiagnostics = async (req, res) => {
    const clientId = String(req.userId);
    if (diagnosticsLimiter.retryAfterSeconds(clientId) > 0) {
        return res.status(429).json({ success: false, message: "Слишком много отчётов" });
    }
    let report;
    try {
        report = parseDiagnosticsReport(req.body);
    } catch (error) {
        if (error instanceof PaymentDiagnosticsError) {
            return res.status(400).json({ success: false, message: error.message });
        }
        throw error;
    }
    diagnosticsLimiter.registerFailure(clientId);
    const context = { clientId, orderId: report.orderId, provider: report.provider };
    for (const event of report.events) console.warn(formatDiagnosticLogLine(context, event));
    try {
        await PaymentDiagnostic.insertMany(
            report.events.map((event) => ({ client: clientId, orderId: report.orderId, provider: report.provider, ...event }))
        );
        return res.json({ success: true });
    } catch (error) {
        console.error("[saveForteDiagnostics]", error?.message || error);
        return res.status(500).json({ success: false, message: "Не удалось сохранить диагностику" });
    }
};
