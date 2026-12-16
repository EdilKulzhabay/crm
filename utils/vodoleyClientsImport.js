import XLSX from "xlsx";
import VodoleyClient from "../Models/VodoleyClient.js";
import { normalizePhoneForWhatsApp } from "../whatsApp/normalizePhone.js";

/**
 * Загрузка «Базы клиентов Алматы (формат Каната, с ID)» от Vodoley в CRM (VodoleyClient).
 *
 * Примечание в файле — склейка через «; » из частей двух видов:
 *  - по адресу: «[адрес N: ]ориентир: …, получатель: Имя +7…, домофон 15, калитка/ворота 789, нужен пропуск (часы)»
 *    без «адрес N:» относится к единственному адресу клиента;
 *  - по клиенту: «Оплачено талонами: N бут.», «телефон/адрес/тару уточнить», «у Vodoley вода была бесплатной».
 * Всё, что не распознано, сохраняется как есть в otherNotes — ничего не теряется.
 */
export const VODOLEY_CLIENT_COLUMNS = Object.freeze({
    contactName: "Контактное лицо",
    name: "Наименование",
    kind: "Тип клиента",
    phone: "Телефон",
    extraPhones: "Доп. телефоны",
    email: "Email",
    price19: "Цена 19 л, ₸",
    addresses: "Адреса доставки",
    coordinates: "Координаты адресов",
    paymentForm: "Форма оплаты",
    bin: "БИН/ИИН",
    legalDetails: "Юр. наименование и реквизиты",
    prepaidBalance: "Остаток предоплаты, ₸",
    lastOrderDate: "Дата последнего заказа",
    bottlesAtClient: "Тара у клиента 19 л, шт.",
    note: "Примечание",
    vodoleyId: "ID клиента Vodoley",
});
const REQUIRED_COLUMNS = ["name", "phone", "addresses", "vodoleyId"];
const SHEET_NAME = "Клиенты";
const MAX_ROWS = 20000;
const LIST_PAGE_SIZE = 100;
const EXPORT_LIMIT = 5000;
export const CLARIFY_LABELS = Object.freeze({ phone: "телефон", address: "адрес", bottles: "тару" });

const LIST_SEPARATOR = /\s*;\s*/;
const ADDRESS_PREFIX = /^адрес\s+(\d+)\s*:\s*/i;
const COUPONS_NOTE = /^оплачено талонами:\s*(\d+)\s*бут\.?$/i;
const CLARIFY_NOTE = /^(телефон|адрес|тару)\s+уточнить$/i;
const FREE_WATER_NOTE = /^у vodoley вода была бесплатной$/i;
// Метки частей адреса: в начале текста или после «, ». «нужен пропуск» — строчными,
// чтобы «ориентир: Нужен пропуск ТРЦ…» осталось текстом ориентира.
const ADDRESS_MARKER = /(?:^|,\s*)(ориентир:|получатель:|домофон(?=\s|$)|калитка\/ворота(?=\s|$)|нужен пропуск)/g;
const PHONE_IN_TEXT = /\+?\d[\d\s()-]{8,}\d/;
const NO_NAME = "Имя не указано";

const cleanText = (value) => String(value ?? "").replace(/​/g, "").trim();
const trimTail = (value) => value.replace(/[\s,;]+$/, "").trim();
const splitList = (value) => cleanText(value).split(LIST_SEPARATOR).map(cleanText).filter(Boolean);

export function normalizePhone(raw) {
    const text = cleanText(raw);
    if (!text) return "";
    const digits = normalizePhoneForWhatsApp(text);
    return digits ? `+${digits}` : text;
}

