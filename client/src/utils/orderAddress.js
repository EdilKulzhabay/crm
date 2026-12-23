/** Поисковая ссылка 2ГИС по тексту адреса (как в карточке клиента) */
export const generate2GisLink = (addressText) =>
    `https://2gis.kz/almaty/search/${encodeURIComponent(addressText)}`;

/** «Абая 10 кв. 5» и «Абая 10, квартира 5» — один адрес: CRM и приложение пишут по-разному */
const normalizeAddressText = (text) =>
    (text || "").toLowerCase().replace(/квартира/g, "кв").replace(/[\s.,]+/g, " ").trim();

const isSameAddress = (clientAddress, actual) => {
    const base = [clientAddress?.street, clientAddress?.house].filter(Boolean).join(" ");
    const apartment = clientAddress?.apartment;
    const variants = apartment ? [`${base} кв ${apartment}`, `${base} офис ${apartment}`] : [base];
    return variants.some((variant) => normalizeAddressText(variant) === normalizeAddressText(actual));
};

/**
 * Улица, дом и квартира заказа для формы. Старые заказы хранят адрес одной строкой:
 * части берём из такого же адреса клиента, а если его нет — вся строка идёт в «улицу».
 */
const splitOrderAddress = (address, clientAddresses) => {
    if (address?.street) return address;
    return (clientAddresses || []).find((item) => item?.street && isSameAddress(item, address?.actual))
        || { street: address?.actual };
};

/** Начальные значения формы «Изменить адрес» */
export const orderAddressToForm = (order) => {
    const { street, house, apartment } = splitOrderAddress(order?.address, order?.client?.addresses);
    return {
        name: order?.address?.name || "",
        street: street || "",
        house: house || "",
        apartment: apartment || "",
        link: order?.address?.link || "",
        lat: order?.address?.point?.lat ?? "",
        lon: order?.address?.point?.lon ?? "",
    };
};
