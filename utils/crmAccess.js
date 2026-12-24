import jwt from "jsonwebtoken";
import checkAuth from "./checkAuth.js";
import checkRole from "./checkRole.js";

/**
 * Доступ к запросам CRM. Одного checkAuth мало: он пропускает и клиента с токеном приложения.
 *
 *   crmUser  — суперадмин и франчайзи;
 *   crmStaff — ещё и курьеры и сотрудники цеха, которые входят в CRM (общие страницы);
 *   crmOrOwnCourier / crmOrOwnAquaMarket — пользователь CRM либо сам курьер-агрегатор / аквамаркет,
 *   но только со своим id: их токены checkAuth не знает.
 */
const USER_TYPES = ["user"];
const STAFF_TYPES = ["user", "courier", "department"];

const COURIER_ROLE = "courier";
const AQUA_MARKET_ROLE = "aquaMarket";
const DENIED = Object.freeze({ success: false, message: "Нет доступа. Войдите в аккаунт заново" });

const readToken = (req) => (req.headers.authorization || "").replace(/Bearer\s?/, "");

const chain = (first, second) => (req, res, next) =>
    first(req, res, (error) => (error ? next(error) : second(req, res, next)));

/**
 * @param {object} options
 * @param {string} options.role роль в токене приложения/кабинета
 * @param {(body: object) => unknown} [options.ownId] id из запроса, который обязан совпасть с токеном
 * @param {number} [options.deniedStatus] статус отказа для этой роли
 * @param {Function} options.staffOnly проверка для всех остальных токенов
 */
export function createStaffOrOwner({ role, ownId, deniedStatus = 403, staffOnly }) {
    return (req, res, next) => {
        const token = readToken(req);
        // Роль без проверки подписи — только чтобы выбрать ветку; доступ решает jwt.verify ниже
        if (jwt.decode(token)?.role !== role) return staffOnly(req, res, next);

        let decoded;
        try {
            decoded = jwt.verify(token, process.env.SecretKey);
        } catch {
            return res.status(deniedStatus).json(DENIED);
        }
        if (!decoded._id || (ownId && String(ownId(req.body ?? {})) !== String(decoded._id))) {
            return res.status(deniedStatus).json(DENIED);
        }
        req.userId = decoded._id;
        req.role = decoded.role;
        return next();
    };
}

export const crmUser = chain(checkAuth, checkRole(USER_TYPES));
export const crmStaff = chain(checkAuth, checkRole(STAFF_TYPES));

/**
 * Приложению курьера отказываем со статусом 200: на 4xx уже установленные версии бросают ошибку,
 * и с истёкшим токеном курьер не смог бы даже выйти из аккаунта.
 */
const courierOptions = { role: COURIER_ROLE, deniedStatus: 200 };
export const crmOrOwnCourier = createStaffOrOwner({
    ...courierOptions,
    ownId: (body) => body.id ?? body.courierId,
    staffOnly: crmUser,
});
export const crmOrAnyCourier = createStaffOrOwner({ ...courierOptions, staffOnly: crmStaff });

export const crmOrOwnAquaMarket = createStaffOrOwner({
    role: AQUA_MARKET_ROLE,
    ownId: (body) => body.aquaMarketId,
    staffOnly: crmUser,
});
export const crmOrAnyAquaMarket = createStaffOrOwner({ role: AQUA_MARKET_ROLE, staffOnly: crmUser });
