import { test } from "node:test";
import assert from "node:assert/strict";
import { clientAllowsNegativeWallet } from "../clientWallet.js";

test("only postpay clients may go below zero", () => {
    assert.equal(clientAllowsNegativeWallet({ opForm: "postpay" }), true);
    assert.equal(clientAllowsNegativeWallet({ opForm: "fakt" }), false);
    assert.equal(clientAllowsNegativeWallet({ opForm: "coupon" }), false);
    assert.equal(clientAllowsNegativeWallet({}), false);
    assert.equal(clientAllowsNegativeWallet(null), false);
});
