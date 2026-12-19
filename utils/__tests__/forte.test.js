import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
    buildFortePaymentUrl,
    createForteClient,
    ForteError,
    isForteConfigured,
    mapForteStatus,
    toForteAmount,
} from "../forteClient.js";
import { createForteSync, FORTE_MIN_CHECK_INTERVAL_MS } from "../forteSync.js";
import { parseTopUpAmount } from "../../Controllers/ForteController.js";

const ENV = {
    FORTE_API_URL: "https://forte.test/",
    FORTE_HPP_URL: "https://hpp.test",
    FORTE_LOGIN: "TerminalSys/Login1",
    FORTE_PASSWORD: "Password1234",
};

const jsonResponse = (status, body) => ({ ok: status < 400, status, json: async () => body });

describe("forteClient", () => {
    test("собирает ссылку оплаты и без /flex, и с /flex в hppUrl", () => {
        assert.equal(buildFortePaymentUrl("https://ecom.fortebank.com", 1000000000475, "k9x"),
            "https://ecom.fortebank.com/flex/?id=1000000000475&password=k9x");
        assert.equal(buildFortePaymentUrl("https://ecom.fortebank.com/flex/", 1, "p"),
            "https://ecom.fortebank.com/flex/?id=1&password=p");
    });

    test("сумма уходит в банк тенге с двумя знаками", () => {
        assert.equal(toForteAmount(5500), "5500.00");
        assert.equal(toForteAmount(99.5), "99.50");
    });

    test("без логина и пароля Forte считается не настроенным", () => {
        assert.equal(isForteConfigured(ENV), true);
        assert.equal(isForteConfigured({ ...ENV, FORTE_LOGIN: "" }), false);
    });

    test("createOrder: Basic-авторизация, ключ идемпотентности, пароль без пробелов", async () => {
        const calls = [];
        const client = createForteClient({
            env: ENV,
            fetchImpl: async (url, init) => {
                calls.push({ url, init });
                return jsonResponse(200, {
                    order: { id: 1000000000475, hppUrl: "https://ecom.fortebank.com/flex", password: " k9xpta0t2b3i ", status: "Preparing" },
                });
            },
        });

        const order = await client.createOrder({ amount: 5500, description: "d", redirectUrl: "https://r.test/return?orderId=FB1" });

        assert.equal(calls[0].url, "https://forte.test/order");
        assert.equal(calls[0].init.headers.Authorization, "Basic VGVybWluYWxTeXMvTG9naW4xOlBhc3N3b3JkMTIzNA==");
        assert.ok(calls[0].init.headers["TXPG-Idempotence-Key"]);
        const body = JSON.parse(calls[0].init.body);
        assert.equal(body.order.typeRid, "Order_RID");
        assert.equal(body.order.amount, "5500.00");
        assert.equal(body.order.currency, "KZT");
        assert.equal(order.fortePassword, "k9xpta0t2b3i");
        assert.equal(order.paymentUrl, "https://ecom.fortebank.com/flex/?id=1000000000475&password=k9xpta0t2b3i");
    });

    test("ошибка банка → ForteError с errorCode", async () => {
        const client = createForteClient({
            env: ENV,
            fetchImpl: async () => jsonResponse(401, { errorCode: "InvalidLogin", errorDescription: "Invalid login or password" }),
        });
        await assert.rejects(client.getOrder("1", "p"), (error) => error instanceof ForteError && error.code === "InvalidLogin");
    });

    test("без настроек запрос в банк не уходит", async () => {
        let called = false;
        const client = createForteClient({ env: {}, fetchImpl: async () => { called = true; } });
        await assert.rejects(client.getOrder("1", "p"), (error) => error.code === "NotConfigured");
        assert.equal(called, false);
    });

    test("статусы банка → статусы сессии", () => {
        assert.equal(mapForteStatus("FullyPaid"), "success");
        assert.equal(mapForteStatus("Declined"), "fail");
        assert.equal(mapForteStatus("Expired"), "fail");
        assert.equal(mapForteStatus("Preparing"), "pending");
        assert.equal(mapForteStatus("Authorized"), "pending");
        assert.equal(mapForteStatus("SomethingNew"), "pending");
    });
});

describe("parseTopUpAmount", () => {
    test("лимиты 100–500 000 ₸", () => {
        assert.equal(parseTopUpAmount(5000), 5000);
        assert.equal(parseTopUpAmount("100"), 100);
        assert.equal(parseTopUpAmount(99), null);
        assert.equal(parseTopUpAmount(500_001), null);
        assert.equal(parseTopUpAmount("abc"), null);
        assert.equal(parseTopUpAmount(undefined), null);
    });
});

