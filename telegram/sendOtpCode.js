import axios from "axios";
import { isValidAuthPhone, normalizePhoneForWhatsApp, maskPhoneForLog } from "../whatsApp/normalizePhone.js";

/**
 * Код входа/регистрации клиента, партнёра и регистрации курьера уходит не пользователю, а в Telegram-группу
 * операторов: оператор вручную пересылает его в WhatsApp.
 *
 * Env: TELEGRAM_BOT_TOKEN_SUPPORT (тот же бот, что для поддержки и выводов),
 * TELEGRAM_OTP_CHAT_ID — id группы с кодами (в группе только операторы: коды дают вход в аккаунт).
 */
export const OTP_PURPOSE_LABELS = Object.freeze({
    "client-register": "Регистрация клиента",
    "client-login": "Вход клиента",
    "client-password-reset": "Восстановление пароля клиента",
    "partner-register": "Регистрация партнёра",
    "partner-login": "Вход партнёра",
    "courier-register": "Регистрация курьера",
});

const ALMATY_TIME_ZONE = "Asia/Almaty";
const TELEGRAM_TIMEOUT_MS = 10000;

const escapeHtml = (text) =>
    String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const formatAlmatyTime = (date) =>
    date.toLocaleString("ru-RU", { timeZone: ALMATY_TIME_ZONE, dateStyle: "short", timeStyle: "short" });

/**
 * HTML-сообщение для группы. Код в <code> — копируется одним нажатием.
 * Ссылка на чат — видимым текстом https://wa.me/<номер>: если спрятать её под «+7…»,
 * Telegram распознаёт текст как телефон и по нажатию предлагает звонок, а не WhatsApp.
 * @param {{ phoneNorm: string, code: string, purpose: string, sentAt?: Date }} params
 * @returns {string}
 */
export function buildOtpMessage({ phoneNorm, code, purpose, sentAt = new Date() }) {
    const purposeLabel = OTP_PURPOSE_LABELS[purpose] || purpose;
    return [
        `🔐 Код: <code>${escapeHtml(code)}</code>`,
        `Телефон: +${phoneNorm}`,
        `WhatsApp: https://wa.me/${phoneNorm}`,
        `Назначение: ${escapeHtml(purposeLabel)}`,
        `Время: ${formatAlmatyTime(sentAt)}`,
    ].join("\n");
}

/**
 * Отправляет код в Telegram-группу операторов. Ответ как у sendWhatsAppOtp.
 * @param {string} rawPhone
 * @param {string} code
 * @param {string} purpose ключ OTP_PURPOSE_LABELS
 * @param {{ post?: Function, env?: Record<string, string | undefined>, logger?: Pick<Console, "log" | "error"> }} [deps]
 * @returns {Promise<{ ok: true } | { ok: false, error: string }>}
 */
export async function sendTelegramOtp(rawPhone, code, purpose, { post = axios.post, env = process.env, logger = console } = {}) {
    const phoneNorm = normalizePhoneForWhatsApp(rawPhone);
    const masked = maskPhoneForLog(phoneNorm || rawPhone);

    if (!isValidAuthPhone(phoneNorm)) {
        logger.error(`[OTP Telegram] INVALID_PHONE phone=${masked}`);
        return { ok: false, error: "INVALID_PHONE" };
    }

    const token = env.TELEGRAM_BOT_TOKEN_SUPPORT;
    const chatId = env.TELEGRAM_OTP_CHAT_ID;
    if (!token || !chatId) {
        logger.error("[OTP Telegram] не заданы TELEGRAM_BOT_TOKEN_SUPPORT и/или TELEGRAM_OTP_CHAT_ID");
        return { ok: false, error: "TELEGRAM_NOT_CONFIGURED" };
    }

    try {
        const { data } = await post(
            `https://api.telegram.org/bot${token}/sendMessage`,
            {
                chat_id: chatId,
                text: buildOtpMessage({ phoneNorm, code, purpose }),
                parse_mode: "HTML",
                disable_web_page_preview: true,
            },
            { timeout: TELEGRAM_TIMEOUT_MS }
        );
        if (!data?.ok) {
            const error = data?.description || "telegram_api_error";
            logger.error(`[OTP Telegram] ошибка, phone=${masked}:`, error);
            return { ok: false, error };
        }
        logger.log(`[OTP Telegram] код отправлен в группу, purpose=${purpose}, phone=${masked}`);
        return { ok: true };
    } catch (err) {
        const error = err?.response?.data?.description || err?.message || "unknown_error";
        logger.error(`[OTP Telegram] исключение, phone=${masked}:`, error);
        return { ok: false, error };
    }
}
