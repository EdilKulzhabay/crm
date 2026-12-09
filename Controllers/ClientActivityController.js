import { loadLapsedClients } from "../utils/lapsedClientsReport.js";
import { loadClientAuthEvents, parseAuthEventsQuery } from "../utils/clientAuthEvents.js";

/** Главная суперадмина → «Клиенты, переставшие заказывать воду» (Excel формируется в CRM) */
export const getLapsedClientsAdmin = async (req, res) => {
    try {
        const clients = await loadLapsedClients();
        return res.json({ success: true, clients });
    } catch (error) {
        console.error("[getLapsedClientsAdmin]", error?.message || error);
        return res.status(500).json({ success: false, message: "Не удалось сформировать список клиентов" });
    }
};

/** Страница «Регистрации и авторизации клиентов»: {startDate, endDate, type?: all|register|login, page?} */
export const getClientAuthEventsAdmin = async (req, res) => {
    const query = parseAuthEventsQuery(req.body);
    if (!query.ok) {
        return res.status(400).json({ success: false, message: query.message });
    }
    try {
        const result = await loadClientAuthEvents(query);
        return res.json({ success: true, ...result });
    } catch (error) {
        console.error("[getClientAuthEventsAdmin]", error?.message || error);
        return res.status(500).json({ success: false, message: "Не удалось загрузить статистику" });
    }
};