/** In-memory репозиторий: claimSession атомарен (из pending — один раз) */
const createRepo = (session = {}) => {
    const state = {
        session: {
            _id: "s1", orderId: "FB1", clientId: "c1", amount: 5000, currency: "KZT", status: "pending",
            provider: "forte", forteOrderId: "1000000000475", fortePassword: "pwd", ...session,
        },
        client: { _id: "c1", balance: 1000 },
        payments: [],
        pushes: [],
        orders: [],
        logs: [],
        bankChecks: 0,
        orderResult: { success: true },
    };
    return {
        state,
        findSession: async (orderId) => (orderId === state.session.orderId ? { ...state.session } : null),
        recordBankStatus: async (_id, forteStatus, checkedAt) => {
            state.session = { ...state.session, forteStatus, forteCheckedAt: checkedAt };
        },
        claimSession: async (_id, status) => {
            await Promise.resolve(); // даём параллельному вызову вклиниться
            if (state.session.status !== "pending") return null;
            state.session = { ...state.session, status };
            return { ...state.session };
        },
        creditClient: async (_id, inc) => {
            const next = { ...state.client };
            for (const [field, delta] of Object.entries(inc)) next[field] = (next[field] || 0) + delta;
            state.client = next;
            return { ...state.client };
        },
        createOperationLogs: async (rows) => state.logs.push(...rows),
        createClientPayment: async (data) => state.payments.push(data),
        notifyClient: async (_client, payload) => state.pushes.push(payload),
        claimPendingOrder: async () => {
            await Promise.resolve();
            if (state.session.pendingOrderApplied) return null;
            state.session = { ...state.session, pendingOrderApplied: true };
            return { ...state.session };
        },
        createPendingOrder: async (draft, clientId) => {
            // Заказ создаётся уже после зачисления — баланс к этому моменту пополнен
            state.orders.push({ draft, clientId, balanceAtOrder: state.client.balance });
            if (state.orderResult instanceof Error) throw state.orderResult;
            return state.orderResult;
        },
    };
};

const bankWith = (order, repo) => ({
    getOrder: async () => {
        repo.state.bankChecks += 1;
        return { id: 1000000000475, amount: 5000, currency: "KZT", ...order };
    },
});

const silentLogger = { error: () => {} };
const NOW = 1_700_000_000_000;

