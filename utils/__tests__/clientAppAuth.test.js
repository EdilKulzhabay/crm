import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { createClientAppAuth, createOwnOrder, clientAppIfToken, EXPIRED_TOKEN_GRACE_MS } from "../clientAppAuth.js";
import { buildCancelRefundInc, cancelClientOrder } from "../cancelClientOrder.js";
import { isClientSelfField, isValidSelfValue } from "../clientSelfUpdate.js";
import { hideSecrets } from "../hideSecrets.js";

const SECRET = "test-secret";
const CLIENT = "65f000000000000000000001";
const VICTIM = "65f000000000000000000002";
const ORDER = "65f0000000000000000000aa";

before(() => { process.env.SecretKey = SECRET; });

const run = async (middleware, req) => {
    const result = { passed: false, status: 200, body: null, req };
    const res = {
        status(code) { result.status = code; return res; },
        json(data) { result.body = data; return res; },
    };
    await middleware(req, res, () => { result.passed = true; });
    return result;
};
const request = (token, body = {}) => ({ headers: token ? { authorization: `Bearer ${token}` } : {}, body, path: "/t" });
const sign = (payload = { client: CLIENT }, options = {}, secret = SECRET) => jwt.sign(payload, secret, options);
const auth = createClientAppAuth({ findClientStatus: async () => ({ status: "active" }) });

describe("clientApp", () => {
    test("без токена и с поддельным токеном — отказ", async () => {
        assert.equal((await run(auth, request())).body.code, "TOKEN_MISSING");
        assert.equal((await run(auth, request(sign(undefined, {}, "other")))).body.code, "TOKEN_INVALID");
    });

    test("чужой clientId в теле заменяется на клиента из токена", async () => {
        const result = await run(auth, request(sign(), { clientId: VICTIM, field: "mail" }));
        assert.equal(result.passed, true);
        assert.deepEqual(result.req.body, { clientId: CLIENT, field: "mail" });
        assert.equal(result.req.userId, CLIENT);
    });

    test("старый формат токена принимается, токен сотрудника — нет", async () => {
        assert.equal((await run(auth, request(sign({ client: { _id: CLIENT } })))).passed, true);
        assert.equal((await run(auth, request(sign({ _id: CLIENT })))).passed, false);
    });

    test("просроченный токен старого приложения работает, но не бесконечно", async () => {
        assert.equal((await run(auth, request(sign(undefined, { expiresIn: -60 })))).passed, true);
        const tooOld = sign(undefined, { expiresIn: -(EXPIRED_TOKEN_GRACE_MS / 1000 + 60) });
        assert.equal((await run(auth, request(tooOld))).body.code, "TOKEN_EXPIRED");
    });

    test("удалённый клиент — отказ, сбой базы — 500", async () => {
        const deleted = createClientAppAuth({ findClientStatus: async () => ({ status: "deleted" }) });
        assert.equal((await run(deleted, request(sign()))).body.code, "USER_NOT_FOUND");
        const broken = createClientAppAuth({ findClientStatus: async () => { throw new Error("db"); } });
        assert.equal((await run(broken, request(sign()))).status, 500);
    });

    test("push-токен: без Authorization пропускаем, с поддельным — отказ", async () => {
        assert.equal((await run(clientAppIfToken, request())).passed, true);
        assert.equal((await run(clientAppIfToken, request("forged"))).passed, false);
    });
});

describe("ownOrder", () => {
    const own = createOwnOrder({ ownsOrder: async (orderId, clientId) => orderId === ORDER && clientId === CLIENT });
    const attempt = (userId, orderId) => run(own, { userId, body: { orderId }, path: "/t" });

    test("только свой заказ, оператор MongoDB вместо id — отказ", async () => {
        assert.equal((await attempt(CLIENT, ORDER)).passed, true);
        assert.equal((await attempt(VICTIM, ORDER)).status, 404);
        assert.equal((await attempt(CLIENT, { $ne: null })).status, 404);
    });
});

