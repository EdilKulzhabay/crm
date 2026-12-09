import Client from "../Models/Client.js";
import { getTodayAlmaty } from "./dateUtils.js";
import { loadAllClientsRhythm } from "./partnerClientActivity.js";

const CLIENT_FIELDS = "_id userName fullName phone";

/**
 * Строки отчёта: только «переставшие» (isLapsed — с последнего заказа прошло больше
 * обычного интервала и нет заказа в работе). Сначала те, кто пропал недавно.
 * @param {Map<string, object>} rhythms ритм по id клиента (clientRhythm)
 * @param {Array<{_id: unknown, userName?: string, fullName?: string, phone?: string}>} clients активные клиенты
 */
export function buildLapsedClientRows(rhythms, clients) {
    return clients
        .map((client) => ({ client, rhythm: rhythms.get(String(client._id)) }))
        .filter(({ rhythm }) => rhythm?.isLapsed)
        .map(({ client, rhythm }) => ({
            _id: client._id,
            userName: client.userName || "",
            fullName: client.fullName || "",
            phone: client.phone || "",
            intervalDays: rhythm.intervalDays,
            rhythmDays: rhythm.rhythmDays,
            lastOrderDay: rhythm.lastOrderDay,
            daysSinceLast: rhythm.daysSinceLast,
        }))
        .sort((a, b) => a.daysSinceLast - b.daysSinceLast);
}

const defaultDeps = {
    today: getTodayAlmaty,
    loadRhythms: loadAllClientsRhythm,
    loadClients: (ids) => Client.find({ _id: { $in: ids }, status: "active" }).select(CLIENT_FIELDS).lean(),
};

export async function loadLapsedClients(deps = defaultDeps) {
    const rhythms = await deps.loadRhythms(deps.today());
    // Клиентов читаем только для «переставших» — не грузим всю коллекцию
    const lapsedIds = [...rhythms].filter(([, rhythm]) => rhythm.isLapsed).map(([id]) => id);
    if (lapsedIds.length === 0) return [];
    const clients = await deps.loadClients(lapsedIds);
    return buildLapsedClientRows(rhythms, clients);
}
