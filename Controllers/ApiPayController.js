/**
 * ApiPay.kz (Kaspi Pay через QR) — контроллер
 * Документация: https://apipay.kz/docs
 *
 * Endpoints:
 *  - POST /api/apipay/qr/create     — создать QR-счёт
 *  - GET  /api/apipay/qr/:id        — получить локальную инфу о счёте + опц. синк с ApiPay
 *  - POST /api/apipay/qr/:id/cancel — отменить счёт
 *  - POST /api/apipay/qr/check      — пакетно проверить статусы по нашим записям
 *  - POST /api/apipay/webhook       — приём webhook-ов от ApiPay (HMAC-SHA256)
 */

import "dotenv/config";
import mongoose from "mongoose";
import ApiPayInvoice from "../Models/ApiPayInvoice.js";
import Client from "../Models/Client.js";
import ClientPayment from "../Models/ClientPayment.js";
import Order from "../Models/Order.js";
import Courier from "../Models/Courier.js";
import CourierAggregator from "../Models/CourierAggregator.js";
import User from "../Models/User.js";
import { createClientOrderCore } from "./MobileController.js";
import { ORDER_EXISTS_CODES } from "../utils/clientOrderDuplicate.js";
import { isOwnedByClient, toStoredPendingOrderDraft } from "../utils/pendingOrderDraft.js";
import {
    buildCreditOperationLogs,
    buildPaymentCreditInc,
    CouponPurchaseError,
    resolveCouponPurchase,
    toStoredCouponPurchase,
} from "../utils/couponPurchase.js";
import ClientOperationLog from "../Models/ClientOperationLog.js";
import {
    createQrInvoice as apipayCreateQrInvoice,
    getInvoice as apipayGetInvoice,
    cancelInvoice as apipayCancelInvoice,
    checkInvoicesStatus as apipayCheckInvoicesStatus,
    verifyApiPayWebhook,
    APIPAY_WEBHOOK_SECRET,
} from "../utils/apipay.js";

function collectClientFcmTokens(client) {
    const list = [...(client?.notificationPushTokens || [])];
    const legacy = client?.notificationPushToken;
    if (legacy && typeof legacy === "string" && legacy.trim()) {
        list.push(legacy.trim());
    }
    return [...new Set(list.filter(Boolean))];
}

/** Унифицированная проверка sandbox / ошибок API */
function isOk(status) {
    return status >= 200 && status < 300;
}

/** Что из счёта видит клиентское приложение (без webhook-событий и ответов ApiPay) */
function toClientInvoice(doc) {
    return {
        _id: doc._id,
        id: doc._id,
        apipayInvoiceId: doc.apipayInvoiceId,
        amount: doc.amount,
        status: doc.status,
        paidAt: doc.paidAt || null,
        qrTokenUrl: doc.qrTokenUrl || null,
        qrExpiresAt: doc.qrExpiresAt || null,
        pendingOrderApplied: doc.pendingOrderApplied === true,
    };
}

/** :id — наш _id или apipayInvoiceId */
async function findInvoiceByParam(id) {
    let doc = null;
    if (/^[0-9]+$/.test(id)) {
        doc = await ApiPayInvoice.findOne({ apipayInvoiceId: Number(id) });
    }
    if (!doc) doc = await ApiPayInvoice.findById(id).catch(() => null);
    return doc;
}

/**
 * POST /api/apipay/qr/create
 * Body:
 *  - amount:   number   — сумма в KZT (обязательно).
 *  - clientId: ObjectId — необязательно; клиент берётся из токена, чужой clientId — 403.
 *  - pendingOrderDraft: object (опционально) — черновик заказа мобильного приложения
 *    (тот же формат, что и тело addOrderClientMobile), который нужно создать сразу
 *    после зачисления баланса — даже если клиент не вернётся в приложение.
 *  - purchaseCoupons: true (опционально) — докупить недостающие на этот заказ талоны:
 *    сумму считает сервер (utils/couponPurchase.js), amount из запроса не используется.
 */
