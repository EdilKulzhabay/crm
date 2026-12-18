import {
    deleteVodoleyTestOrders,
    loadVodoleyOrders,
    loadVodoleySyncState,
    parseVodoleyOrdersQuery,
    syncVodoleyOrders,
} from "../utils/vodoleyOrdersSync.js";
import { isVodoleyConfigured } from "../utils/vodoleyApi.js";
import {
    VodoleyImportError,
    loadVodoleyClients,
    parseClientsWorkbook,
    saveVodoleyClients,
} from "../utils/vodoleyClientsImport.js";
import { VodoleyCrmImportError, importVodoleyClientsToCrm } from "../utils/vodoleyClientsToCrm.js";
import User from "../Models/User.js";
import Client from "../Models/Client.js";
import { loadVodoleyPrepaidClients } from "../utils/vodoleyPrepaidClients.js";

const MAX_IMPORT_ERRORS_SHOWN = 50;
const SYNC_ERROR_STATUS = { BUSY: 409, TOO_SOON: 429, NOT_CONFIGURED: 503 };

const serverError = (res, tag, error, message) => {
    console.error(`[${tag}]`, error?.message || error);
    return res.status(500).json({ success: false, message });
};

/** Суперадмин → «Заказы Vodoley»: кнопка «Получить заказы» (один запрос к выдаче Vodoley) */
export const syncVodoleyOrdersAdmin = async (req, res) => {
    try {
        const result = await syncVodoleyOrders();
        if (!result.ok) {
            const status = SYNC_ERROR_STATUS[result.code] || 502;
            return res.status(status).json({ success: false, ...result });
        }
        return res.json({ success: true, ...result });
    } catch (error) {
        return serverError(res, "syncVodoleyOrdersAdmin", error, "Не удалось получить заказы Vodoley");
    }
};

/** {deliveryDate?, includeTest?, status?, page?} → заказы + состояние получения */
export const getVodoleyOrdersAdmin = async (req, res) => {
    const query = parseVodoleyOrdersQuery(req.body);
    if (!query.ok) return res.status(400).json({ success: false, message: query.message });
    try {
        const [list, state] = await Promise.all([loadVodoleyOrders(query), loadVodoleySyncState()]);
        return res.json({ success: true, ...list, state: { ...state, configured: isVodoleyConfigured() } });
    } catch (error) {
        return serverError(res, "getVodoleyOrdersAdmin", error, "Не удалось загрузить заказы Vodoley");
    }
};

export const deleteVodoleyTestOrdersAdmin = async (req, res) => {
    try {
        const deleted = await deleteVodoleyTestOrders();
        return res.json({ success: true, deleted });
    } catch (error) {
        return serverError(res, "deleteVodoleyTestOrdersAdmin", error, "Не удалось удалить пробные заказы");
    }
};

/** Суперадмин → «Клиенты Vodoley»: загрузка xlsx (multipart, поле file) */
export const importVodoleyClientsAdmin = async (req, res) => {
    if (!req.file?.buffer) return res.status(400).json({ success: false, message: "Выберите файл .xlsx" });
    try {
        const { clients, errors } = parseClientsWorkbook(req.file.buffer);
        const admin = await User.findById(req.userId).select("fullName userName").lean();
        // Сначала наши клиенты: франчайзи/партнёр проверяются до любой записи
        const crm = await importVodoleyClientsToCrm(clients, {
            franchiseeId: req.body?.franchiseeId,
            partnerId: req.body?.partnerId || null,
            changedBy: admin?.fullName || admin?.userName || "Суперадмин",
        });
        const saved = await saveVodoleyClients(clients);
        return res.json({
            success: true,
            total: clients.length,
            ...saved,
            skipped: errors.length,
            errors: errors.slice(0, MAX_IMPORT_ERRORS_SHOWN),
            crm: { ...crm, errors: crm.errors.slice(0, MAX_IMPORT_ERRORS_SHOWN) },
        });
    } catch (error) {
        if (error instanceof VodoleyImportError || error instanceof VodoleyCrmImportError) {
            return res.status(400).json({ success: false, message: error.message });
        }
        return serverError(res, "importVodoleyClientsAdmin", error, "Не удалось загрузить клиентов");
    }
};

/** {search?, page?, export?: boolean} */
export const getVodoleyClientsAdmin = async (req, res) => {
    try {
        const { search, page } = req.body || {};
        const result = await loadVodoleyClients({ search, page, isExport: req.body?.export === true });
        return res.json({ success: true, ...result });
    } catch (error) {
        return serverError(res, "getVodoleyClientsAdmin", error, "Не удалось загрузить клиентов Vodoley");
    }
};

/** Суперадмин → «Vodoley: талоны»: наши клиенты из Vodoley с оставшимися оплаченными бутылями */
export const getVodoleyPrepaidClientsAdmin = async (req, res) => {
    try {
        const result = await loadVodoleyPrepaidClients({ ClientModel: Client, UserModel: User });
        return res.json({ success: true, ...result });
    } catch (error) {
        return serverError(res, "getVodoleyPrepaidClientsAdmin", error, "Не удалось загрузить клиентов с талонами");
    }
};