describe("syncForteSession", () => {
    const DRAFT = { address: { actual: "Абая 10" }, products: { b19: 2 }, opForm: "credit", date: { d: "2026-12-20" } };

    test("черновик заказа: заказ создаётся один раз после зачисления, даже при параллельных проверках", async () => {
        const repo = createRepo({ pendingOrderDraft: DRAFT });
        const { syncForteSession } = createForteSync({ repo, bank: bankWith({ status: "FullyPaid" }, repo), logger: silentLogger, now: () => NOW });
        await Promise.all([
            syncForteSession("FB1", { force: true }),
            syncForteSession("FB1", { force: true }),
        ]);
        assert.equal(repo.state.orders.length, 1);
        assert.deepEqual(repo.state.orders[0], { draft: DRAFT, clientId: "c1", balanceAtOrder: 6000 });
        assert.equal(repo.state.pushes.length, 1);
    });

    test("покупка талонов: начисляются бутыли, остаток на баланс, журнал, затем заказ", async () => {
        const couponPurchase = { b19: 2, b12: 0, price19: 1500, price12: 1200, couponAmount: 3000 };
        const repo = createRepo({ pendingOrderDraft: { ...DRAFT, opForm: "coupon" }, couponPurchase, amount: 5000 });
        const { syncForteSession } = createForteSync({ repo, bank: bankWith({ status: "FullyPaid" }, repo), logger: silentLogger, now: () => NOW });
        await syncForteSession("FB1", { force: true });
        assert.equal(repo.state.client.paidBootlesFor19, 2);
        assert.equal(repo.state.client.balance, 3000);
        assert.deepEqual(repo.state.logs.map((row) => [row.field, row.oldValue, row.newValue]), [
            ["paidBootlesFor19", 0, 2],
            ["balance", 1000, 3000],
        ]);
        assert.equal(repo.state.orders.length, 1);
    });

    test("без черновика заказ не создаётся", async () => {
        const repo = createRepo();
        const { syncForteSession } = createForteSync({ repo, bank: bankWith({ status: "FullyPaid" }, repo), logger: silentLogger, now: () => NOW });
        await syncForteSession("FB1", { force: true });
        assert.equal(repo.state.orders.length, 0);
    });

    test("заказ не создался — деньги зачислены, ошибка в лог, ответ success", async () => {
        const repo = createRepo({ pendingOrderDraft: DRAFT });
        repo.state.orderResult = new Error("db down");
        const errors = [];
        const { syncForteSession } = createForteSync({
            repo, bank: bankWith({ status: "FullyPaid" }, repo), logger: { error: (...args) => errors.push(args) }, now: () => NOW,
        });
        assert.equal(await syncForteSession("FB1", { force: true }), "success");
        assert.equal(repo.state.client.balance, 6000);
        assert.equal(errors.length, 1);
    });

    test("заказ уже оформлен клиентом — не ошибка", async () => {
        const repo = createRepo({ pendingOrderDraft: DRAFT });
        repo.state.orderResult = { success: false, code: "ORDER_DUPLICATE", message: "уже есть" };
        const errors = [];
        const { syncForteSession } = createForteSync({
            repo, bank: bankWith({ status: "FullyPaid" }, repo), logger: { error: (...args) => errors.push(args) }, now: () => NOW,
        });
        await syncForteSession("FB1", { force: true });
        assert.equal(errors.length, 0);
    });

    test("FullyPaid: зачисляет сумму сессии, журнал и push", async () => {
        const repo = createRepo();
        const { syncForteSession } = createForteSync({ repo, bank: bankWith({ status: "FullyPaid" }, repo), logger: silentLogger, now: () => NOW });

        assert.equal(await syncForteSession("FB1"), "success");
        assert.equal(repo.state.client.balance, 6000);
        assert.equal(repo.state.payments.length, 1);
        assert.equal(repo.state.payments[0].status, "success");
        assert.equal(repo.state.payments[0].sessionOrderId, "FB1");
        assert.deepEqual(repo.state.pushes, [{ orderId: "FB1", amount: 5000, balanceAfter: 6000 }]);
    });

    test("возврат, опрос и cron одновременно — зачисление одно", async () => {
        const repo = createRepo();
        const { syncForteSession } = createForteSync({ repo, bank: bankWith({ status: "FullyPaid" }, repo), logger: silentLogger, now: () => NOW });

        await Promise.all([
            syncForteSession("FB1", { force: true }),
            syncForteSession("FB1", { force: true }),
            syncForteSession("FB1", { force: true }),
        ]);

        assert.equal(repo.state.client.balance, 6000);
        assert.equal(repo.state.payments.length, 1);
    });

    test("сумма у банка не совпала — не зачисляем и не закрываем", async () => {
        const repo = createRepo();
        const errors = [];
        const { syncForteSession } = createForteSync({
            repo, bank: bankWith({ status: "FullyPaid", amount: 500000 }, repo), logger: { error: (...args) => errors.push(args) }, now: () => NOW,
        });

        assert.equal(await syncForteSession("FB1", { failIfPending: true }), "pending");
        assert.equal(repo.state.session.status, "pending");
        assert.equal(repo.state.client.balance, 1000);
        assert.equal(errors.length, 1);
    });

    test("Declined → fail, баланс не меняется, в журнале неуспех", async () => {
        const repo = createRepo();
        const { syncForteSession } = createForteSync({ repo, bank: bankWith({ status: "Declined" }, repo), logger: silentLogger, now: () => NOW });

        assert.equal(await syncForteSession("FB1"), "fail");
        assert.equal(repo.state.client.balance, 1000);
        assert.equal(repo.state.payments[0].status, "fail");
    });

    test("Preparing: остаётся pending; просроченная сессия → fail", async () => {
        const repo = createRepo();
        const { syncForteSession } = createForteSync({ repo, bank: bankWith({ status: "Preparing" }, repo), logger: silentLogger, now: () => NOW });

        assert.equal(await syncForteSession("FB1"), "pending");
        assert.equal(repo.state.session.forteStatus, "Preparing");
        assert.equal(await syncForteSession("FB1", { force: true, failIfPending: true }), "fail");
        assert.equal(repo.state.session.status, "fail");
    });

    test("банк спрашиваем не чаще интервала, если не force", async () => {
        const repo = createRepo({ forteCheckedAt: new Date(NOW - FORTE_MIN_CHECK_INTERVAL_MS + 1) });
        const { syncForteSession } = createForteSync({ repo, bank: bankWith({ status: "FullyPaid" }, repo), logger: silentLogger, now: () => NOW });

        assert.equal(await syncForteSession("FB1"), "pending");
        assert.equal(repo.state.bankChecks, 0);
    });

    test("закрытая сессия — банк не спрашиваем; чужой orderId — null", async () => {
        const repo = createRepo({ status: "success" });
        const { syncForteSession } = createForteSync({ repo, bank: bankWith({ status: "Declined" }, repo), logger: silentLogger, now: () => NOW });

        assert.equal(await syncForteSession("FB1"), "success");
        assert.equal(await syncForteSession("PP123"), null);
        assert.equal(repo.state.bankChecks, 0);
    });
});