export const createQrInvoice = async (req, res) => {
    try {
        const { amount: requestedAmount, clientId: bodyClientId, pendingOrderDraft, purchaseCoupons } = req.body || {};
        // Пополняем только себя: иначе по чужому clientId можно создать счёт с заказом на чужой адрес
        if (bodyClientId && !isOwnedByClient(bodyClientId, req.userId)) {
            return res.status(403).json({ success: false, message: "Нет доступа" });
        }
        const clientId = req.userId;
        const storedDraft = toStoredPendingOrderDraft(pendingOrderDraft);

        let couponPlan = null;
        if (purchaseCoupons === true) {
            try {
                couponPlan = await resolveCouponPurchase({ ClientModel: Client, clientId, draft: storedDraft });
            } catch (error) {
                if (error instanceof CouponPurchaseError) {
                    return res.status(400).json({ success: false, message: error.message });
                }
                throw error;
            }
        }
        const amount = couponPlan ? couponPlan.amount : requestedAmount;

        if (!amount || Number(amount) <= 0) {
            return res.status(400).json({
                success: false,
                message: "Укажите amount (> 0)",
            });
        }
        const payload = { amount: Number(amount) };

        console.log("[ApiPay] createQrInvoice REQUEST:", {
            amount: payload.amount,
            clientId,
            hasPendingOrderDraft: storedDraft !== null,
            couponPurchase: toStoredCouponPurchase(couponPlan),
        });

        const { status, data } = await apipayCreateQrInvoice(payload);

        if (!isOk(status)) {
            console.error("[ApiPay] createQrInvoice FAIL:", status, data);
            return res.status(status >= 400 && status < 600 ? status : 502).json({
                success: false,
                message: data?.message || "Ошибка ApiPay при создании QR-счёта",
                errors: data?.errors || null,
            });
        }

        const localDoc = await ApiPayInvoice.create({
            apipayInvoiceId: data.id,
            client: clientId,
            amount: Number(data.amount ?? amount ?? 0),
            status: data.status || "pending",
            kaspiInvoiceId: data.kaspi_invoice_id || null,
            qrImageUrl: data.qr_image_url || null,
            qrTokenUrl: data.qr_token_url || null,
            qrExpiresAt: data.qr_expires_at ? new Date(data.qr_expires_at) : null,
            isSandbox: !!data.is_sandbox,
            lastResponse: data,
            pendingOrderDraft: storedDraft,
            couponPurchase: toStoredCouponPurchase(couponPlan),
        });

        console.log("[ApiPay] createQrInvoice SUCCESS:", {
            apipayInvoiceId: data.id,
            status: data.status,
            clientId,
        });

        return res.status(201).json({
            success: true,
            invoice: {
                id: localDoc._id,
                apipayInvoiceId: localDoc.apipayInvoiceId,
                amount: localDoc.amount,
                status: localDoc.status,
                qrImageUrl: localDoc.qrImageUrl,
                qrTokenUrl: localDoc.qrTokenUrl,
                qrExpiresAt: localDoc.qrExpiresAt,
                isSandbox: localDoc.isSandbox,
            },
        });
    } catch (err) {
        console.error("[ApiPay] createQrInvoice ERROR:", err?.message);
        return res.status(500).json({
            success: false,
            message: "Внутренняя ошибка при создании QR-счёта",
        });
    }
};

/**
 * GET /api/apipay/qr/:id?sync=1 (клиент из токена, только свой счёт)
 * :id — наш _id (локальный) ИЛИ apipayInvoiceId.
 * Если ?sync=1 — дополнительно сходит в ApiPay и обновит статус локально.
 * Оплаченный счёт обрабатывается здесь же, как webhook (зачисление и заказ из черновика):
 * иначе приложение видело «paid» раньше webhook-а и отправляло заказ без денег на балансе.
 */
