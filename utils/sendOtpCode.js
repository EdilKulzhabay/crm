import { sendTelegramOtp } from "../telegram/sendOtpCode.js";
import { sendMetaWhatsAppOtp } from "../whatsApp/sendMetaOtp.js";

/**
 * Единая точка отправки кодов входа/регистрации.
 *
 * По умолчанию код уходит пользователю напрямую в WhatsApp через Cloud API (whatsApp/sendMetaOtp.js).
 * Если Meta не приняла сообщение, в Telegram код не дублируется: клиент получает ошибку и может
 * запросить код ещё раз, причина — в логе `[OTP Meta]`.
 *
 * Env OTP_PROVIDER=telegram — аварийный возврат к старой схеме: код в Telegram-группу операторов.
 *
 * Ответ совместим с sendTelegramOtp: { ok: true } | { ok: false, error }.
 */
export const OTP_PROVIDER_TELEGRAM = "telegram";

/**
 * @param {string} rawPhone
 * @param {string} code
 * @param {string} purpose ключ OTP_PURPOSE_LABELS
 * @param {{ env?: Record<string, string | undefined>, sendMeta?: Function, sendTelegram?: Function }} [deps]
 * @returns {Promise<{ ok: true } | { ok: false, error: string }>}
 */
export function sendOtpCode(
    rawPhone,
    code,
    purpose,
    { env = process.env, sendMeta = sendMetaWhatsAppOtp, sendTelegram = sendTelegramOtp } = {}
) {
    const send = env.OTP_PROVIDER === OTP_PROVIDER_TELEGRAM ? sendTelegram : sendMeta;
    return send(rawPhone, code, purpose);
}
