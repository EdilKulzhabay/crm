const SECRET_FIELDS = Object.freeze(["password", "refreshToken", "refreshSessions", "refreshSessionsVersion"]);

/**
 * Плагин схемы: res.json(документ) не отдаёт хэши паролей и сессий, в том числе через populate.
 * В коде поля доступны как раньше. На .lean() и {...doc._doc} не действует — там нужен select.
 */
export function hideSecrets(schema) {
    schema.set("toJSON", {
        ...schema.get("toJSON"),
        transform: (_doc, ret) =>
            Object.fromEntries(Object.entries(ret).filter(([key]) => !SECRET_FIELDS.includes(key))),
    });
}