export const getQrInvoice = async (req, res) => {
    try {
        const { id } = req.params;
        const sync = req.query?.sync === "1" || req.query?.sync === "true";

        let doc = await findInvoiceByParam(id);
        // Чужой счёт — как несуществующий: номера счетов идут подряд
        if (!doc || !isOwnedByClient(doc.client, req.userId)) {
            return res
                .status(404)
                .json({ success: false, message: "Счёт не найден" });
        }

        if (sync) {
            const { status, data } = await apipayGetInvoice(doc.apipayInvoiceId);
            if (isOk(status) && data?.status === "paid") {
                // Атомарный claim внутри: webhook, пришедший одновременно, второй раз не зачислит
                await handleInvoiceStatusChanged({
                    event: "invoice.sync",
                    invoice: { ...data, id: doc.apipayInvoiceId },
                });
                doc = (await ApiPayInvoice.findById(doc._id)) || doc;
            } else if (isOk(status)) {
                doc.status = data.status || doc.status;
                doc.kaspiInvoiceId = data.kaspi_invoice_id || doc.kaspiInvoiceId;
                doc.paidAt = data.paid_at ? new Date(data.paid_at) : doc.paidAt;
                doc.totalRefunded = Number(data.total_refunded ?? doc.totalRefunded);
                doc.isFullyRefunded = !!data.is_fully_refunded;
                doc.errorMessage = data.error_message || null;
                doc.lastResponse = data;
                await doc.save();
            } else {
                console.warn("[ApiPay] getInvoice sync FAIL:", status, data);
            }
        }

        return res.json({ success: true, invoice: toClientInvoice(doc) });
    } catch (err) {
        console.error("[ApiPay] getQrInvoice ERROR:", err?.message);
        return res.status(500).json({
            success: false,
            message: "Внутренняя ошибка",
        });
    }
};

/**
 * POST /api/apipay/qr/:id/cancel
 * :id — наш _id или apipayInvoiceId.
 */
export const cancelQrInvoice = async (req, res) => {
    try {
        const { id } = req.params;
        const doc = await findInvoiceByParam(id);
        if (!doc || !isOwnedByClient(doc.client, req.userId)) {
            return res
                .status(404)
                .json({ success: false, message: "Счёт не найден" });
        }

        const { status, data } = await apipayCancelInvoice(doc.apipayInvoiceId);
        if (!isOk(status)) {
            return res.status(status).json({
                success: false,
                message: data?.message || "Ошибка отмены счёта",
            });
        }

        doc.status = data?.invoice?.status || "cancelling";
        doc.lastResponse = data;
        await doc.save();

        return res.json({ success: true, invoice: toClientInvoice(doc) });
    } catch (err) {
        console.error("[ApiPay] cancelQrInvoice ERROR:", err?.message);
        return res.status(500).json({
            success: false,
            message: "Внутренняя ошибка",
        });
    }
};

/**
 * POST /api/apipay/qr/check
 * Body: { ids?: number[], onlyPending?: boolean }
 * Пакетно диспатчит проверку статусов по нашим ApiPay-id.
 */
export const checkQrInvoicesStatus = async (req, res) => {
    try {
        let { ids, onlyPending } = req.body || {};

        if (!Array.isArray(ids) || ids.length === 0) {
            const filter = onlyPending
                ? { status: { $in: ["pending", "processing"] } }
                : {};
            const docs = await ApiPayInvoice.find(filter)
                .select("apipayInvoiceId")
                .limit(100)
                .lean();
            ids = docs.map((d) => d.apipayInvoiceId);
        }

        if (ids.length === 0) {
            return res.json({ success: true, invoices: [] });
        }

        const { status, data } = await apipayCheckInvoicesStatus(ids);
        if (!isOk(status)) {
            return res.status(status).json({
                success: false,
                message: data?.message || "Ошибка проверки статусов",
                errors: data?.errors || null,
            });
        }

        return res.json({ success: true, invoices: data?.invoices || [] });
    } catch (err) {
        console.error("[ApiPay] checkQrInvoicesStatus ERROR:", err?.message);
        return res.status(500).json({
            success: false,
            message: "Внутренняя ошибка",
        });
    }
};

/**
 * POST /getCourierQrInvoicesForSuperAdmin
 * История QR-счетов (Kaspi Pay), сгенерированных курьерами при доставке заказа
 * (ApiPayInvoice с заполненным order — в отличие от пополнений баланса клиентом, там order = null).
 * Body: { startDate?, endDate?, status?, search? } — даты фильтруют по createdAt (дате создания QR).
 */
