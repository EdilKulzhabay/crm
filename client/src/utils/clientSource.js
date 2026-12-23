/** Client.sourceCompany наших клиентов (то же значение — OWN_CLIENT_SOURCE в Models/Client.js) */
export const OWN_CLIENT_SOURCE = "tibetskaya";

/** Значение фильтра «все компании» (то же — ALL_CLIENT_SOURCES на сервере) */
export const ALL_SOURCES = "all";

/** Подписи известных компаний; неизвестный код показывается как есть */
const CLIENT_SOURCE_LABELS = {
    tibetskaya: "Тибетская",
    vodoley: "Vodoley",
};

export const clientSourceLabel = (code) => CLIENT_SOURCE_LABELS[code || OWN_CLIENT_SOURCE] || code;

export const isOwnClient = (client) => !client?.sourceCompany || client.sourceCompany === OWN_CLIENT_SOURCE;

/** Метка «[Vodoley]» для чужих клиентов/заказов (наши — без метки) */
export const foreignSourceTag = (code) =>
    code && code !== OWN_CLIENT_SOURCE ? `[${clientSourceLabel(code)}]` : "";
