import axios from "axios";
import { isValidAuthPhone, normalizePhoneForWhatsApp, maskPhoneForLog } from "./normalizePhone.js";

/**
 * Отправка OTP-кода клиенту напрямую через WhatsApp Cloud API (Meta) шаблоном категории
 * AUTHENTICATION. Такой шаблон содержит кнопку «Скопировать код» — у Meta это кнопка типа url,
 * поэтому код передаётся дважды: в body и в параметре кнопки с index 0.
 *
 * Env:
 * - META_WA_ACCESS_TOKEN — постоянный токен системного пользователя (обязателен)
 * - META_WA_PHONE_NUMBER_ID — id номера отправителя (обязателен)
 * - META_WA_OTP_TEMPLATE_NAME — имя одобренного шаблона (по умолчанию "otp_code")
 * - META_WA_OTP_TEMPLATE_LANG — язык шаблона (по умолчанию "ru")
 * - META_WA_GRAPH_VERSION — версия Graph API (по умолчанию "v23.0")
 */
const GRAPH_BASE_URL = "https://graph.facebook.com";
const DEFAULT_GRAPH_VERSION = "v23.0";
const DEFAULT_TEMPLATE_LANG = "ru";
const DEFAULT_TEMPLATE_NAME = "otp_code";
const META_TIMEOUT_MS = 10000;

/**
 * Тело запроса /messages для authentication-шаблона.
 * @param {{ to: string, code: string, templateName: string, lang: string }} params
 */
export function buildMetaOtpPayload({ to, code, templateName, lang }) {
    const codeParam = [{ type: "text", text: code }];
    return {
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
            name: templateName,
            language: { code: lang },
            components: [
                { type: "body", parameters: codeParam },
                { type: "button", sub_type: "url", index: "0", parameters: codeParam },
            ],
        },
    };
}

/** Graph API отдаёт ошибку в { error: { message, code } } — достаём читаемое описание. */
function extractMetaError(err) {
    const apiError = err?.response?.data?.error;
    if (apiError?.message) {
        return apiError.code ? `${apiError.message} (code ${apiError.code})` : apiError.message;
    }
    return err?.message || "unknown_error";
}

/**
 * Отправляет код в WhatsApp пользователю. Ответ как у sendTelegramOtp.
 * @param {string} rawPhone
 * @param {string} code
 * @param {string} purpose ключ OTP_PURPOSE_LABELS (только для логов)
 * @param {{ post?: Function, env?: Record<string, string | undefined>, logger?: Pick<Console, "log" | "error"> }} [deps]
 * @returns {Promise<{ ok: true } | { ok: false, error: string }>}
 */
export async function sendMetaWhatsAppOtp(rawPhone, code, purpose, { post = axios.post, env = process.env, logger = console } = {}) {
    const phoneNorm = normalizePhoneForWhatsApp(rawPhone);
    const masked = maskPhoneForLog(phoneNorm || rawPhone);

    if (!isValidAuthPhone(phoneNorm)) {
        logger.error(`[OTP Meta] INVALID_PHONE phone=${masked}`);
        return { ok: false, error: "INVALID_PHONE" };
    }

    const token = env.META_WA_ACCESS_TOKEN;
    const phoneNumberId = env.META_WA_PHONE_NUMBER_ID;
    const templateName = env.META_WA_OTP_TEMPLATE_NAME || DEFAULT_TEMPLATE_NAME;
    if (!token || !phoneNumberId) {
        logger.error("[OTP Meta] не заданы META_WA_ACCESS_TOKEN / META_WA_PHONE_NUMBER_ID");
        return { ok: false, error: "META_NOT_CONFIGURED" };
    }

    const version = env.META_WA_GRAPH_VERSION || DEFAULT_GRAPH_VERSION;
    const lang = env.META_WA_OTP_TEMPLATE_LANG || DEFAULT_TEMPLATE_LANG;

    try {
        const { data } = await post(
            `${GRAPH_BASE_URL}/${version}/${phoneNumberId}/messages`,
            buildMetaOtpPayload({ to: phoneNorm, code: String(code), templateName, lang }),
            {
                headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
                timeout: META_TIMEOUT_MS,
            }
        );
        const messageId = data?.messages?.[0]?.id;
        if (!messageId) {
            logger.error(`[OTP Meta] ответ без id сообщения, phone=${masked}`);
            return { ok: false, error: "meta_no_message_id" };
        }
        logger.log(`[OTP Meta] код отправлен, purpose=${purpose}, phone=${masked}, id=${messageId}`);
        return { ok: true };
    } catch (err) {
        const error = extractMetaError(err);
        logger.error(`[OTP Meta] ошибка, purpose=${purpose}, phone=${masked}:`, error);
        return { ok: false, error };
    }
}