export const getCourierQrInvoicesForSuperAdmin = async (req, res) => {
    try {
        const admin = await User.findById(req.userId);
        if (!admin || admin.role !== "superAdmin") {
            return res.status(403).json({
                success: false,
                message: "Нет доступа",
            });
        }

        const { startDate, endDate, status, search } = req.body || {};
        const filter = { order: { $ne: null } };

        if (startDate && endDate && String(startDate).length === 10 && String(endDate).length === 10) {
            const start = new Date(`${startDate}T00:00:00.000`);
            const end = new Date(`${endDate}T23:59:59.999`);
            filter.createdAt = { $gte: start, $lte: end };
        }

        if (status && status !== "all") {
            filter.status = status;
        }

        const q = search != null ? String(search).trim() : "";
        if (q) {
            const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const regex = new RegExp(escaped, "i");
            const orderOrConditions = [{ "address.name": regex }, { "address.phone": regex }];
            if (mongoose.Types.ObjectId.isValid(q)) {
                orderOrConditions.push({ _id: new mongoose.Types.ObjectId(q) });
            }
            const [couriers, aggregators, clients, matchedOrders] = await Promise.all([
                Courier.find({ $or: [{ fullName: regex }, { phone: regex }] }).select("_id").lean(),
                CourierAggregator.find({ $or: [{ fullName: regex }, { phone: regex }] }).select("_id").lean(),
                Client.find({ $or: [{ fullName: regex }, { mail: regex }, { phone: regex }] }).select("_id").lean(),
                Order.find({ $or: orderOrConditions }).select("_id").lean(),
            ]);
            const courierIds = couriers.map((c) => c._id);
            const aggregatorIds = aggregators.map((c) => c._id);
            const clientIds = clients.map((c) => c._id);
            const orders = await Order.find({
                $or: [
                    { courier: { $in: courierIds } },
                    { courierAggregator: { $in: aggregatorIds } },
                    { client: { $in: clientIds } },
                    { _id: { $in: matchedOrders.map((o) => o._id) } },
                ],
            }).select("_id").lean();
            const orderIds = orders.map((o) => o._id);
            if (orderIds.length === 0) {
                return res.json({
                    success: true,
                    summary: { totalCount: 0, paidCount: 0, totalAmountPaid: 0 },
                    invoices: [],
                });
            }
            filter.order = { $in: orderIds };
        }

        const agg = await ApiPayInvoice.aggregate([
            { $match: filter },
            {
                $group: {
                    _id: null,
                    totalCount: { $sum: 1 },
                    paidCount: { $sum: { $cond: [{ $eq: ["$status", "paid"] }, 1, 0] } },
                    totalAmountPaid: {
                        $sum: { $cond: [{ $eq: ["$status", "paid"] }, "$amount", 0] },
                    },
                },
            },
        ]);
        const summary = agg[0] || { totalCount: 0, paidCount: 0, totalAmountPaid: 0 };

        const invoices = await ApiPayInvoice.find(filter)
            .sort({ createdAt: -1 })
            .populate({
                path: "order",
                select: "address sum date courier courierAggregator client",
                populate: [
                    { path: "courier", select: "fullName phone" },
                    { path: "courierAggregator", select: "fullName phone" },
                    { path: "client", select: "fullName mail phone" },
                ],
            })
            .limit(500)
            .lean();

        return res.json({ success: true, summary, invoices });
    } catch (err) {
        console.error("[ApiPay] getCourierQrInvoicesForSuperAdmin ERROR:", err?.message);
        return res.status(500).json({
            success: false,
            message: "Внутренняя ошибка",
        });
    }
};

/**
 * POST /api/apipay/webhook
 * Принимает события от ApiPay. Подключается с express.raw() — body будет Buffer.
 *
 * Обрабатываемые события:
 *  - invoice.status_changed
 *  - invoice.refunded
 *  - subscription.payment_succeeded
 *  - subscription.payment_failed
 *  - subscription.grace_period_started
 *  - subscription.expired
 *  - webhook.test
 *
 * Должны ответить 2xx в течение 10 секунд (Invoice webhook без ретраев).
 */
