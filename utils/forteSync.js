/**
 * Сверка сессии оплаты Forte с банком и зачисление на баланс.
 *
 * Вебхука у Forte нет, поэтому статус спрашиваем сами из трёх мест:
 * возврат клиента (/api/payment/forte/return), опрос приложения (/api/payment/session-status)
 * и cron (utils/forteSessionsWatcher.js). Все три могут сработать одновременно —
 * зачисление идёт только после атомарного pending → success, ровно один раз.
 *
 * Если приложение передало черновик заказа (PaymentSession.pendingOrderDraft), заказ создаётся
 * здесь же, сразу после зачисления — как у Kaspi (ApiPayController): клиент мог закрыть окно
 * оплаты, пока банк подтверждал платёж. Приложение, отправив тот же заказ позже, получает
 * «Заказ на эту дату уже существует» и считает это успехом (utils/clientOrderDuplicate.js).
 */

import Client from "../Models/Client.js";
import ClientOperationLog from "../Models/ClientOperationLog.js";
import { buildCreditOperationLogs, buildPaymentCreditInc } from "./couponPurchase.js";
import ClientPayment from "../Models/ClientPayment.js";
import PaymentSession from "../PaymentSession.js";
import { forteClient, FORTE_CURRENCY, mapForteStatus } from "./forteClient.js";
import { ORDER_EXISTS_CODES } from "./clientOrderDuplicate.js";

/** Заказ уже есть (клиент успел оформить сам) — не ошибка */
const ORDER_ALREADY_EXISTS = new Set([ORDER_EXISTS_CODES.createdAfterPayment, ORDER_EXISTS_CODES.duplicate]);

/** Приложение опрашивает каждые 2,5 с — банк спрашиваем не чаще */
export const FORTE_MIN_CHECK_INTERVAL_MS = 3_000;
export const FORTE_ORDER_PREFIX = "FB";

/** @param {{ notificationPushTokens?: string[], notificationPushToken?: string }} client */
function collectClientFcmTokens(client) {
    const list = [...(client?.notificationPushTokens || [])];
    const legacy = client?.notificationPushToken;
    if (typeof legacy === "string" && legacy.trim()) list.push(legacy.trim());
    return [...new Set(list.filter(Boolean))];
}

export const defaultForteSyncRepository = {
    findSession: (orderId) =>
        PaymentSession.findOne({ orderId, provider: "forte" }).select("+fortePassword").lean(),
    recordBankStatus: (sessionId, forteStatus, checkedAt) =>
        PaymentSession.updateOne({ _id: sessionId }, { $set: { forteStatus, forteCheckedAt: checkedAt } }),
    /** Атомарно: только из pending. null — сессию уже закрыл другой путь */
    claimSession: (sessionId, status, coInvId) =>
        PaymentSession.findOneAndUpdate(
            { _id: sessionId, status: "pending" },
            { $set: { status, ...(coInvId && { coInvId }) } },
            { new: true }
        ).lean(),
    /** $inc из buildPaymentCreditInc: деньги на баланс или купленные талоны */
    creditClient: (clientId, inc) =>
        Client.findOneAndUpdate({ _id: clientId }, { $inc: inc }, { new: true }).lean(),
    createOperationLogs: (rows) => ClientOperationLog.insertMany(rows),
    /** Атомарно: заказ из черновика создаётся не больше одного раза. null — уже создавался */
    claimPendingOrder: (sessionId) =>
        PaymentSession.findOneAndUpdate(
            { _id: sessionId, pendingOrderApplied: { $ne: true } },
            { $set: { pendingOrderApplied: true } },
            { new: true }
        ).lean(),
    createPendingOrder: async (draft, clientId) => {
        // Динамически: MobileController тянет почти весь бэкенд, а forteSync импортируют и тесты
        const { createClientOrderCore } = await import("../Controllers/MobileController.js");
        return createClientOrderCore({ ...draft, clientId });
    },
    createClientPayment: (data) => ClientPayment.create(data),
    notifyClient: async (client, payload) => {
        const tokens = collectClientFcmTokens(client);
        if (tokens.length === 0) return;
        const { pushClientBalanceTopUpData } = await import("../pushNotificationClient.js");
        await pushClientBalanceTopUpData(tokens, payload, { clientId: client._id });
    },
};

/**
 * @param {{ repo?: typeof defaultForteSyncRepository, bank?: { getOrder: Function }, logger?: Pick<Console, "error">, now?: () => number }} [deps]
 */