describe("cancelClientOrder", () => {
    const createRepo = (initial) => {
        const state = { order: { ...initial }, refunds: [] };
        return {
            state,
            claimCancel: async (_id, clientId) => {
                if (state.order.client !== clientId || ["delivered", "cancelled"].includes(state.order.status)) return null;
                state.order = { ...state.order, status: "cancelled" };
                return state.order;
            },
            findOrder: async (_id, clientId) => (state.order.client === clientId ? state.order : null),
            refund: async (clientId, inc) => { state.refunds = [...state.refunds, { clientId, inc }]; },
        };
    };
    const order = { client: CLIENT, status: "awaitingOrder", paymentMethod: "balance", sum: 3000 };
    const cancel = (repo, clientId = CLIENT) => cancelClientOrder({ orderId: ORDER, clientId, reason: "" }, repo);

    test("повторная и одновременная отмена возвращают деньги один раз", async () => {
        const repo = createRepo(order);
        const results = await Promise.all([cancel(repo), cancel(repo), cancel(repo)]);
        assert.deepEqual(results.map((item) => item.result), ["cancelled", "already_cancelled", "already_cancelled"]);
        assert.deepEqual(repo.state.refunds, [{ clientId: CLIENT, inc: { balance: 3000 } }]);
    });

    test("доставленный и чужой заказ не отменяются", async () => {
        const delivered = createRepo({ ...order, status: "delivered" });
        assert.equal((await cancel(delivered)).result, "finished");
        const foreign = createRepo(order);
        assert.equal((await cancel(foreign, VICTIM)).result, "not_found");
        assert.equal(foreign.state.refunds.length + delivered.state.refunds.length, 0);
    });

    test("возврат зависит от способа оплаты", () => {
        assert.deepEqual(
            buildCancelRefundInc({ paymentMethod: "coupon", products: { b12: 1, b19: "2" } }),
            { paidBootlesFor12: 1, paidBootlesFor19: 2 }
        );
        assert.equal(buildCancelRefundInc({ paymentMethod: "fakt", sum: 3000 }), null);
    });
});

test("клиент не меняет баланс, цену, пароль и статус", () => {
    for (const field of ["balance", "price19", "password", "status", "paidBootlesFor19", "$set", ["mail"], undefined]) {
        assert.equal(isClientSelfField(field), false);
    }
    assert.equal(isClientSelfField("addresses"), true);
    assert.equal(isValidSelfValue("mail", { $ne: null }), false);
    assert.equal(isValidSelfValue("mail", "a@b.kz"), true);
});

test("hideSecrets: хэши не попадают в ответ, но доступны в коде", () => {
    const schema = new mongoose.Schema({ name: String, password: String, refreshSessions: [String] });
    schema.plugin(hideSecrets);
    const doc = new (mongoose.model("HideSecretsTest", schema))({ name: "a", password: "hash", refreshSessions: ["h"] });
    const json = JSON.parse(JSON.stringify({ doc }));
    assert.equal(json.doc.name, "a");
    assert.equal("password" in json.doc || "refreshSessions" in json.doc, false);
    assert.equal(doc.password, "hash");
});

test("запросы по паролю отключены, коды входа — только через phoneOtpStore", () => {
    const routes = fs.readFileSync(new URL("../../index.js", import.meta.url), "utf8");
    for (const path of ["clientLogin", "updateForgottenPassword", "codeConfirmForgotPassword", "sendMailForgotPassword"]) {
        assert.match(routes, new RegExp(`"/${path}", MobileController\\.clientPasswordDisabled`));
    }
    assert.doesNotMatch(routes, /clientAddPassword/);
    const controller = fs.readFileSync(new URL("../../Controllers/MobileController.js", import.meta.url), "utf8");
    assert.doesNotMatch(controller, /req\.body: "/);
});