export const apipayWebhook = async (req, res) => {
    try {
        const signature =
            req.headers["x-webhook-signature"] ||
            req.headers["X-Webhook-Signature"];

        const rawBody = Buffer.isBuffer(req.body)
            ? req.body
            : Buffer.from(
                  typeof req.body === "string"
                      ? req.body
                      : JSON.stringify(req.body || {}),
                  "utf8"
              );

        if (!APIPAY_WEBHOOK_SECRET) {
            console.error("[ApiPay] webhook: APIPAY_WEBHOOK_SECRET не задан");
            return res
                .status(500)
                .send("Webhook secret not configured on server");
        }

        if (!verifyApiPayWebhook(rawBody, signature, APIPAY_WEBHOOK_SECRET)) {
            console.error("[ApiPay] webhook INVALID SIGNATURE", {
                signature: signature || null,
                bodyLength: rawBody?.length,
            });
            return res.status(401).send("Invalid signature");
        }

        let payload;
        try {
            payload = JSON.parse(rawBody.toString("utf8"));
        } catch (e) {
            console.error("[ApiPay] webhook JSON parse error:", e?.message);
            return res.status(400).send("Invalid JSON");
        }

        const event = payload?.event;
        console.log("[ApiPay] webhook RECEIVED:", {
            event,
            invoiceId: payload?.invoice?.id,
            subscriptionId: payload?.subscription?.id,
            source: payload?.source,
            timestamp: payload?.timestamp,
        });

        switch (event) {
            case "webhook.test": {
                console.log("[ApiPay] webhook.test OK");
                break;
            }

            case "invoice.status_changed":
                await handleInvoiceStatusChanged(payload);
                break;

            case "invoice.refunded":
                await handleInvoiceRefunded(payload);
                break;

            case "subscription.payment_succeeded":
            case "subscription.payment_failed":
            case "subscription.grace_period_started":
            case "subscription.expired":
                console.log(
                    "[ApiPay] subscription event:",
                    event,
                    "id:",
                    payload?.subscription?.id
                );
                break;

            default:
                console.warn("[ApiPay] webhook: неизвестный event:", event);
        }

        return res.status(200).send("OK");
    } catch (err) {
        console.error("[ApiPay] webhook ERROR:", err?.message);
        return res.status(500).send("Internal error");
    }
};

/* ----------------------- Внутренние обработчики ----------------------- */

async function handleInvoiceStatusChanged(payload) {
    const inv = payload?.invoice;
    if (!inv?.id) return;

    const newStatus = inv.status;
    const amount = Number(inv.amount || 0);

    // Если статус paid — атомарно «забираем» счёт на обработку (идемпотентность).
    // Условие paymentApplied: { $ne: true } гарантирует ровно один зачёт, даже при
    // повторной доставке webhook-а или гонке между обработчиками.
    if (newStatus === "paid") {
        const claimedDoc = await ApiPayInvoice.findOneAndUpdate(
            { apipayInvoiceId: inv.id, paymentApplied: { $ne: true } },
            {
                $set: {
                    status: newStatus,
                    kaspiInvoiceId: inv.kaspi_invoice_id || null,
                    paidAt: inv.paid_at ? new Date(inv.paid_at) : new Date(),
                    paymentApplied: true,
                    lastResponse: inv,
                },
                $push: {
                    webhookEvents: {
                        event: payload.event,
                        receivedAt: new Date(),
                        payload,
                    },
                },
            },
            { new: true }
        );

        if (claimedDoc) {
            console.log("[ApiPay] invoice.paid CLAIMED:", {
                apipayInvoiceId: claimedDoc.apipayInvoiceId,
                externalOrderId: claimedDoc.externalOrderId,
                clientId: claimedDoc.client?.toString() || null,
                amount,
            });

            if (claimedDoc.order || claimedDoc.externalOrderId) {
                // Счёт создан курьером под конкретный заказ (createOrderKaspiQrCourierAggregator) —
                // это оплата ЭТОГО заказа, а не пополнение баланса клиента.
                await markOrderPaidByKaspi(claimedDoc, inv);
                return;
            }

            await topUpClientBalance(claimedDoc, inv);

            if (claimedDoc.pendingOrderDraft) {
                await completePendingOrderAfterTopUp(claimedDoc);
            }
            return;
        }

        // Сюда попадаем если: a) записи нет, или b) уже зачислено ранее
        const existing = await ApiPayInvoice.findOne({ apipayInvoiceId: inv.id });
        if (!existing) {
            console.warn(
                "[ApiPay] invoice.status_changed paid: локальной записи нет, apipayInvoiceId=",
                inv.id
            );
        } else {
            console.log(
                "[ApiPay] invoice.status_changed paid: уже обработано ранее, skip top-up. apipayInvoiceId=",
                inv.id
            );
            // Всё равно сохраним факт повторной доставки webhook-а
            existing.webhookEvents.push({
                event: payload.event,
                receivedAt: new Date(),
                payload,
            });
            existing.lastResponse = inv;
            await existing.save();
        }
        return;
    }

    // Прочие статусы (pending, cancelled, expired, partially_refunded, refunded, error)
    const doc = await ApiPayInvoice.findOneAndUpdate(
        { apipayInvoiceId: inv.id },
        {
            $set: {
                status: newStatus,
                kaspiInvoiceId: inv.kaspi_invoice_id || null,
                paidAt: inv.paid_at ? new Date(inv.paid_at) : null,
                errorMessage: inv.error_message || null,
                lastResponse: inv,
            },
            $push: {
                webhookEvents: {
                    event: payload.event,
                    receivedAt: new Date(),
                    payload,
                },
            },
        },
        { new: true }
    );

    if (!doc) {
        console.warn(
            "[ApiPay] invoice.status_changed: локальной записи нет, apipayInvoiceId=",
            inv.id
        );
        return;
    }

    console.log("[ApiPay] invoice.status_changed APPLIED:", {
        apipayInvoiceId: doc.apipayInvoiceId,
        externalOrderId: doc.externalOrderId,
        status: doc.status,
    });
}

