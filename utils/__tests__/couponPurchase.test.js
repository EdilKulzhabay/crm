import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
    buildPaymentCreditInc,
    computeOrderTare,
    CouponPurchaseError,
    planCouponPurchase,
    resolveCouponPurchase,
    toStoredCouponPurchase,
} from "../couponPurchase.js";

const CLIENT = { paymentMethod: "coupon", paidBootlesFor19: 1, paidBootlesFor12: 0, price19: 1500, price12: 1200, balance: 0 };
const draft = (products, emptyBottles) => ({ products, emptyBottles, opForm: "coupon", address: { actual: "Абая 10" } });

describe("planCouponPurchase", () => {
    test("покупаем только недостающие талоны по обычной цене клиента", () => {
        const plan = planCouponPurchase({ client: CLIENT, draft: draft({ b19: 4, b12: 2 }) });
        assert.deepEqual(plan, { b19: 3, b12: 2, price19: 1500, price12: 1200, couponAmount: 6900, amount: 6900 });
    });

    test("талонов хватает — покупать нечего", () => {
        assert.equal(planCouponPurchase({ client: CLIENT, draft: draft({ b19: 1, b12: 0 }) }), null);
    });

    test("новая тара без денег на балансе добавляется к сумме, но не к талонам", () => {
        const plan = planCouponPurchase({
            client: { ...CLIENT, balance: 1000 },
            draft: draft({ b19: 2, b12: 0 }, { b19: 1, b12: 0 }),
        });
        assert.equal(plan.couponAmount, 1500);
        assert.equal(plan.amount, 1500 + 3500 - 1000);
    });

    test("не на талонах или без цены — понятная ошибка", () => {
        assert.throws(() => planCouponPurchase({ client: { ...CLIENT, paymentMethod: "balance" }, draft: draft({ b19: 2 }) }), CouponPurchaseError);
        assert.throws(() => planCouponPurchase({ client: { ...CLIENT, price19: 0 }, draft: draft({ b19: 4 }) }), /цена/);
    });

    test("отрицательные остатки талонов не уменьшают покупку ниже нужного на заказ", () => {
        const plan = planCouponPurchase({ client: { ...CLIENT, paidBootlesFor19: -3 }, draft: draft({ b19: 2 }) });
        assert.equal(plan.b19, 2);
    });
});

describe("buildPaymentCreditInc", () => {
    const purchase = toStoredCouponPurchase({ b19: 3, b12: 0, price19: 1500, price12: 1200, couponAmount: 4500, amount: 5000 });

    test("обычное пополнение — деньги на баланс", () => {
        assert.deepEqual(buildPaymentCreditInc(5000, null), { balance: 5000 });
    });

    test("покупка талонов — бутыли, остаток на баланс", () => {
        assert.deepEqual(buildPaymentCreditInc(5000, purchase), { paidBootlesFor19: 3, balance: 500 });
        assert.deepEqual(buildPaymentCreditInc(4500, purchase), { paidBootlesFor19: 3 });
    });

    test("оплачено меньше стоимости талонов — всё на баланс, талоны не начисляем", () => {
        assert.deepEqual(buildPaymentCreditInc(4000, purchase), { balance: 4000 });
    });
});

describe("computeOrderTare", () => {
    test("без emptyBottles вся тара обменная, иначе новая по ценам", () => {
        assert.equal(computeOrderTare({ b19: 2, b12: 1 }).tareSum, 0);
        assert.equal(computeOrderTare({ b19: 2, b12: 1 }, { b19: 0, b12: 1 }).tareSum, 7000);
    });
});

describe("resolveCouponPurchase", () => {
    const ClientModel = (client) => ({ findById: () => ({ select: () => ({ lean: async () => client }) }) });

    test("нужен черновик заказа на талонах и недостача", async () => {
        await assert.rejects(resolveCouponPurchase({ ClientModel: ClientModel(CLIENT), clientId: "c1", draft: null }), CouponPurchaseError);
        await assert.rejects(
            resolveCouponPurchase({ ClientModel: ClientModel(CLIENT), clientId: "c1", draft: draft({ b19: 1 }) }),
            /хватает/
        );
        const plan = await resolveCouponPurchase({ ClientModel: ClientModel(CLIENT), clientId: "c1", draft: draft({ b19: 3 }) });
        assert.equal(plan.b19, 2);
    });
});
