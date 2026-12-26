/**
 * Pay Plus (Payplus) — контроллер платежей
 * Документация: https://payplus.kz/docs/en/ | API: PAYPLUS_BASE_URL (по умолчанию https://ventrapay.net)
 *
 * Endpoints:
 * - POST /api/payment/create — создание платежа, возврат URL формы Payplus
 * - POST /api/payment/payplus-callback — callback от Payplus (process_url)
 * - GET  /api/payment/widget-page?sessionId=xxx — HTML-страница для WebView
 * - POST /api/payment/widget-config — конфиг для мобильного приложения (sessionId, widgetPageUrl)
 */

import "dotenv/config";
import mongoose from "mongoose";
import Client from "../Models/Client.js";
import ClientPayment from "../Models/ClientPayment.js";
import PaymentSession from "../PaymentSession.js";
import User from "../Models/User.js";
import { buildPaymentFormSign, verifyCallbackSign } from "../utils/payplusUtils.js";
import { extractPayplusCardLast4 } from "../utils/extractPayplusCardLast4.js";
import { ClientAccessError, loadAccessibleClient } from "../utils/crmClientAccess.js";
import { INVOICE_PAYMENT_ORDER_PREFIX } from "../utils/invoicePayment.js";
import { FORTE_ORDER_PREFIX, syncForteSession } from "../utils/forteSync.js";

const ALMATY_UTC_OFFSET = "+05:00";

function collectClientFcmTokens(client) {
    const list = [...(client?.notificationPushTokens || [])];
    const legacy = client?.notificationPushToken;
    if (legacy && typeof legacy === "string" && legacy.trim()) {
        list.push(legacy.trim());
    }
    return [...new Set(list.filter(Boolean))];
}

const PAYPLUS_BASE_URL =
    process.env.PAYPLUS_BASE_URL || "https://ventrapay.net";
const PAYPLUS_MERCHANT = process.env.PAYPLUS_MERCHANT || "";
const PAYPLUS_SECRET = process.env.PAYPLUS_SECRET || "";
const API_BASE_URL = process.env.API_BASE_URL || "https://api.tibetskayacrm.kz";

/** Pay Plus поддерживает: USD, EUR, KZT, BRL, MXN, INR, AZN. Используем только KZT. */
const PAYPLUS_CURRENCY = "KZT";

