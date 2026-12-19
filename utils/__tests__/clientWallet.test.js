import { test } from "node:test";
import assert from "node:assert/strict";
import { buildOrderWalletInc, clientAllowsNegativeWallet, ORDER_BONUS } from "../clientWallet.js";

test("only postpay clients may go below zero", () => {
    assert.equal(clientAllowsNegativeWallet({ opForm: "postpay" }), true);
    assert.equal(clientAllowsNegativeWallet({ opForm: "fakt" }), false);
    assert.equal(clientAllowsNegativeWallet({ opForm: "coupon" }), false);
    assert.equal(clientAllowsNegativeWallet({}), false);
    assert.equal(clientAllowsNegativeWallet(null), false);
});

test("order with balance payment debits the sum and adds the bonus", () => {
    assert.deepEqual(buildOrderWalletInc({ paymentMethod: "balance", products: { b19: 2 }, sum: 3000, tareSum: 0 }), {
        bonus: ORDER_BONUS,
        appOrdersPlacedCount: 1,
        balance: -3000,
    });
});

test("coupon order debits bottles and only new tare from balance", () => {
    assert.deepEqual(
        buildOrderWalletInc({ paymentMethod: "coupon", products: { b12: "1", b19: 2 }, sum: 9000, tareSum: 3500 }),
        { bonus: ORDER_BONUS, appOrdersPlacedCount: 1, paidBootlesFor12: -1, paidBootlesFor19: -2, balance: -3500 }
    );
});

test("cash order changes only bonus and counter", () => {
    assert.deepEqual(buildOrderWalletInc({ paymentMethod: "fakt", products: { b19: 2 }, sum: 3000, tareSum: 0 }), {
        bonus: ORDER_BONUS,
        appOrdersPlacedCount: 1,
    });
});
