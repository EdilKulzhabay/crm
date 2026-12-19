import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isOwnedByClient, isValidPendingOrderDraft, toStoredPendingOrderDraft } from "../pendingOrderDraft.js";

const DRAFT = { address: { actual: "Абая 10" }, products: { b19: 2 }, opForm: "credit", date: { d: "2026-12-20" } };

describe("pendingOrderDraft", () => {
    test("принимает только заказ с адресом, товарами и оплатой с кошелька", () => {
        assert.equal(isValidPendingOrderDraft(DRAFT), true);
        assert.equal(isValidPendingOrderDraft({ ...DRAFT, opForm: "fakt" }), false);
        assert.equal(isValidPendingOrderDraft({ ...DRAFT, address: "Абая 10" }), false);
        assert.equal(isValidPendingOrderDraft(null), false);
    });

    test("clientId из черновика не сохраняется — заказ только на владельца оплаты", () => {
        assert.deepEqual(toStoredPendingOrderDraft({ ...DRAFT, clientId: "other" }), DRAFT);
        assert.equal(toStoredPendingOrderDraft({ products: {} }), null);
    });

    test("владелец сравнивается по строке id", () => {
        assert.equal(isOwnedByClient({ toString: () => "c1" }, "c1"), true);
        assert.equal(isOwnedByClient("c1", "c2"), false);
        assert.equal(isOwnedByClient(null, "c1"), false);
        assert.equal(isOwnedByClient("c1", undefined), false);
    });
});
