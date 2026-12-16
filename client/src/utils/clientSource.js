/** Client.sourceCompany наших клиентов (то же значение — OWN_CLIENT_SOURCE в Models/Client.js) */
export const OWN_CLIENT_SOURCE = "tibetskaya";

/** Подписи известных компаний; неизвестный код показывается как есть */
const CLIENT_SOURCE_LABELS = {
    tibetskaya: "Тибетская",
    vodoley: "Vodoley",
};

export const clientSourceLabel = (code) => CLIENT_SOURCE_LABELS[code || OWN_CLIENT_SOURCE] || code;

export const isOwnClient = (client) => !client?.sourceCompany || client.sourceCompany === OWN_CLIENT_SOURCE;
