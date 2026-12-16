import mongoose from "mongoose";
import Client from "../Models/Client.js";
import ClientOperationLog from "../Models/ClientOperationLog.js";
import Partner from "../Models/Partner.js";
import User from "../Models/User.js";
import { normalizePhoneForWhatsApp } from "../whatsApp/normalizePhone.js";
import { activeFranchiseeFilter } from "./franchiseeFilter.js";

/**
 * Перенос клиентов из базы Vodoley (разобранной utils/vodoleyClientsImport.js) в наши Client.
 *
 * Правила (согласованы с заказчиком):
 * - примечание на баланс не влияет; предоплата — только столбец «Остаток предоплаты, ₸»:
 *   делится на цену 19 л → оплаченные бутыли (paidBootlesFor19) для физ. и юр. лиц,
 *   остаток от деления (и вся сумма, если цены нет) — тенге на balance;
 * - франчайзи обязателен, реферальный партнёр — по выбору; бонусов за привязку нет
 *   (partnerSignupBonusPaid: true, чтобы их не начислила и последующая привязка в CRM);
 * - совпадение телефона с нашим клиентом не мешает: создаётся отдельный клиент;
 * - клиент Vodoley, уже перенесённый раньше (sourceCompany + sourceExternalId), пропускается:
 *   повторная загрузка файла не зачисляет предоплату второй раз.
 */

export const VODOLEY_SOURCE = "vodoley";
export const VODOLEY_CITY = "Алматы";
const KZ_PHONE_LENGTH = 11;
const BIN_PATTERN = /^\d{12}$/;

export class VodoleyCrmImportError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}

/**
 * @param {unknown} prepaidBalance остаток предоплаты, ₸
 * @param {unknown} price19 цена 19 л, ₸
 * @returns {{ paidBootlesFor19: number, balance: number }}
 */
export function planVodoleyPrepaid(prepaidBalance, price19) {
    const amount = Math.max(0, Math.round(Number(prepaidBalance) || 0));
    const price = Number(price19);
    if (!amount) return { paidBootlesFor19: 0, balance: 0 };
    if (!(price > 0)) return { paidBootlesFor19: 0, balance: amount };
    const bottles = Math.floor(amount / price);
    return { paidBootlesFor19: bottles, balance: amount - bottles * price };
}

/**
 * Форма оплаты Vodoley → наши opForm/paymentMethod. Есть оплаченные бутыли — всегда талоны:
 * приложение списывает paidBootlesFor19 только при paymentMethod "coupon".
 * @param {string} paymentForm
 * @param {boolean} hasPaidBottles
 */
export function mapVodoleyPaymentForm(paymentForm, hasPaidBottles) {
    const form = String(paymentForm || "").trim().toLowerCase();
    if (hasPaidBottles || form === "талоны") return { opForm: "coupon", paymentMethod: "coupon" };
    if (form.startsWith("наличные")) return { opForm: "fakt", paymentMethod: "fakt" };
    if (form === "постоплата") return { opForm: "postpay" };
    return {};
}

/** @param {unknown} phone @returns {string} 7XXXXXXXXXX или "" */
function toKzPhone(phone) {
    const normalized = normalizePhoneForWhatsApp(phone);
    return normalized && normalized.length === KZ_PHONE_LENGTH ? normalized : "";
}

function addressExtras(address) {
    const recipient = [address.recipientName, address.recipientPhone].filter(Boolean).join(" ");
    return [
        address.landmark && `ориентир: ${address.landmark}`,
        recipient && `получатель: ${recipient}`,
        address.intercom && `домофон ${address.intercom}`,
        address.gateCode && `калитка/ворота ${address.gateCode}`,
        address.needsPass && `нужен пропуск${address.passHours ? ` (${address.passHours})` : ""}`,
    ].filter(Boolean);
}

const CLARIFY_LABELS = { phone: "телефон", address: "адрес", bottles: "тару" };
const formatDay = (day) => (day ? day.split("-").reverse().join(".") : "");

/** Заметка менеджера: всё из Vodoley, для чего в Client нет отдельных полей */
export function buildVodoleyNotes(client) {
    const lines = [`Из базы Vodoley, ID ${client.vodoleyId}.`];
    (client.addresses || []).forEach((address, index) => {
        const extras = addressExtras(address);
        if (extras.length) lines.push(`Адрес ${index + 1}: ${extras.join("; ")}`);
    });
    if (client.toClarify?.length) {
        lines.push(`Уточнить: ${client.toClarify.map((key) => CLARIFY_LABELS[key] || key).join(", ")}`);
    }
    if (client.lastOrderDate) lines.push(`Последний заказ у Vodoley: ${formatDay(client.lastOrderDate)}`);
    if (client.freeWaterAtVodoley) lines.push("У Vodoley вода была бесплатной");
    if (client.otherNotes?.length) lines.push(`Прочее: ${client.otherNotes.join("; ")}`);
    return lines.join("\n");
}

function toCrmAddress(address, index) {
    const hasPoint = address.lat != null && address.lon != null;
    return {
        name: `Адрес ${index + 1}`,
        city: VODOLEY_CITY,
        street: address.text,
        house: "",
        floor: "",
        apartment: "",
        phone: toKzPhone(address.recipientPhone),
        ...(hasPoint && { point: { lat: address.lat, lon: address.lon } }),
    };
}