export function createForteSync({
    repo = defaultForteSyncRepository,
    bank = forteClient,
    logger = console,
    now = Date.now,
} = {}) {
    async function recordPayment(session, status, rawStatus) {
        try {
            await repo.createClientPayment({
                client: session.clientId,
                paidAt: new Date(now()),
                amount: session.amount,
                currency: session.currency || FORTE_CURRENCY,
                status,
                sessionOrderId: session.orderId,
                providerInvoiceId: session.forteOrderId,
                rawProviderStatus: rawStatus,
            });
        } catch (error) {
            // Журнал не влияет на зачисление: баланс уже изменён
            logger.error("[Forte] запись ClientPayment не удалась:", session.orderId, error?.message);
        }
    }

    /** Заказ из черновика после зачисления; ошибки только в лог — деньги уже на балансе */
    async function completePendingOrder(session) {
        if (!session.pendingOrderDraft) return;
        try {
            const claimed = await repo.claimPendingOrder(session._id);
            if (!claimed) return;
            const result = await repo.createPendingOrder(session.pendingOrderDraft, session.clientId);
            if (!result?.success && !ORDER_ALREADY_EXISTS.has(result?.code)) {
                logger.error("[Forte] заказ после оплаты не создан:", session.orderId, result?.message);
            }
        } catch (error) {
            logger.error("[Forte] заказ после оплаты:", session.orderId, error?.message);
        }
    }

    async function applySuccess(session, rawStatus) {
        const claimed = await repo.claimSession(session._id, "success", session.forteOrderId);
        if (!claimed) return;

        // Зачисляем сумму, которую создали сами и сверили с банком, а не из запроса.
        // Покупка талонов — бутыли по снимку цены, остаток на баланс
        const inc = buildPaymentCreditInc(session.amount, session.couponPurchase);
        const client = await repo.creditClient(session.clientId, inc);
        if (!client) {
            logger.error("[Forte] клиент не найден, оплата не зачислена:", session.orderId, String(session.clientId));
        }
        await recordPayment(session, "success", rawStatus);
        if (!client) return;
        if (session.couponPurchase) {
            try {
                await repo.createOperationLogs(
                    buildCreditOperationLogs({
                        clientId: session.clientId,
                        inc,
                        updatedClient: client,
                        changedBy: "Forte (приложение)",
                        reason: `Покупка талонов, оплата ${session.orderId}`,
                    })
                );
            } catch (error) {
                logger.error("[Forte] журнал покупки талонов:", session.orderId, error?.message);
            }
        }
        // До ответа «успех»: приложение, закрыв окно оплаты, сразу отправляет тот же заказ
        await completePendingOrder(session);
        try {
            await repo.notifyClient(client, {
                orderId: session.orderId,
                amount: session.amount,
                balanceAfter: client.balance,
            });
        } catch (error) {
            logger.error("[Forte] push об оплате:", session.orderId, error?.message);
        }
    }

    async function applyFail(session, rawStatus) {
        const claimed = await repo.claimSession(session._id, "fail");
        if (claimed) await recordPayment(session, "fail", rawStatus);
    }

    /** Банк подтвердил оплату — но сумма и валюта должны совпасть с нашим заказом */
    function matchesSession(order, session) {
        return Number(order.amount) === Number(session.amount) && order.currency === FORTE_CURRENCY;
    }

    /**
     * Спрашивает банк и закрывает сессию, если статус окончательный.
     * @param {string} orderId — PaymentSession.orderId ("FB…")
     * @param {{ force?: boolean, failIfPending?: boolean }} [options]
     *   force — не учитывать интервал опроса; failIfPending — сессия просрочена: всё ещё ждёт оплату → fail
     * @returns {Promise<"pending" | "success" | "fail" | null>} null — такой сессии Forte нет
     */
    async function syncForteSession(orderId, { force = false, failIfPending = false } = {}) {
        const session = await repo.findSession(orderId);
        if (!session) return null;
        if (session.status !== "pending") return session.status;

        const checkedAt = session.forteCheckedAt ? new Date(session.forteCheckedAt).getTime() : 0;
        if (!force && now() - checkedAt < FORTE_MIN_CHECK_INTERVAL_MS) return "pending";

        const order = await bank.getOrder(session.forteOrderId, session.fortePassword);
        await repo.recordBankStatus(session._id, order.status, new Date(now()));

        const mapped = mapForteStatus(order.status);
        if (mapped === "success") {
            if (!matchesSession(order, session)) {
                // Деньги списаны, но не на ту сумму: не зачисляем и не закрываем как fail
                logger.error("[Forte] сумма или валюта не совпадает, не зачислено — разобрать вручную:", {
                    orderId,
                    expected: session.amount,
                    bankAmount: order.amount,
                    bankCurrency: order.currency,
                });
                return "pending";
            }
            await applySuccess(session, order.status);
            return "success";
        }
        if (mapped === "fail" || failIfPending) {
            await applyFail(session, order.status);
            return "fail";
        }
        return "pending";
    }

    return { syncForteSession };
}

export const { syncForteSession } = createForteSync();