const toNumberOrNull = (value) => {
    if (value === "" || value == null) return null;
    const number = typeof value === "number" ? value : Number(String(value).replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(number) ? number : null;
};

/** "04.12.2026" или дата Excel (число) → "2026-12-04" */
export function toIsoDay(value) {
    if (typeof value === "number") {
        const parsed = XLSX.SSF.parse_date_code(value);
        if (!parsed) return "";
        return `${parsed.y}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
    }
    const match = cleanText(value).match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    return match ? `${match[3]}-${match[2]}-${match[1]}` : "";
}

function parseCoordinates(value) {
    const match = cleanText(value).match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    return match ? { lat: Number(match[1]), lon: Number(match[2]) } : { lat: null, lon: null };
}

/** «Евгения +7 701…» → {name, phone}; «Имя не указано» → пустое имя */
export function parseRecipient(text) {
    const phoneMatch = text.match(PHONE_IN_TEXT);
    const phone = phoneMatch ? normalizePhone(phoneMatch[0]) : "";
    const name = trimTail(phoneMatch ? text.replace(phoneMatch[0], " ") : text).replace(/\s+/g, " ");
    return { name: name === NO_NAME ? "" : name, phone };
}

/**
 * Часть примечания об адресе → поля адреса. null — если она не начинается с известной метки.
 * @returns {null | Partial<{landmark: string, recipientName: string, recipientPhone: string, intercom: string, gateCode: string, needsPass: boolean, passHours: string}>}
 */
export function parseAddressNote(body) {
    const markers = [...body.matchAll(ADDRESS_MARKER)];
    if (markers.length === 0 || markers[0].index !== 0) return null;

    const fields = {};
    markers.forEach((match, i) => {
        const valueStart = match.index + match[0].length;
        const valueEnd = i + 1 < markers.length ? markers[i + 1].index : body.length;
        const value = trimTail(body.slice(valueStart, valueEnd));
        const marker = match[1];
        if (marker === "ориентир:") {
            fields.landmark = fields.landmark ? `${fields.landmark}; ${value}` : value;
        } else if (marker === "получатель:") {
            const recipient = parseRecipient(value);
            fields.recipientName = recipient.name;
            fields.recipientPhone = recipient.phone;
        } else if (marker === "домофон") {
            fields.intercom = value;
        } else if (marker === "калитка/ворота") {
            fields.gateCode = value;
        } else {
            fields.needsPass = true;
            fields.passHours = (value.match(/^\((.*)\)$/)?.[1] ?? value).trim();
        }
    });
    return fields;
}

/** Разбирает «Примечание» целиком. addressCount — сколько адресов у клиента. */
export function parseClientNote(note, addressCount) {
    const result = {
        addressFields: Array.from({ length: addressCount }, () => ({})),
        couponBottlesPaid: null,
        freeWaterAtVodoley: false,
        toClarify: [],
        otherNotes: [],
    };
    for (const segment of splitList(note)) {
        const prefix = segment.match(ADDRESS_PREFIX);
        const body = prefix ? segment.slice(prefix[0].length) : segment;

        if (!prefix) {
            const coupons = body.match(COUPONS_NOTE);
            if (coupons) {
                result.couponBottlesPaid = Number(coupons[1]);
                continue;
            }
            const clarify = body.match(CLARIFY_NOTE);
            if (clarify) {
                const key = { телефон: "phone", адрес: "address", тару: "bottles" }[clarify[1].toLowerCase()];
                if (!result.toClarify.includes(key)) result.toClarify.push(key);
                continue;
            }
            if (FREE_WATER_NOTE.test(body)) {
                result.freeWaterAtVodoley = true;
                continue;
            }
        }

        const index = prefix ? Number(prefix[1]) - 1 : addressCount === 1 ? 0 : -1;
        const fields = index >= 0 && index < addressCount ? parseAddressNote(body) : null;
        if (!fields) {
            result.otherNotes.push(segment);
            continue;
        }
        const target = result.addressFields[index];
        if (fields.landmark && target.landmark) fields.landmark = `${target.landmark}; ${fields.landmark}`;
        Object.assign(target, fields);
    }
    return result;
}

/** Строка листа «Клиенты» (объект по заголовкам) → документ VodoleyClient */
export function parseClientRow(row) {
    const cell = (key) => row[VODOLEY_CLIENT_COLUMNS[key]];
    const addressTexts = splitList(cell("addresses"));
    const coordinates = splitList(cell("coordinates"));
    const note = cleanText(cell("note"));
    const parsedNote = parseClientNote(note, addressTexts.length);

    return {
        vodoleyId: cleanText(cell("vodoleyId")),
        contactName: cleanText(cell("contactName")),
        name: cleanText(cell("name")),
        kind: /юр/i.test(cleanText(cell("kind"))) ? "company" : "person",
        phone: normalizePhone(cell("phone")),
        extraPhones: splitList(cell("extraPhones")).map(normalizePhone),
        email: cleanText(cell("email")),
        price19: toNumberOrNull(cell("price19")),
        paymentForm: cleanText(cell("paymentForm")),
        bin: cleanText(cell("bin")),
        legalDetails: cleanText(cell("legalDetails")),
        prepaidBalance: toNumberOrNull(cell("prepaidBalance")),
        lastOrderDate: toIsoDay(cell("lastOrderDate")),
        bottlesAtClient: toNumberOrNull(cell("bottlesAtClient")),
        couponBottlesPaid: parsedNote.couponBottlesPaid,
        freeWaterAtVodoley: parsedNote.freeWaterAtVodoley,
        toClarify: parsedNote.toClarify,
        otherNotes: parsedNote.otherNotes,
        rawNote: note,
        addresses: addressTexts.map((text, i) => ({
            text,
            ...parseCoordinates(coordinates[i]),
            landmark: "",
            recipientName: "",
            recipientPhone: "",
            intercom: "",
            gateCode: "",
            needsPass: false,
            passHours: "",
            ...parsedNote.addressFields[i],
        })),
    };
}

export class VodoleyImportError extends Error {}

/**
 * @param {Buffer} buffer xlsx
 * @returns {{ clients: object[], errors: {row: number, message: string}[] }}
 */
export function parseClientsWorkbook(buffer) {
    let workbook;
    try {
        workbook = XLSX.read(buffer, { type: "buffer" });
    } catch {
        throw new VodoleyImportError("Не удалось прочитать файл: нужен .xlsx");
    }
    const sheet = workbook.Sheets[SHEET_NAME] || workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) throw new VodoleyImportError("В файле нет листов");

    const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
    if (rows.length === 0) throw new VodoleyImportError("Лист «Клиенты» пустой");
    if (rows.length > MAX_ROWS) throw new VodoleyImportError(`Слишком много строк (больше ${MAX_ROWS})`);
    const missing = REQUIRED_COLUMNS.map((key) => VODOLEY_CLIENT_COLUMNS[key]).filter((title) => !(title in rows[0]));
    if (missing.length > 0) throw new VodoleyImportError(`Нет колонок: ${missing.join(", ")}`);

    const clients = [];
    const errors = [];
    const seen = new Set();
    rows.forEach((row, i) => {
        const rowNumber = i + 2; // строка 1 — заголовки
        const client = parseClientRow(row);
        if (!client.vodoleyId) return errors.push({ row: rowNumber, message: "нет ID клиента Vodoley" });
        if (seen.has(client.vodoleyId)) return errors.push({ row: rowNumber, message: `повтор ID ${client.vodoleyId}` });
        seen.add(client.vodoleyId);
        clients.push(client);
    });
    return { clients, errors };
}

/** Загружает (обновляет по vodoleyId) разобранных клиентов */
export async function saveVodoleyClients(clients) {
    if (clients.length === 0) return { created: 0, updated: 0 };
    const result = await VodoleyClient.bulkWrite(
        clients.map((client) => ({
            updateOne: { filter: { vodoleyId: client.vodoleyId }, update: { $set: client }, upsert: true },
        })),
        { ordered: false }
    );
    return { created: result.upsertedCount || 0, updated: result.modifiedCount || 0 };
}

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** {search?, page?, export?} → список для страницы или все (до 5000) для Excel */
export async function loadVodoleyClients({ search = "", page = 1, isExport = false } = {}) {
    const query = cleanText(search).slice(0, 100);
    const filter = {};
    if (query) {
        const re = new RegExp(escapeRegex(query), "i");
        filter.$or = [{ name: re }, { contactName: re }, { phone: re }, { vodoleyId: re }, { "addresses.text": re }];
    }
    const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
    const limit = isExport ? EXPORT_LIMIT : LIST_PAGE_SIZE;
    const [clients, total] = await Promise.all([
        VodoleyClient.find(filter)
            .sort({ name: 1 })
            .skip(isExport ? 0 : (pageNumber - 1) * LIST_PAGE_SIZE)
            .limit(limit)
            .lean(),
        VodoleyClient.countDocuments(filter),
    ]);
    return { clients, total, page: pageNumber, totalPages: Math.max(1, Math.ceil(total / LIST_PAGE_SIZE)) };
}
