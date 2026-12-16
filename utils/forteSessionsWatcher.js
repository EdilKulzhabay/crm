/**
 * Фоновая сверка незавершённых оплат Forte.
 * Клиент мог оплатить и закрыть приложение, не вернувшись на /forte/return и без опроса
 * session-status — без этого cron деньги спишутся, а баланс не пополнится.
 */

import cron from "node-cron";
import PaymentSession from "../PaymentSession.js";
import { isForteConfigured } from "./forteClient.js";
import { syncForteSession } from "./forteSync.js";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** Не трогаем совсем свежие: клиент ещё на странице банка, его опрашивает приложение */
const MIN_SESSION_AGE_MS = MINUTE_MS;
/** Срок жизни заказа банк не указал: после суток ожидания — последняя проверка и fail */
export const FORTE_SESSION_TTL_MS = 24 * HOUR_MS;
/** Окно поиска шире TTL: сессии с несовпавшей суммой остаются pending для ручного разбора */
const LOOKBACK_MS = 7 * 24 * HOUR_MS;
const BATCH_LIMIT = 100;

let isRunning = false;

export async function checkPendingForteSessions(now = Date.now()) {
    const sessions = await PaymentSession.find({
        provider: "forte",
        status: "pending",
        createdAt: { $gte: new Date(now - LOOKBACK_MS), $lte: new Date(now - MIN_SESSION_AGE_MS) },
    })
        .sort({ createdAt: 1 })
        .limit(BATCH_LIMIT)
        .select("orderId createdAt")
        .lean();

    for (const session of sessions) {
        const isExpired = now - new Date(session.createdAt).getTime() > FORTE_SESSION_TTL_MS;
        try {
            await syncForteSession(session.orderId, { force: true, failIfPending: isExpired });
        } catch (error) {
            // Одна сессия не должна останавливать остальные
            console.error("[Forte] watcher:", session.orderId, error?.message);
        }
    }
}

export function startForteSessionsWatcher() {
    if (!isForteConfigured()) {
        console.warn("[Forte] FORTE_LOGIN / FORTE_PASSWORD не заданы — фоновая сверка оплат Forte выключена");
        return;
    }
    cron.schedule("*/2 * * * *", async () => {
        if (isRunning) return;
        isRunning = true;
        try {
            await checkPendingForteSessions();
        } catch (error) {
            console.error("[Forte] watcher run:", error?.message);
        } finally {
            isRunning = false;
        }
    });
}
