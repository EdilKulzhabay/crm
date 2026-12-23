import Client, { CLIENT_SOURCE_PATTERN, OWN_CLIENT_SOURCE } from "../Models/Client.js";

/** Значение фильтра «все компании» (и пустое значение — тоже все) */
export const ALL_CLIENT_SOURCES = "all";

/** Поля источника задаются только импортом базы компании, не правкой карточки */
export const CLIENT_SOURCE_FIELDS = ["sourceCompany", "sourceExternalId"];

export class ClientSourceError extends Error {}

/**
 * Условие на Client.sourceCompany по фильтру из запроса; null — без фильтра.
 * Наши клиенты: ещё и документы без поля (до migrations/set_client_source_company.js).
 * @param {unknown} value
 * @returns {null | string | { $in: Array<string | null> }}
 */
export function clientSourceCondition(value) {
    if (value === undefined || value === null || value === "" || value === ALL_CLIENT_SOURCES) return null;
    const code = typeof value === "string" ? value.trim().toLowerCase() : "";
    if (!CLIENT_SOURCE_PATTERN.test(code)) throw new ClientSourceError("Неверный источник клиента");
    return code === OWN_CLIENT_SOURCE ? { $in: [OWN_CLIENT_SOURCE, null] } : code;
}

/**
 * Коды компаний для фильтра: наши первыми, остальные по алфавиту, без пустых.
 * @param {Array<string | null | undefined>} codes результат distinct("sourceCompany")
 * @returns {string[]}
 */
export function listClientSources(codes) {
    const others = [...new Set(codes.filter((code) => code && code !== OWN_CLIENT_SOURCE))].sort();
    return [OWN_CLIENT_SOURCE, ...others];
}

/**
 * Order.sourceCompany для нового заказа: источник его клиента.
 * @param {{ sourceCompany?: string | null } | null | undefined} client
 * @returns {string}
 */
export function orderSourceOf(client) {
    return client?.sourceCompany || OWN_CLIENT_SOURCE;
}

/**
 * То же по id клиента — когда клиент пришёл из тела запроса и его полям верить нельзя.
 * @param {unknown} clientId
 * @returns {Promise<string>}
 */
export async function loadOrderSource(clientId) {
    const client = await Client.findById(clientId).select("sourceCompany").lean();
    return orderSourceOf(client);
}
