import test from "node:test";
import assert from "node:assert/strict";
import { ClientSourceError, clientSourceCondition, listClientSources, orderSourceOf } from "../clientSource.js";

test("clientSourceCondition: no filter for all/empty", () => {
    for (const value of [undefined, null, "", "all"]) assert.equal(clientSourceCondition(value), null);
});

test("clientSourceCondition: own clients include documents without the field", () => {
    assert.deepEqual(clientSourceCondition("tibetskaya"), { $in: ["tibetskaya", null] });
});

test("clientSourceCondition: other company code is normalized", () => {
    assert.equal(clientSourceCondition(" Vodoley "), "vodoley");
});

test("clientSourceCondition: rejects operators and bad codes", () => {
    for (const value of [{ $ne: "x" }, ["vodoley"], "bad name!", "a".repeat(41)]) {
        assert.throws(() => clientSourceCondition(value), ClientSourceError);
    }
});

test("listClientSources: own first, others sorted, empties dropped", () => {
    assert.deepEqual(listClientSources(["vodoley", null, "aqua", "tibetskaya", "vodoley", ""]), [
        "tibetskaya",
        "aqua",
        "vodoley",
    ]);
});

test("orderSourceOf: источник клиента, без поля — наш", () => {
    assert.equal(orderSourceOf({ sourceCompany: "vodoley" }), "vodoley");
    assert.equal(orderSourceOf({}), "tibetskaya");
    assert.equal(orderSourceOf(null), "tibetskaya");
});
