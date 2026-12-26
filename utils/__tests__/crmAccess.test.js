import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import jwt from "jsonwebtoken";
import { createStaffOrOwner, crmUser } from "../crmAccess.js";
import { courierSelfFieldsOnly } from "../courierSelfUpdate.js";

const SECRET = "test-secret";
const COURIER_ID = "65f0000000000000000000c1";

before(() => { process.env.SecretKey = SECRET; });

const run = async (middleware, { token, body = {} } = {}) => {
    const result = { passed: false, status: 200, body: null };
    const res = {
        status(code) { result.status = code; return res; },
        json(data) { result.body = data; return res; },
    };
    await middleware({ headers: token ? { authorization: `Bearer ${token}` } : {}, body }, res, () => { result.passed = true; });
    return result;
};
const sign = (payload, options) => jwt.sign(payload, SECRET, options);
const denyStaff = (req, res) => res.status(403).json({});
const own = createStaffOrOwner({ role: "courier", ownId: (body) => body.id, deniedStatus: 200, staffOnly: denyStaff });

describe("crmAccess", () => {
    test("без токена и с поддельным токеном — отказ", async () => {
        assert.equal((await run(crmUser)).status, 403);
        const forged = jwt.sign({ _id: COURIER_ID, role: "courier" }, "other-secret");
        const result = await run(own, { token: forged, body: { id: COURIER_ID } });
        assert.equal(result.passed, false);
        assert.equal(result.body.success, false);
    });

    test("курьер меняет только себя", async () => {
        const token = sign({ _id: COURIER_ID, role: "courier" });
        assert.equal((await run(own, { token, body: { id: COURIER_ID } })).passed, true);
        assert.equal((await run(own, { token, body: { id: "65f0000000000000000000c2" } })).passed, false);
        assert.equal((await run(own, { token })).passed, false);
    });

    test("истёкший токен курьера — отказ с 200, чтобы приложение могло выйти из аккаунта", async () => {
        const token = sign({ _id: COURIER_ID, role: "courier" }, { expiresIn: -10 });
        const result = await run(own, { token, body: { id: COURIER_ID } });
        assert.deepEqual([result.passed, result.status, result.body.success], [false, 200, false]);
    });

    test("курьер не меняет свой доход и статус, CRM — меняет", () => {
        const attempt = (role, changeField) => {
            let passed = false;
            const res = { status: () => res, json: () => res };
            courierSelfFieldsOnly({ role, body: { changeField } }, res, () => { passed = true; });
            return passed;
        };
        assert.equal(attempt("courier", "income"), false);
        assert.equal(attempt("courier", "status"), false);
        assert.equal(attempt("courier", undefined), false);
        assert.equal(attempt("courier", "point"), true);
        assert.equal(attempt(undefined, "income"), true);
    });

    test("чужая роль уходит в проверку сотрудника CRM", async () => {
        const token = sign({ _id: COURIER_ID, role: "aquaMarket" });
        assert.equal((await run(own, { token, body: { id: COURIER_ID } })).status, 403);
    });
});

/** Новый запрос без проверки должен попасть сюда осознанно */
const OPEN_ROUTES = new Set([
    // вход, регистрация, коды
    "/login", "/carWashLogin", "/deliveryPartnerLogin", "/aquaMarketLogin", "/franchiseeLogin", "/mobileAquaMarketLogin",
    "/sendMail", "/codeConfirm", "/clientRegister", "/clientLogin", "/sendLoginOtp", "/clientLoginOtp", "/refreshToken",
    "/logOutClient", "/sendMailRecovery", "/sendMailForgotPassword", "/codeConfirmForgotPassword", "/updateForgottenPassword",
    "/courierAggregatorSendCode", "/courierAggregatorCodeConfirm", "/courierAggregatorLogin", "/courierAggregatorRegister",
    "/sendPartnerRegisterOtp", "/partnerCodeConfirm", "/partnerRegister", "/sendPartnerLoginOtp", "/partnerLoginOtp",
    // публичные данные и заглушки
    "/getFaq", "/getMaintenanceStatusMobile", "/api/track-download", "/courierAggregatorTestLog", "/needToGiveTheOrderToCourier",
]);

test("в index.js нет новых запросов без проверки входа", () => {
    const source = fs.readFileSync(new URL("../../index.js", import.meta.url), "utf8");
    const routes = [...source.matchAll(/^app\.(?:get|post|put|patch|delete)\("([^"]+)",(.*)\)\s*;?\s*$/gm)];
    assert.ok(routes.length > 300);
    const guard = /\b(clientApp\w*|check(Auth|AdsApiKey)\w*|require[A-Z]\w*|crm(User|Staff|Or)\w*)\b/;
    const open = routes
        // FAMobileController проверяет токен внутри обработчиков (utils/franchiseeAppAuth.js)
        .filter(([, path, rest]) => !guard.test(rest) && !rest.includes("FAMobileController.") && !OPEN_ROUTES.has(path))
        .map(([, path]) => path);
    assert.deepEqual(open, []);
});
