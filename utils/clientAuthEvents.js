import ClientAuthEvent, { CLIENT_AUTH_EVENT_TYPES } from "../Models/ClientAuthEvent.js";
import { parseAlmatyDayRange } from "./almatyDateRange.js";

export const AUTH_EVENTS_PAGE_SIZE = 100;
const MAX_PERIOD_DAYS = 366;
const MS_PER_DAY = 86400000;

const defaultDeps = { create: (doc) => ClientAuthEvent.create(doc) };

/**
 * Пишет событие входа/регистрации. Никогда не бросает: клиент уже вошёл,
 * сбой журнала не должен ломать авторизацию — только лог.
 * @param {{ clientId: unknown, type: "register"|"login", method: "password"|"otp", phone?: string|null, mail?: string|null }} event
 */
export async function recordClientAuthEvent({ clientId, type, method, phone = null, mail = null }, deps = defaultDeps) {
    try {
        await deps.create({ client: clientId, type, method, phone: phone || null, mail: mail || null });
    } catch (error) {
        console.error(`[ClientAuthEvent] не записано (${type}, клиент ${clientId}):`, error?.message || error);
    }
}

/**
 * Проверяет фильтры страницы. Период — дни Алматы, не больше MAX_PERIOD_DAYS.
 * @returns {{ ok: true, range: {start: Date, end: Date}, type: string|null, page: number } | { ok: false, message: string }}
 */
export function parseAuthEventsQuery({ startDate, endDate, type, page } = {}) {
    const range = parseAlmatyDayRange(startDate, endDate);
    if (!range) return { ok: false, message: "Укажите корректный период (ГГГГ-ММ-ДД)" };
    if ((range.end - range.start) / MS_PER_DAY > MAX_PERIOD_DAYS) {
        return { ok: false, message: `Период не больше ${MAX_PERIOD_DAYS} дней` };
    }
    const normalizedType = type && type !== "all" ? String(type) : null;
    if (normalizedType && !CLIENT_AUTH_EVENT_TYPES.includes(normalizedType)) {
        return { ok: false, message: "Неизвестный тип события" };
    }
    const pageNumber = Number.parseInt(page, 10);
    return { ok: true, range, type: normalizedType, page: Number.isInteger(pageNumber) && pageNumber > 0 ? pageNumber : 1 };
}

/** Итоги за период: сколько регистраций, входов и разных клиентов вошло */
export function buildAuthSummary(rows) {
    const summary = { registrations: 0, logins: 0, uniqueLoginClients: 0 };
    for (const row of rows) {
        if (row._id === "register") summary.registrations = row.count;
        if (row._id === "login") {
            summary.logins = row.count;
            summary.uniqueLoginClients = row.uniqueClients;
        }
    }
    return summary;
}

/** Событие для CRM: данные клиента — текущие, номер — тот, по которому был вход */
export function toAuthEventRow(event) {
    const client = event.client && typeof event.client === "object" && event.client._id ? event.client : null;
    return {
        _id: event._id,
        type: event.type,
        method: event.method,
        createdAt: event.createdAt,
        phone: event.phone || null,
        mail: event.mail || null,
        clientId: client?._id ?? null,
        userName: client?.userName || "",
        fullName: client?.fullName || "",
    };
}

export async function loadClientAuthEvents({ range, type, page }) {
    const periodMatch = { createdAt: { $gte: range.start, $lte: range.end } };
    const listMatch = type ? { ...periodMatch, type } : periodMatch;

    const [summaryRows, total, events] = await Promise.all([
        ClientAuthEvent.aggregate([
            { $match: periodMatch },
            { $group: { _id: { type: "$type", client: "$client" }, count: { $sum: 1 } } },
            { $group: { _id: "$_id.type", count: { $sum: "$count" }, uniqueClients: { $sum: 1 } } },
        ]),
        ClientAuthEvent.countDocuments(listMatch),
        ClientAuthEvent.find(listMatch)
            .sort({ createdAt: -1 })
            .skip((page - 1) * AUTH_EVENTS_PAGE_SIZE)
            .limit(AUTH_EVENTS_PAGE_SIZE)
            .populate("client", "userName fullName")
            .lean(),
    ]);

    return {
        summary: buildAuthSummary(summaryRows),
        events: events.map(toAuthEventRow),
        page,
        totalPages: Math.max(1, Math.ceil(total / AUTH_EVENTS_PAGE_SIZE)),
        total,
    };
}
