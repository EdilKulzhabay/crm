import { normalizeTwoGisUrl } from "./twoGisUrl.js";

/**
 * Правка адреса заказа из CRM (страница заказа): название, улица, дом, квартира, ссылка, координаты.
 * Меняется только заказ, карточка клиента — нет. Если заказ уже у курьера-агрегатора, копия адреса
 * в его CourierAggregator.order / orders[] тоже меняется — приложение курьера показывает именно её.
 */

export const ORDER_ADDRESS_FIELD_MAX_LENGTH = 200;
const TEXT_FIELD_LABELS = { name: "Название", street: "Улица", house: "Дом", apartment: "Квартира/офис" };
const MAX_LATITUDE = 90;
const MAX_LONGITUDE = 180;

/** Неверные данные формы — ответ 400 с текстом ошибки */
export class OrderAddressError extends Error {}

/**
 * Строка адреса как в CRM при создании заказа (client/src/Pages/AddOrder.js).
 * @param {{ street?: string, house?: string, apartment?: string }} parts
 * @param {boolean} isPhysicalPerson физлицо — «кв.», юрлицо — «офис»
 * @returns {string}
 */
export function formatActualAddress(parts, isPhysicalPerson) {
    const apartment = parts.apartment
        ? `${isPhysicalPerson ? "кв." : "офис"} ${parts.apartment}`
        : "";
    return [parts.street, parts.house, apartment]
        .map((part) => (part || "").trim())
        .filter(Boolean)
        .join(" ");
}

function parseText(value, field) {
    if (value === undefined || value === null) return "";
    if (typeof value !== "string") throw new OrderAddressError(`${TEXT_FIELD_LABELS[field]}: неверное значение`);
    const text = value.trim();
    if (text.length > ORDER_ADDRESS_FIELD_MAX_LENGTH) {
        throw new OrderAddressError(`${TEXT_FIELD_LABELS[field]}: не больше ${ORDER_ADDRESS_FIELD_MAX_LENGTH} символов`);
    }
    return text;
}

function parseCoordinate(value, max) {
    if (value === undefined || value === null || value === "") return null;
    const number = typeof value === "string" ? Number(value.trim().replace(",", ".")) : value;
    if (typeof number !== "number" || !Number.isFinite(number) || Math.abs(number) > max) {
        throw new OrderAddressError("Неверные координаты");
    }
    return number;
}

function parsePoint(point) {
    const lat = parseCoordinate(point?.lat, MAX_LATITUDE);
    const lon = parseCoordinate(point?.lon, MAX_LONGITUDE);
    if ((lat === null) !== (lon === null)) throw new OrderAddressError("Укажите обе координаты или оставьте обе пустыми");
    return { lat, lon };
}

/** Ссылку, которая уже стояла в заказе, не проверяем: у старых заказов она может быть не 2ГИС */
function parseLink(value, currentLink) {
    if (value && value === currentLink) return currentLink;
    const link = normalizeTwoGisUrl(value);
    if (link === null) throw new OrderAddressError("Ссылка должна вести на 2ГИС, например https://2gis.kz/almaty/…");
    return link;
}

/**
 * Order.address из формы на странице заказа. Телефон адреса формой не меняется.
 * @param {Record<string, unknown>} input name, street, house, apartment, link, point
 * @param {{ currentAddress?: { link?: string, phone?: string }, isPhysicalPerson: boolean }} context
 * @returns {{ name: string, street: string, house: string, apartment: string, actual: string, link: string, phone: string, point: { lat: number | null, lon: number | null } }}
 */
export function parseOrderAddress(input, { currentAddress, isPhysicalPerson }) {
    const parts = {
        street: parseText(input?.street, "street"),
        house: parseText(input?.house, "house"),
        apartment: parseText(input?.apartment, "apartment"),
    };
    if (!parts.street) throw new OrderAddressError("Укажите улицу");
    return {
        name: parseText(input?.name, "name"),
        ...parts,
        actual: formatActualAddress(parts, isPhysicalPerson),
        link: parseLink(input?.link, currentAddress?.link),
        phone: currentAddress?.phone || "",
        point: parsePoint(input?.point),
    };
}

/**
 * $set для копии заказа у курьера-агрегатора.
 * @param {string} prefix "order" (текущий заказ) или "orders.$[stop]" (очередь)
 * @param {ReturnType<typeof parseOrderAddress>} address
 * @returns {Record<string, unknown>}
 */
export function courierOrderAddressSet(prefix, address) {
    return {
        [`${prefix}.clientAddress`]: address.actual,
        [`${prefix}.clientAddressLink`]: address.link,
        [`${prefix}.clientPoints`]: address.point,
    };
}
