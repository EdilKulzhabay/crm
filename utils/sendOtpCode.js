import { sendTelegramOtp } from "../telegram/sendOtpCode.js";
import { sendMetaWhatsAppOtp } from "../whatsApp/sendMetaOtp.js";

/**
 * Единая точка отправки кодов входа/регистрации.
 *
 * Env OTP_PROVIDER:
 * - "meta" — код уходит пользователю в WhatsApp через Cloud API (whatsApp/sendMetaOtp.js).
 *   Если Meta не приняла сообщение (нет оплаты, шаблон не одобрен, сбой сети), код дублируется
 *   в Telegram-группу операторов, чтобы пользователь не остался без кода.
 * - любое другое / не задано — как раньше: только Telegram-группа операторов.
 *
 * Ответ совместим с sendTelegramOtp: { ok: true } | { ok: false, error }.
 */
export const OTP_PROVIDER_META = "meta";

/**
 * @param {string} rawPhone
 * @param {string} code
 * @param {string} purpose ключ OTP_PURPOSE_LABELS
 * @param {{ env?: Record<string, string | undefined>, sendMeta?: Function, sendTelegram?: Function, logger?: Pick<Console, "error"> }} [deps]
 * @returns {Promise<{ ok: true } | { ok: false, error: string }>}
 */
export async function sendOtpCode(
    rawPhone,
    code,
    purpose,
    { env = process.env, sendMeta = sendMetaWhatsAppOtp, sendTelegram = sendTelegramOtp, logger = console } = {}
) {
    if (env.OTP_PROVIDER !== OTP_PROVIDER_META) {
        return sendTelegram(rawPhone, code, purpose);
    }

    const metaResult = await sendMeta(rawPhone, code, purpose);
    if (metaResult.ok || metaResult.error === "INVALID_PHONE") return metaResult;

    logger.error(`[OTP] Meta не доставила код (${metaResult.error}), резерв — Telegram-группа, purpose=${purpose}`);
    return sendTelegram(rawPhone, code, purpose);
}