/**
 * Пополняет баланс клиента, пишет ClientPayment и отправляет push.
 * Вызывается ТОЛЬКО после успешного атомарного claim в handleInvoiceStatusChanged.
 */
async function topUpClientBalance(doc, inv) {
    const amount = Number(inv.amount || doc.amount || 0);
    if (!(amount > 0)) {
        console.error(
            "[ApiPay] topUpClientBalance: некорректная сумма",
            { apipayInvoiceId: doc.apipayInvoiceId, amount }
        );
        return;
    }
    if (!doc.client) {
        console.warn(
            "[ApiPay] topUpClientBalance: у счёта нет привязки к клиенту (client=null), пропуск. apipayInvoiceId=",
            doc.apipayInvoiceId
        );
        return;
    }

    // $inc, а не чтение + save: параллельное списание заказа иначе затирало бы пополнение.
    // Покупка талонов — бутыли, остаток на баланс (utils/couponPurchase.js)
    const inc = buildPaymentCreditInc(amount, doc.couponPurchase);
    let client;
    try {
        client = await Client.findOneAndUpdate(
            { _id: doc.client },
            { $inc: inc },
            { new: true }
        );
    } catch (e) {
        console.error("[ApiPay] topUpClientBalance: $inc balance error:", e?.message);
        return;
    }

    if (!client) {
        console.error(
            "[ApiPay] topUpClientBalance: клиент не найден",
            { clientId: doc.client?.toString(), apipayInvoiceId: doc.apipayInvoiceId }
        );
        return;
    }

    const prevBalance = (Number(client.balance) || 0) - (inc.balance || 0);
    if (doc.couponPurchase) {
        try {
            await ClientOperationLog.insertMany(
                buildCreditOperationLogs({
                    clientId: client._id,
                    inc,
                    updatedClient: client,
                    changedBy: "Kaspi (приложение)",
                    reason: `Покупка талонов, счёт Kaspi ${doc.apipayInvoiceId}`,
                })
            );
        } catch (e) {
            console.error("[ApiPay] журнал покупки талонов:", e?.message);
        }
    }

    console.log("[ApiPay] balance top-up SUCCESS:", {
        clientId: client._id.toString(),
        apipayInvoiceId: doc.apipayInvoiceId,
        amount,
        balanceBefore: prevBalance,
        balanceAfter: client.balance,
    });

    try {
        await ClientPayment.create({
            client: client._id,
            paidAt: doc.paidAt || new Date(),
            amount,
            currency: "KZT",
            status: "success",
            cardLast4: null,
            sessionOrderId: doc.externalOrderId || `apipay-${doc.apipayInvoiceId}`,
            providerInvoiceId: String(doc.apipayInvoiceId),
            rawProviderStatus: inv.status || "paid",
        });
    } catch (e) {
        console.error("[ApiPay] ClientPayment.create (не критично):", e?.message);
    }

    const fcmTokens = collectClientFcmTokens(client);
    if (fcmTokens.length > 0) {
        try {
            const { pushClientBalanceTopUpData } = await import(
                "../pushNotificationClient.js"
            );
            await pushClientBalanceTopUpData(
                fcmTokens,
                {
                    orderId: doc.externalOrderId || `apipay-${doc.apipayInvoiceId}`,
                    amount,
                    balanceAfter: client.balance,
                },
                { clientId: client._id }
            );
        } catch (pushErr) {
            console.error(
                "[ApiPay] push balance refresh:",
                pushErr?.message
            );
        }
    } else {
        console.log(
            "[ApiPay] нет FCM-токенов у клиента, пропуск служебного пуша обновления баланса"
        );
    }
}

