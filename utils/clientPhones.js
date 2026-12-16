import {
    buildPhoneSuffixRegex,
    normalizePhoneForWhatsApp,
    phonesMatch,
} from "../whatsApp/normalizePhone.js";

/**
 * Дополнительные номера клиента (Client.additionalPhones).
 * Вход в приложение возможен с любого номера клиента: код приходит на введённый номер.
 * Основной номер (Client.phone) остаётся как есть — на него завязаны счета, звонки и CRM.
 */

const KZ_PHONE_LENGTH = 11;
const PHONE_LOOKUP_LIMIT = 200;

export class ClientPhonesError extends Error {}

/**
 * Проверяет и нормализует список дополнительных номеров к виду 7XXXXXXXXXX.
 * Убирает дубли и совпадения с основным номером.
 * @param {unknown} rawPhones
 * @param {string | undefined} primaryPhone
 * @returns {string[]}
 * @throws {ClientPhonesError}
 */
export function normalizeAdditionalPhones(rawPhones, primaryPhone) {
    if (!Array.isArray(rawPhones)) {
        throw new ClientPhonesError("Список номеров должен быть массивом");
    }
    const primary = normalizePhoneForWhatsApp(primaryPhone);
    const unique = new Set();
    for (const raw of rawPhones) {
        const phone = normalizePhoneForWhatsApp(raw);
        if (!phone || phone.length !== KZ_PHONE_LENGTH) {
            throw new ClientPhonesError(`Некорректный номер телефона: ${String(raw ?? "")}`);
        }
        if (phone !== primary) unique.add(phone);
    }
    return [...unique];
}

/**
 * Фильтр-кандидат по последним 10 цифрам в основном и дополнительных номерах.
 * Номера в БД хранятся в разном форматировании, поэтому точное совпадение проверяет clientHasPhone.
 * @param {string} phoneNorm
 */
export function buildClientPhoneFilter(phoneNorm) {
    const pattern = { $regex: buildPhoneSuffixRegex(phoneNorm.slice(-10)), $options: "i" };
    return { $or: [{ phone: pattern }, { additionalPhones: pattern }] };
}

/**
 * @param {{ phone?: string, additionalPhones?: string[] }} client
 * @param {string} phoneNorm
 * @returns {boolean}
 */
export function clientHasPhone(client, phoneNorm) {
    return [client.phone, ...(client.additionalPhones || [])].some((p) => phonesMatch(p, phoneNorm));
}

const ACTIVE_CLIENT_STATUS = "active";

function timeOf(value) {
    const time = value ? new Date(value).getTime() : NaN;
    return Number.isFinite(time) ? time : 0;
}

/**
 * Какую запись выбрать, если номер есть у нескольких клиентов (дубли в базе).
 * Раньше брался первый ответ MongoDB — порядок не определён, и вход мог попасть в дубль
 * с ценой по умолчанию и пустым балансом: заказ шёл не по цене клиента и без списания.
 * Порядок: активный клиент → номер основной, а не дополнительный → недавно изменённый
 * (запись, с которой реально работают: заказы, пополнения, правки в CRM).
 * @param {{ status?: string, phone?: string, updatedAt?: unknown }} a
 * @param {{ status?: string, phone?: string, updatedAt?: unknown }} b
 * @param {string} phoneNorm
 */
export function compareClientsForPhone(a, b, phoneNorm) {
    const byActive = Number(b.status === ACTIVE_CLIENT_STATUS) - Number(a.status === ACTIVE_CLIENT_STATUS);
    if (byActive !== 0) return byActive;
    const byPrimary = Number(phonesMatch(b.phone, phoneNorm)) - Number(phonesMatch(a.phone, phoneNorm));
    if (byPrimary !== 0) return byPrimary;
    return timeOf(b.updatedAt) - timeOf(a.updatedAt);
}

/**
 * Ищет клиента, у которого номер — основной или дополнительный.
 * Если таких несколько — см. compareClientsForPhone.
 * @param {import("mongoose").Model} ClientModel
 * @param {unknown} rawPhone
 * @param {{ excludeClientId?: unknown }} [options]
 */
export async function findClientByAnyPhone(ClientModel, rawPhone, { excludeClientId } = {}) {
    const phoneNorm = normalizePhoneForWhatsApp(rawPhone);
    if (!phoneNorm) return null;
    const filter = buildClientPhoneFilter(phoneNorm);
    if (excludeClientId) filter._id = { $ne: excludeClientId };
    const candidates = await ClientModel.find(filter).limit(PHONE_LOOKUP_LIMIT);
    const matches = candidates.filter((c) => clientHasPhone(c, phoneNorm));
    if (matches.length > 1) {
        console.warn(
            `findClientByAnyPhone: номер ***${phoneNorm.slice(-4)} есть у ${matches.length} клиентов:`,
            matches.map((c) => String(c._id)).join(", "),
        );
    }
    return [...matches].sort((a, b) => compareClientsForPhone(a, b, phoneNorm))[0] || null;
}