/**
 * Документ Client из строки базы Vodoley (без сохранения).
 * @param {object} client результат parseClientsWorkbook().clients[i]
 * @param {{ franchiseeId: string, partnerId?: string | null }} binding
 */
export function toCrmClient(client, { franchiseeId, partnerId = null }) {
    const prepaid = planVodoleyPrepaid(client.prepaidBalance, client.price19);
    const phone = toKzPhone(client.phone);
    const extraPhones = [...new Set((client.extraPhones || []).map(toKzPhone))].filter((p) => p && p !== phone);
    const bin = String(client.bin || "").replace(/\s/g, "");
    return {
        fullName: client.contactName || "",
        userName: client.name || "",
        phone,
        additionalPhones: extraPhones,
        mail: client.email ? String(client.email).toLowerCase() : "",
        clientType: client.kind !== "company",
        price19: client.price19 ?? undefined,
        addresses: (client.addresses || []).map(toCrmAddress),
        franchisee: franchiseeId,
        referredByPartner: partnerId || null,
        partnerSignupBonusPaid: true,
        balance: prepaid.balance,
        paidBootlesFor19: prepaid.paidBootlesFor19,
        ...mapVodoleyPaymentForm(client.paymentForm, prepaid.paidBootlesFor19 > 0),
        clientBottleCount: Number(client.bottlesAtClient) || 0,
        bin: BIN_PATTERN.test(bin) ? bin : "",
        invoiceLegalData: client.legalDetails || "",
        notes: buildVodoleyNotes(client),
        status: "active",
        verify: { status: "verified", message: "" },
        sourceCompany: VODOLEY_SOURCE,
        sourceExternalId: client.vodoleyId,
    };
}

function operationLogs(clientDoc, row, changedBy) {
    const reason =
        `Перенос из базы Vodoley (${row.vodoleyId}): остаток предоплаты ${row.prepaidBalance ?? 0} ₸` +
        (row.price19 ? `, цена 19 л ${row.price19} ₸` : ", цена не указана");
    return ["paidBootlesFor19", "balance"]
        .filter((field) => clientDoc[field] > 0)
        .map((field) => ({ client: clientDoc._id, field, oldValue: 0, newValue: clientDoc[field], changedBy, reason }));
}

const isDuplicateKey = (error) => error?.code === 11000;

export const defaultVodoleyCrmRepository = {
    async findFranchisee(id) {
        return User.findOne({ _id: id, ...activeFranchiseeFilter() }).select("fullName userName").lean();
    },
    async findPartner(id) {
        return Partner.findOne({ _id: id, status: "active" }).select("userName").lean();
    },
    async findImportedIds(ids) {
        const found = await Client.find({ sourceCompany: VODOLEY_SOURCE, sourceExternalId: { $in: ids } })
            .select("sourceExternalId")
            .lean();
        return new Set(found.map((c) => c.sourceExternalId));
    },
    async createClient(doc) {
        return Client.create(doc);
    },
    async insertLogs(logs) {
        if (logs.length) await ClientOperationLog.insertMany(logs);
    },
};

/**
 * @param {object[]} clients разобранные строки базы Vodoley
 * @param {{ franchiseeId: unknown, partnerId?: unknown, changedBy: string }} options
 * @returns {Promise<{ created: number, alreadyImported: number, paidBottles: number, balance: number, errors: Array<{ vodoleyId: string, message: string }> }>}
 */
export async function importVodoleyClientsToCrm(clients, { franchiseeId, partnerId, changedBy }, repo = defaultVodoleyCrmRepository) {
    const isId = (value) => typeof value === "string" && mongoose.isValidObjectId(value);
    if (!isId(franchiseeId)) throw new VodoleyCrmImportError("Выберите франчайзи");
    if (partnerId && !isId(partnerId)) throw new VodoleyCrmImportError("Некорректный партнёр");
    if (!(await repo.findFranchisee(franchiseeId))) throw new VodoleyCrmImportError("Франчайзи не найден или заблокирован");
    if (partnerId && !(await repo.findPartner(partnerId))) throw new VodoleyCrmImportError("Партнёр не найден или не активен");

    const imported = await repo.findImportedIds(clients.map((c) => c.vodoleyId));
    const result = { created: 0, alreadyImported: 0, paidBottles: 0, balance: 0, errors: [] };

    // По одному: дубль (параллельная загрузка) отсекает уникальный индекс, остальные строки продолжаются
    for (const row of clients) {
        if (imported.has(row.vodoleyId)) {
            result.alreadyImported += 1;
            continue;
        }
        try {
            const created = await repo.createClient(toCrmClient(row, { franchiseeId, partnerId: partnerId || null }));
            result.created += 1;
            result.paidBottles += created.paidBootlesFor19 || 0;
            result.balance += created.balance || 0;
            await repo.insertLogs(operationLogs(created, row, changedBy)).catch((error) => {
                console.error("[Vodoley → CRM] журнал операций:", row.vodoleyId, error?.message || error);
            });
        } catch (error) {
            if (isDuplicateKey(error)) {
                result.alreadyImported += 1;
            } else {
                result.errors.push({ vodoleyId: row.vodoleyId, message: error?.message || "Не удалось создать клиента" });
            }
        }
    }
    return result;
}
