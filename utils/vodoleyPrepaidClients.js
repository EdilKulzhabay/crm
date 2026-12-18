import { VODOLEY_SOURCE } from "./vodoleyClientsToCrm.js";

/**
 * Суперадмин → «Vodoley: предоплаченные талоны».
 * Наши клиенты, перенесённые из базы Vodoley (Client.sourceCompany "vodoley"),
 * у которых ещё остались оплаченные бутыли (талоны). Остаток живой: заказы его уменьшают,
 * поэтому берём из Client, а не из исходного файла (VodoleyClient.couponBottlesPaid).
 */

/** Защита от выгрузки «всего подряд»: клиентов Vodoley сотни, запас с большим заделом */
export const PREPAID_EXPORT_LIMIT = 10000;

const CLIENT_FIELDS = [
    "fullName",
    "userName",
    "phone",
    "clientType",
    "status",
    "sourceExternalId",
    "paidBootlesFor19",
    "paidBootlesFor12",
    "balance",
    "price19",
    "price12",
    "opForm",
    "paymentMethod",
    "franchisee",
    "addresses",
].join(" ");

/** Фильтр Mongo: использует индекс { sourceCompany: 1 } */
export function vodoleyPrepaidFilter() {
    return {
        sourceCompany: VODOLEY_SOURCE,
        $or: [{ paidBootlesFor19: { $gt: 0 } }, { paidBootlesFor12: { $gt: 0 } }],
    };
}

const toCount = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
};

/** Адрес одной строкой — как его видит оператор в карточке клиента */
export function formatClientAddress(address) {
    if (!address) return "";
    const parts = [address.street];
    if (address.house) parts.push(`д. ${address.house}`);
    if (address.floor) parts.push(`этаж ${address.floor}`);
    if (address.apartment) parts.push(`кв./офис ${address.apartment}`);
    return parts.filter(Boolean).join(", ");
}

/**
 * Строка отчёта. Только нужные поля — пароли, токены и сессии клиента наружу не уходят.
 * @param {object} client lean-документ Client
 * @param {Map<string, string>} franchiseeNames id франчайзи → имя
 */
export function toPrepaidClientRow(client, franchiseeNames = new Map()) {
    const addresses = Array.isArray(client.addresses) ? client.addresses : [];
    const franchiseeId = client.franchisee ? String(client.franchisee) : "";
    return {
        id: String(client._id),
        vodoleyId: client.sourceExternalId || "",
        fullName: client.fullName || "",
        userName: client.userName || "",
        phone: client.phone || "",
        isCompany: client.clientType === false,
        status: client.status || "",
        paidBootlesFor19: toCount(client.paidBootlesFor19),
        paidBootlesFor12: toCount(client.paidBootlesFor12),
        balance: toCount(client.balance),
        price19: client.price19 ?? null,
        price12: client.price12 ?? null,
        opForm: client.opForm || "",
        paymentMethod: client.paymentMethod || "",
        franchisee: franchiseeNames.get(franchiseeId) || "",
        address: formatClientAddress(addresses[0]),
        addressesCount: addresses.length,
    };
}

/** Итоги для шапки страницы и последней строки Excel */
export function summarizePrepaidRows(rows) {
    return rows.reduce(
        (sum, row) => ({
            clients: sum.clients + 1,
            bottles19: sum.bottles19 + row.paidBootlesFor19,
            bottles12: sum.bottles12 + row.paidBootlesFor12,
        }),
        { clients: 0, bottles19: 0, bottles12: 0 }
    );
}

/**
 * @param {{ ClientModel: import("mongoose").Model, UserModel: import("mongoose").Model }} models
 * @returns {Promise<{ rows: object[], summary: object, truncated: boolean }>}
 */
export async function loadVodoleyPrepaidClients({ ClientModel, UserModel }) {
    const clients = await ClientModel.find(vodoleyPrepaidFilter())
        .select(CLIENT_FIELDS)
        .sort({ paidBootlesFor19: -1, fullName: 1 })
        .limit(PREPAID_EXPORT_LIMIT + 1)
        .lean();
    const truncated = clients.length > PREPAID_EXPORT_LIMIT;
    const page = truncated ? clients.slice(0, PREPAID_EXPORT_LIMIT) : clients;

    // Имена франчайзи одним запросом, без N+1
    const franchiseeIds = [...new Set(page.map((c) => c.franchisee && String(c.franchisee)).filter(Boolean))];
    const franchisees = franchiseeIds.length
        ? await UserModel.find({ _id: { $in: franchiseeIds } }).select("fullName userName").lean()
        : [];
    const franchiseeNames = new Map(
        franchisees.map((u) => [String(u._id), u.fullName || u.userName || ""])
    );

    const rows = page.map((client) => toPrepaidClientRow(client, franchiseeNames));
    return { rows, summary: summarizePrepaidRows(rows), truncated };
}
