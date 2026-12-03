import jwt from "jsonwebtoken";

/**
 * Авторизация приложения Franchisee (франчайзи и аквамаркет).
 *
 * Сессия «скользящая»: токен живёт APP_TOKEN_TTL, а при каждом запуске приложение
 * получает новый (`/getFranchiseeData`, `/getAquaMarketDataMobile`). Кто открывает
 * приложение хотя бы раз в 90 дней, не выходит никогда. Выход — только по кнопке,
 * при блокировке франчайзи или удалении аккаунта.
 *
 * Ответы: 401 — сессии нет (приложение выходит), 403 ACCOUNT_BLOCKED / WRONG_ROLE —
 * доступа нет (тоже выход). Остальные ошибки сессию не трогают.
 */

export const APP_TOKEN_TTL = "90d";

export const APP_AUTH_CODES = Object.freeze({
    missing: "TOKEN_MISSING",
    expired: "TOKEN_EXPIRED",
    invalid: "TOKEN_INVALID",
    notFound: "USER_NOT_FOUND",
    blocked: "ACCOUNT_BLOCKED",
    wrongRole: "WRONG_ROLE",
});

export class AppAuthError extends Error {
    constructor(statusCode, code, message) {
        super(message);
        this.name = "AppAuthError";
        this.statusCode = statusCode;
        this.code = code;
    }
}

const GENERIC_ERROR_MESSAGE = "Что-то пошло не так";

/** @returns {string} */
export function signAppToken(id, secret) {
    return jwt.sign({ _id: String(id) }, secret, { expiresIn: APP_TOKEN_TTL });
}

const readBearer = (req) => (req.headers?.authorization || "").replace(/^Bearer\s?/, "").trim();

function verifyToken(token, secret) {
    try {
        return jwt.verify(token, secret);
    } catch (error) {
        if (error?.name === "TokenExpiredError") {
            throw new AppAuthError(401, APP_AUTH_CODES.expired, "Сессия истекла, войдите снова");
        }
        throw new AppAuthError(401, APP_AUTH_CODES.invalid, "Сессия недействительна, войдите снова");
    }
}

/**
 * @param {object} req
 * @param {{ findAccount: (id: string) => Promise<object|null>, secret: string, requireRole?: string, requireActive?: boolean }} rules
 * @returns {Promise<object>} аккаунт из базы
 */
export async function authenticateAppRequest(req, { findAccount, secret, requireRole, requireActive = false }) {
    const token = readBearer(req);
    if (!token) throw new AppAuthError(401, APP_AUTH_CODES.missing, "Войдите в аккаунт");

    const decoded = verifyToken(token, secret);
    const account = await findAccount(decoded._id);
    if (!account) throw new AppAuthError(401, APP_AUTH_CODES.notFound, "Аккаунт не найден");
    if (requireRole && account.role !== requireRole) {
        throw new AppAuthError(403, APP_AUTH_CODES.wrongRole, "Этот аккаунт не франчайзи");
    }
    if (requireActive && account.status !== "active") {
        throw new AppAuthError(403, APP_AUTH_CODES.blocked, "Аккаунт заблокирован");
    }
    return account;
}

/**
 * Ответ на ошибку обработчика приложения. Внутренние сообщения (ошибки базы и т.п.) наружу не отдаются.
 * @returns {{ status: number, body: object }}
 */
export function toAuthErrorResponse(error) {
    if (error instanceof AppAuthError) {
        return { status: error.statusCode, body: { success: false, code: error.code, message: error.message } };
    }
    if (error?.statusCode) {
        return { status: error.statusCode, body: { success: false, message: error.message || GENERIC_ERROR_MESSAGE } };
    }
    return { status: 500, body: { success: false, message: GENERIC_ERROR_MESSAGE } };
}