function generateOrderId() {
    return `PP${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
}

/** Запись в журнал оплат (не влияет на успех callback) */
async function persistClientPayment({ session, data, status }) {
    const amountRaw = parseFloat(data.co_amount || 0);
    const amount =
        Number.isFinite(amountRaw) && amountRaw > 0 ? amountRaw : session.amount;
    const cardLast4 = extractPayplusCardLast4(data);
    try {
        await ClientPayment.create({
            client: session.clientId,
            paidAt: new Date(),
            amount,
            currency: session.currency || "KZT",
            status,
            cardLast4: cardLast4 && cardLast4.length === 4 ? cardLast4 : null,
            sessionOrderId: session.orderId,
            providerInvoiceId: data.co_inv_id != null ? String(data.co_inv_id) : null,
            rawProviderStatus:
                data.co_inv_st != null ? String(data.co_inv_st) : null,
        });
    } catch (e) {
        console.error("[Payplus] persistClientPayment (не критично):", e?.message);
    }
}

/**
 * POST /api/payment/create
 * Body: { sum, email?, phone?, clientId? }
 * Создаёт сессию и возвращает URL формы Payplus
 */
export const createPayment = async (req, res) => {
    try {
        const { sum, email, phone, clientId } = req.body;
        console.log("[Payplus] createPayment REQUEST:", { sum, email, phone: phone ? "***" : undefined, clientId });

        if (!PAYPLUS_MERCHANT || !PAYPLUS_SECRET) {
            console.error("[Payplus] createPayment: PAYPLUS_MERCHANT или PAYPLUS_SECRET не заданы в .env");
            return res.status(500).json({
                success: false,
                message: "Платёжная система не настроена. Обратитесь к администратору.",
            });
        }

        if (!sum || Number(sum) <= 0) {
            return res.status(400).json({
                success: false,
                message: "Укажите корректную сумму",
            });
        }

        let client = null;
        if (clientId) {
            client = await Client.findById(clientId);
        }
        const mail = client?.mail || email;
        if (!mail) {
            return res.status(400).json({
                success: false,
                message: "Укажите email или clientId",
            });
        }

        if (!client) {
            client = await Client.findOne({ mail: mail.toLowerCase() });
        }
        if (!client) {
            return res.status(404).json({
                success: false,
                message: "Клиент не найден",
            });
        }

        const orderId = generateOrderId();
        const amount = Number(sum).toFixed(2);

        await PaymentSession.create({
            orderId,
            clientId: client._id,
            amount: Number(sum),
            currency: PAYPLUS_CURRENCY,
        });

        const params = {
            merchant: PAYPLUS_MERCHANT,
            order: orderId,
            amount,
            currency: PAYPLUS_CURRENCY,
            item_name: "Popolnenie balansa Tibetskaya",
            first_name: (client.fullName || "Client").split(" ")[0].replace(/[^a-zA-Z]/g, "A") || "Client",
            last_name: (client.fullName || "User").split(" ")[1]?.replace(/[^a-zA-Z]/g, "U") || "User",
            user_id: String(client._id),
            payment_url: API_BASE_URL,
            country: "KZ",
            ip: req.ip || req.connection?.remoteAddress || "127.0.0.1",
            custom: "",
            email: client.mail || email || "",
            phone: (client.phone || phone || "").replace(/\D/g, "").slice(0, 15),
            lang: "ru",
        };

        const sign = buildPaymentFormSign(params, PAYPLUS_SECRET);
        params.sign = sign;

        const query = new URLSearchParams(params).toString();
        const paymentUrl = `${PAYPLUS_BASE_URL}/payment/form?${query}`;

        console.log("[Payplus] createPayment SUCCESS:", { orderId, clientId: client._id.toString(), amount: sum });
        return res.json({
            success: true,
            paymentUrl,
            orderId,
        });
    } catch (err) {
        console.error("[Payplus] createPayment ERROR:", err?.message);
        return res.status(500).json({
            success: false,
            message: "Ошибка создания платежа",
        });
    }
};

/**
 * POST /api/payment/payplus-callback
 * Callback от Payplus при успехе/ошибке платежа
 * Должен вернуть "OK"
 */
export const payplusCallback = async (req, res) => {
    try {
        const data = req.body && Object.keys(req.body).length ? req.body : req.query;
        console.log("[Payplus] payplusCallback RECEIVED:", {
            co_order_no: data.co_order_no,
            co_inv_st: data.co_inv_st,
            co_amount: data.co_amount,
            co_inv_id: data.co_inv_id,
        });

        if (!verifyCallbackSign(data, PAYPLUS_SECRET)) {
            console.error("[Payplus] payplusCallback INVALID SIGN");
            return res.status(400).send("Sign error");
        }

        const orderNo = data.co_order_no;
        const status = (data.co_inv_st || "").toLowerCase().trim();
        const amount = parseFloat(data.co_amount || 0);

        const session = await PaymentSession.findOne({ orderId: orderNo });
        if (!session) {
            console.error("[Payplus] payplusCallback SESSION NOT FOUND:", orderNo);
            return res.send("OK");
        }

        if (session.status !== "pending") {
            console.log("[Payplus] payplusCallback SKIP (already processed):", orderNo, "status:", session.status);
            return res.send("OK");
        }

        if (status === "success") {
            session.status = "success";
            session.coInvId = data.co_inv_id;
            await session.save();

            const client = await Client.findById(session.clientId);
            if (client) {
                const prevBalance = client.balance || 0;
                client.balance = prevBalance + amount;
                await client.save();
                console.log("[Payplus] payplusCallback SUCCESS:", {
                    orderId: orderNo,
                    clientId: client._id.toString(),
                    amount,
                    balanceBefore: prevBalance,
                    balanceAfter: client.balance,
                });

                const fcmTokens = collectClientFcmTokens(client);
                if (fcmTokens.length > 0) {
                    try {
                        const { pushClientBalanceTopUpData } = await import(
                            "../pushNotificationClient.js"
                        );
                        await pushClientBalanceTopUpData(
                            fcmTokens,
                            {
                                orderId: orderNo,
                                amount,
                                balanceAfter: client.balance,
                            },
                            { clientId: client._id }
                        );
                    } catch (pushErr) {
                        console.error(
                            "[Payplus] push balance refresh:",
                            pushErr?.message
                        );
                    }
                } else {
                    console.log(
                        "[Payplus] нет FCM-токенов у клиента, пропуск служебного пуша обновления баланса"
                    );
                }
            } else {
                console.error("[Payplus] payplusCallback CLIENT NOT FOUND:", session.clientId);
            }
            await persistClientPayment({ session, data, status: "success" });
        } else {
            session.status = "fail";
            await session.save();
            console.log("[Payplus] payplusCallback FAIL:", { orderId: orderNo, status: data.co_inv_st });
            await persistClientPayment({ session, data, status: "fail" });
        }

        return res.send("OK");
    } catch (err) {
        console.error("[Payplus] payplusCallback ERROR:", err?.message);
        return res.send("OK");
    }
};

/**
 * POST /api/payment/widget-config
 * Для мобильного приложения: создаёт сессию и возвращает URL страницы виджета
 * Body: { userId, amount, email?, phone? }
 */
export const getWidgetConfig = async (req, res) => {
    try {
        // Клиент — из токена: ответ содержит его почту и телефон
        const userId = req.userId;
        const { amount, email, phone } = req.body;
        console.log("[Payplus] getWidgetConfig REQUEST:", { userId, amount });

        if (!PAYPLUS_MERCHANT || !PAYPLUS_SECRET) {
            console.error("[Payplus] getWidgetConfig: PAYPLUS_MERCHANT или PAYPLUS_SECRET не заданы в .env");
            return res.status(500).json({
                success: false,
                message: "Платёжная система не настроена. Обратитесь к администратору.",
            });
        }

        if (!userId || !amount || Number(amount) <= 0) {
            return res.status(400).json({
                success: false,
                message: "Укажите userId и сумму",
            });
        }

        const client = await Client.findById(userId);
        if (!client) {
            return res.status(404).json({
                success: false,
                message: "Клиент не найден",
            });
        }

        const orderId = generateOrderId();
        const amountNum = Number(amount).toFixed(2);

        await PaymentSession.create({
            orderId,
            clientId: client._id,
            amount: Number(amount),
            currency: PAYPLUS_CURRENCY,
        });

        const params = {
            merchant: PAYPLUS_MERCHANT,
            order: orderId,
            amount: amountNum,
            currency: PAYPLUS_CURRENCY,
            item_name: "Popolnenie balansa Tibetskaya",
            first_name: (client.fullName || "Client").split(" ")[0].replace(/[^a-zA-Z]/g, "A") || "Client",
            last_name: (client.fullName || "User").split(" ")[1]?.replace(/[^a-zA-Z]/g, "U") || "User",
            user_id: String(client._id),
            payment_url: API_BASE_URL,
            country: "KZ",
            ip: req.ip || "127.0.0.1",
            custom: "",
            email: client.mail || email || "",
            phone: (client.phone || phone || "").replace(/\D/g, "").slice(0, 15),
            lang: "ru",
        };

        const sign = buildPaymentFormSign(params, PAYPLUS_SECRET);
        params.sign = sign;

        const query = new URLSearchParams(params).toString();
        const paymentUrl = `${PAYPLUS_BASE_URL}/payment/form?${query}`;

        const widgetPageUrl = `${API_BASE_URL}/api/payment/widget-page?sessionId=${orderId}`;

        console.log("[Payplus] getWidgetConfig SUCCESS:", {
            orderId,
            userId,
            amount,
            currency: params.currency,
            hasPaymentUrl: !!paymentUrl,
            paymentUrlPreview: paymentUrl ? paymentUrl.substring(0, 55) + "..." : "EMPTY",
        });
        return res.json({
            success: true,
            widgetPageUrl,
            paymentUrl,
            orderId,
        });
    } catch (err) {
        console.error("[Payplus] getWidgetConfig ERROR:", err?.message);
        return res.status(500).json({
            success: false,
            message: "Ошибка получения конфигурации",
        });
    }
};

/**
 * GET /api/payment/widget-page?sessionId=xxx
 * HTML-страница для WebView: редирект на Payplus или iframe
 */
export const getWidgetPage = async (req, res) => {
    const { sessionId } = req.query;
    console.log("[Payplus] getWidgetPage REQUEST:", { sessionId });

    if (!PAYPLUS_MERCHANT || !PAYPLUS_SECRET) {
        console.error("[Payplus] getWidgetPage: PAYPLUS_MERCHANT или PAYPLUS_SECRET не заданы в .env");
        return res.status(500).send(
            "<!DOCTYPE html><html><head><meta charset='utf-8'><title>Ошибка</title></head><body><h2>Платёжная система не настроена</h2><p>Обратитесь к администратору.</p></body></html>"
        );
    }

    if (!sessionId) {
        return res.status(400).send("Missing sessionId. URL: /api/payment/widget-page?sessionId=ORDER_ID");
    }

    const session = await PaymentSession.findOne({ orderId: sessionId });
    if (!session) {
        console.error("[Payplus] getWidgetPage SESSION NOT FOUND:", sessionId);
        return res.status(404).send(`Session not found for orderId: ${sessionId}. Call widget-config first.`);
    }

    console.log("[Payplus] getWidgetPage SUCCESS:", { orderId: sessionId, amount: session.amount });

    const params = {
        merchant: PAYPLUS_MERCHANT,
        order: session.orderId,
        amount: session.amount.toFixed(2),
        currency: PAYPLUS_CURRENCY,
        item_name: "Popolnenie balansa Tibetskaya",
        first_name: "Client",
        last_name: "User",
        user_id: String(session.clientId),
        payment_url: API_BASE_URL,
        country: "KZ",
        ip: "127.0.0.1",
        custom: "",
        email: "",
        phone: "",
        lang: "ru",
    };

    const client = await Client.findById(session.clientId);
    if (client) {
        params.first_name = (client.fullName || "Client").split(" ")[0].replace(/[^a-zA-Z]/g, "A") || "Client";
        params.last_name = (client.fullName || "User").split(" ")[1]?.replace(/[^a-zA-Z]/g, "U") || "User";
        params.email = client.mail || "";
        params.phone = (client.phone || "").replace(/\D/g, "").slice(0, 15);
    }

    const sign = buildPaymentFormSign(params, PAYPLUS_SECRET);
    params.sign = sign;

    const query = new URLSearchParams(params).toString();
    const paymentUrl = `${PAYPLUS_BASE_URL}/payment/form?${query}`;

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Оплата</title>
  <script>
    window.addEventListener('load', function() {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'widget-loaded' }));
      }
      window.location.href = ${JSON.stringify(paymentUrl)};
    });
  </script>
</head>
<body>
  <p>Загрузка...</p>
</body>
</html>`;

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(html);
};