/**
 * Счёт был создан курьером под конкретный заказ (createOrderKaspiQrCourierAggregator).
 * Оплата — это оплата ЗАКАЗА, а не пополнение баланса клиента: баланс здесь не трогаем,
 * только помечаем сам заказ оплаченным, чтобы курьер видел актуальный статус сразу,
 * не дожидаясь ручного опроса (checkOrderKaspiQrCourierAggregator).
 */
async function markOrderPaidByKaspi(doc, inv) {
    const orderId = doc.order || doc.externalOrderId;
    if (!orderId) return;

    try {
        await Order.updateOne(
            { _id: orderId },
            {
                $set: {
                    "qrCodeData.status": "paid",
                },
            }
        );
        console.log("[ApiPay] order marked as paid by Kaspi QR:", {
            orderId: String(orderId),
            apipayInvoiceId: doc.apipayInvoiceId,
            amount: Number(inv.amount || doc.amount || 0),
        });
    } catch (e) {
        console.error("[ApiPay] markOrderPaidByKaspi error:", e?.message);
    }
}

/**
 * Создаёт заказ из pendingOrderDraft сразу после зачисления баланса — работает,
 * даже если клиент не вернулся в приложение (например, оплатил Kaspi QR и закрыл его).
 * Идемпотентно: claim через pendingOrderApplied гарантирует ровно одну попытку создания
 * на счёт. Если клиент всё же вернулся в приложение и заказ уже был создан "живьём" —
 * createClientOrderCore вернёт код ORDER_EXISTS_CODES — здесь это не ошибка.
 */
async function completePendingOrderAfterTopUp(doc) {
    const claimed = await ApiPayInvoice.findOneAndUpdate(
        { _id: doc._id, pendingOrderApplied: { $ne: true } },
        { $set: { pendingOrderApplied: true } },
        { new: false }
    );
    if (!claimed) return;

    try {
        const result = await createClientOrderCore({
            ...doc.pendingOrderDraft,
            clientId: doc.client,
        });
        if (result.success) {
            console.log("[ApiPay] pending order auto-created after top-up:", {
                apipayInvoiceId: doc.apipayInvoiceId,
                orderId: result.order?._id?.toString(),
            });
        } else if (result.code === ORDER_EXISTS_CODES.createdAfterPayment || result.code === ORDER_EXISTS_CODES.duplicate) {
            console.log("[ApiPay] pending order already existed (client returned to app in time):", {
                apipayInvoiceId: doc.apipayInvoiceId,
            });
        } else {
            console.warn("[ApiPay] pending order auto-create FAILED:", {
                apipayInvoiceId: doc.apipayInvoiceId,
                message: result.message,
            });
        }
    } catch (e) {
        console.error("[ApiPay] completePendingOrderAfterTopUp error:", e?.message);
    }
}

async function handleInvoiceRefunded(payload) {
    const inv = payload?.invoice;
    const refund = payload?.refund;
    if (!inv?.id) return;

    const doc = await ApiPayInvoice.findOneAndUpdate(
        { apipayInvoiceId: inv.id },
        {
            status: inv.status,
            totalRefunded: Number(inv.total_refunded || 0),
            isFullyRefunded: !!inv.is_fully_refunded,
            lastResponse: inv,
            $push: {
                webhookEvents: {
                    event: payload.event,
                    receivedAt: new Date(),
                    payload,
                },
            },
        },
        { new: true }
    );

    if (!doc) {
        console.warn(
            "[ApiPay] invoice.refunded: локальной записи нет, apipayInvoiceId=",
            inv.id
        );
        return;
    }

    console.log("[ApiPay] invoice.refunded APPLIED:", {
        apipayInvoiceId: doc.apipayInvoiceId,
        externalOrderId: doc.externalOrderId,
        totalRefunded: doc.totalRefunded,
        refundId: refund?.id,
    });
}
