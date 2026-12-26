/** Поля, которые клиент меняет сам в приложении. Баланс, цены, статус и прочее — только CRM */
export const CLIENT_SELF_FIELDS = Object.freeze([
    "userName",
    "mail",
    "phone",
    "addresses",
    "platform",
    "appVersion",
    "isStartedHydration",
    "dailyWaterIntake",
]);

/** @param {unknown} field */
export function isClientSelfField(field) {
    return typeof field === "string" && CLIENT_SELF_FIELDS.includes(field);
}

const TYPE_CHECKS = Object.freeze({
    addresses: Array.isArray,
    isStartedHydration: (value) => typeof value === "boolean",
    dailyWaterIntake: (value) => ["number", "string"].includes(typeof value),
});

/** Объект вместо строки мог бы стать оператором MongoDB */
export function isValidSelfValue(field, value) {
    return (TYPE_CHECKS[field] ?? ((item) => typeof item === "string"))(value);
}