const FRONTEND_URL = process.env.FRONTEND_URL || process.env.CLIENT_URL || "https://tibetskayacrm.kz";

/**
 * GET /api/payment/success
 * Страница успешной оплаты (success_url в настройках мерчанта Payplus)
 * Редирект на фронтенд или postMessage для WebView
 */
export const paymentSuccessPage = (req, res) => {
    console.log("[Payplus] paymentSuccessPage", req.query);
    const redirectUrl = `${FRONTEND_URL}/payment/success`;
    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Оплата успешна</title>
  <script>
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'payment-success' }));
      setTimeout(function() { window.close(); }, 500);
    } else if (window.opener) {
      window.opener.postMessage({ type: 'payment-success' }, '*');
      setTimeout(function() { window.close(); }, 500);
    } else {
      window.location.href = ${JSON.stringify(redirectUrl)};
    }
  </script>
</head>
<body style="font-family:sans-serif;text-align:center;padding:40px;">
  <h2>Оплата успешна</h2>
  <p>Спасибо за пополнение баланса. Перенаправление...</p>
</body>
</html>`;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(html);
};

/**
 * GET /api/payment/error
 * Страница ошибки оплаты (fail_url в настройках мерчанта Payplus)
 */
/**
 * GET /api/payment/session-status?orderId=...&userId=...
 * Для мобильного приложения: опрос статуса после оплаты (callback приходит раньше редиректа в WebView)
 */
export const getPaymentSessionStatus = async (req, res) => {
    try {
        const { orderId, userId } = req.query;
        if (!orderId || !userId) {
            return res.status(400).json({
                success: false,
                message: "Укажите orderId и userId",
            });
        }

        const session = await PaymentSession.findOne({ orderId: String(orderId) });
        if (!session) {
            return res.status(404).json({
                success: false,
                message: "Сессия не найдена",
            });
        }

        if (String(session.clientId) !== String(userId)) {
            return res.status(403).json({
                success: false,
                message: "Нет доступа",
            });
        }

        // У Forte нет callback: пока сессия ждёт, спрашиваем банк (не чаще раза в 3 с)
        let status = session.status;
        if (session.provider === "forte" && status === "pending") {
            try {
                status = (await syncForteSession(session.orderId)) ?? status;
            } catch (forteErr) {
                console.error("[Forte] session-status: банк недоступен", session.orderId, forteErr?.message);
            }
        }

        return res.json({
            success: true,
            status,
            amount: session.amount,
            orderId: session.orderId,
        });
    } catch (err) {
        console.error("[Payplus] getPaymentSessionStatus ERROR:", err?.message);
        return res.status(500).json({
            success: false,
            message: "Ошибка сервера",
        });
    }
};

export const paymentErrorPage = (req, res) => {
    console.log("[Payplus] paymentErrorPage", req.query);
    const redirectUrl = `${FRONTEND_URL}/payment/error`;
    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Ошибка оплаты</title>
  <script>
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'payment-error', message: 'Payment failed' }));
    } else if (window.opener) {
      window.opener.postMessage({ type: 'payment-error', message: 'Payment failed' }, '*');
    }
    setTimeout(function() {
      if (window.opener) window.close();
      else window.location.href = ${JSON.stringify(redirectUrl)};
    }, 1500);
  </script>
</head>
<body style="font-family:sans-serif;text-align:center;padding:40px;">
  <h2>Ошибка оплаты</h2>
  <p>Платёж не прошёл. Попробуйте снова.</p>
</body>
</html>`;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(html);
};

/** Оплаты по счетам юрлиц (applyInvoicePayment) — sessionOrderId «INV-<номер>»; префиксный regex использует индекс */
const INVOICE_PAYMENT_ORDER_PATTERN = new RegExp(`^${INVOICE_PAYMENT_ORDER_PREFIX}`);
/** online — пополнения картой и Kaspi (без оплат по счетам), invoice — только оплаты по счетам */
const PAYMENT_SOURCE_FILTERS = Object.freeze({
    online: { $not: INVOICE_PAYMENT_ORDER_PATTERN },
    invoice: INVOICE_PAYMENT_ORDER_PATTERN,
});

/**
 * POST /getClientPaymentsForSuperAdmin
 * Body: { startDate?, endDate?, searchClient?, paymentStatus?, source? } — paymentStatus: success | fail (опционально),
 * source: online (по умолчанию) | invoice
 */
export const getClientPaymentsForSuperAdmin = async (req, res) => {
    try {
        const admin = await User.findById(req.userId);
        if (!admin || admin.role !== "superAdmin") {
            return res.status(403).json({
                success: false,
                message: "Нет доступа",
            });
        }

        const { startDate, endDate, searchClient, paymentStatus, source = "online" } = req.body || {};
        if (!Object.hasOwn(PAYMENT_SOURCE_FILTERS, source)) {
            return res.status(400).json({ success: false, message: "Некорректный источник платежей" });
        }
        const filter = { sessionOrderId: PAYMENT_SOURCE_FILTERS[source] };

        if (startDate && endDate && String(startDate).length === 10 && String(endDate).length === 10) {
            // Даты из CRM — календарные дни Алматы; без явного смещения они
            // парсились бы в часовом поясе сервера и захватывали чужие часы.
            const start = new Date(`${startDate}T00:00:00.000${ALMATY_UTC_OFFSET}`);
            const end = new Date(`${endDate}T23:59:59.999${ALMATY_UTC_OFFSET}`);
            if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
                return res.status(400).json({
                    success: false,
                    message: "Некорректный формат даты, ожидается ГГГГ-ММ-ДД",
                });
            }
            filter.paidAt = { $gte: start, $lte: end };
        }

        if (paymentStatus === "success" || paymentStatus === "fail") {
            filter.status = paymentStatus;
        }

        const q = searchClient != null ? String(searchClient).trim() : "";
        if (q) {
            const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const regex = new RegExp(escaped, "i");
            const or = [
                { mail: regex },
                { phone: regex },
                { fullName: regex },
                { userName: regex },
            ];
            if (mongoose.Types.ObjectId.isValid(q)) {
                or.push({ _id: new mongoose.Types.ObjectId(q) });
            }
            const clients = await Client.find({ $or: or }).select("_id").lean();
            const ids = clients.map((c) => c._id);
            if (ids.length === 0) {
                return res.json({
                    success: true,
                    summary: {
                        totalCount: 0,
                        successCount: 0,
                        failCount: 0,
                        totalAmountSuccess: 0,
                    },
                    payments: [],
                });
            }
            filter.client = { $in: ids };
        }

        const matchStage = { ...filter };
        const agg = await ClientPayment.aggregate([
            { $match: matchStage },
            {
                $group: {
                    _id: null,
                    totalCount: { $sum: 1 },
                    successCount: {
                        $sum: { $cond: [{ $eq: ["$status", "success"] }, 1, 0] },
                    },
                    failCount: {
                        $sum: { $cond: [{ $eq: ["$status", "fail"] }, 1, 0] },
                    },
                    totalAmountSuccess: {
                        $sum: {
                            $cond: [{ $eq: ["$status", "success"] }, "$amount", 0],
                        },
                    },
                },
            },
        ]);
        const summary = agg[0] || {
            totalCount: 0,
            successCount: 0,
            failCount: 0,
            totalAmountSuccess: 0,
        };

        const payments = await ClientPayment.find(filter)
            .sort({ paidAt: -1 })
            .populate("client", "fullName mail phone userName balance")
            .limit(500)
            .lean();

        return res.json({
            success: true,
            summary,
            payments,
        });
    } catch (err) {
        console.error("[Payplus] getClientPaymentsForSuperAdmin:", err?.message);
        return res.status(500).json({
            success: false,
            message: "Ошибка сервера",
        });
    }
};

const CLIENT_PAYMENT_HISTORY_PAGE_SIZE = 20;
/** Номер заказа сессии Pay Plus (generateOrderId); остальные записи — пополнения через Kaspi QR (ApiPay) */
const PAYPLUS_ORDER_PREFIX = "PP";

/** @param {{ cardLast4?: string | null, sessionOrderId?: string }} payment */
function getClientPaymentMethod(payment) {
    if (String(payment.sessionOrderId || "").startsWith(INVOICE_PAYMENT_ORDER_PREFIX)) {
        return "invoice";
    }
    const orderId = String(payment.sessionOrderId || "");
    if (payment.cardLast4 || orderId.startsWith(PAYPLUS_ORDER_PREFIX) || orderId.startsWith(FORTE_ORDER_PREFIX)) {
        return "card";
    }
    return "kaspi";
}

/**
 * POST /getClientPaymentHistory { clientId, page? }
 * История оплат клиента для карточки клиента в CRM (суперадмин — любой клиент, франчайзи — свои).
 */
export const getClientPaymentHistory = async (req, res) => {
    try {
        const { clientId, page: rawPage } = req.body || {};
        const client = await loadAccessibleClient(req, clientId, "_id");
        const page = Math.max(1, Number.parseInt(rawPage, 10) || 1);

        const [payments, [summary]] = await Promise.all([
            ClientPayment.find({ client: client._id })
                .sort({ paidAt: -1 })
                .skip((page - 1) * CLIENT_PAYMENT_HISTORY_PAGE_SIZE)
                .limit(CLIENT_PAYMENT_HISTORY_PAGE_SIZE + 1)
                .select("paidAt amount currency status cardLast4 sessionOrderId")
                .lean(),
            ClientPayment.aggregate([
                { $match: { client: client._id } },
                {
                    $group: {
                        _id: null,
                        totalCount: { $sum: 1 },
                        successCount: { $sum: { $cond: [{ $eq: ["$status", "success"] }, 1, 0] } },
                        totalAmountSuccess: {
                            $sum: { $cond: [{ $eq: ["$status", "success"] }, "$amount", 0] },
                        },
                    },
                },
            ]),
        ]);

        const hasMore = payments.length > CLIENT_PAYMENT_HISTORY_PAGE_SIZE;
        return res.json({
            success: true,
            payments: payments.slice(0, CLIENT_PAYMENT_HISTORY_PAGE_SIZE).map((p) => ({
                _id: p._id,
                paidAt: p.paidAt,
                amount: p.amount,
                currency: p.currency,
                status: p.status,
                cardLast4: p.cardLast4,
                method: getClientPaymentMethod(p),
            })),
            hasMore,
            summary: {
                totalCount: summary?.totalCount || 0,
                successCount: summary?.successCount || 0,
                totalAmountSuccess: summary?.totalAmountSuccess || 0,
            },
        });
    } catch (error) {
        if (error instanceof ClientAccessError) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        console.error("[getClientPaymentHistory]", error?.message || error);
        return res.status(500).json({ success: false, message: "Ошибка сервера" });
    }
};
