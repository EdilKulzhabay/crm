import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
    franchiseeActionFlow,
    incFor,
    isInvoicePaid,
    pairTotal,
    parseBottlePair,
    parseOptionalCourierId,
    parsePaymentType,
    parsePickupAmount,
    stockFilter,
} from "../aquaMarketStock.js";

const isInputError = (error) => error.statusCode === 400;

describe("parseBottlePair", () => {
    test("missing pair is zero", () => {
        assert.deepEqual(parseBottlePair(undefined, "Полные"), { b12: 0, b19: 0 });
    });

    test("missing keys and empty strings are zero, numeric strings are accepted", () => {
        assert.deepEqual(parseBottlePair({ b19: "5", b12: "" }, "Полные"), { b12: 0, b19: 5 });
    });

    test("rejects negative numbers", () => {
        assert.throws(() => parseBottlePair({ b12: -3 }, "Полные"), isInputError);
    });

    test("rejects fractions, text and huge numbers", () => {
        assert.throws(() => parseBottlePair({ b12: 1.5 }, "Полные"), isInputError);
        assert.throws(() => parseBottlePair({ b19: "abc" }, "Полные"), isInputError);
        assert.throws(() => parseBottlePair({ b19: 100001 }, "Полные"), isInputError);
    });

    test("rejects non-object values", () => {
        assert.throws(() => parseBottlePair("5", "Полные"), isInputError);
        assert.throws(() => parseBottlePair([1, 2], "Полные"), isInputError);
    });

    test("error message names the field", () => {
        assert.throws(() => parseBottlePair({ b12: -1 }, "Пустые"), /Пустые/);
    });
});

describe("pairTotal", () => {
    test("sums both sizes", () => {
        assert.equal(pairTotal({ b12: 2, b19: 3 }), 5);
    });
});

describe("parseOptionalCourierId", () => {
    test("absent courier is null", () => {
        assert.equal(parseOptionalCourierId(undefined), null);
        assert.equal(parseOptionalCourierId(""), null);
    });

    test("valid ObjectId is returned as string", () => {
        assert.equal(parseOptionalCourierId("507f1f77bcf86cd799439011"), "507f1f77bcf86cd799439011");
    });

    test("invalid id and operator objects are rejected", () => {
        assert.throws(() => parseOptionalCourierId("123"), isInputError);
        assert.throws(() => parseOptionalCourierId({ $ne: null }), isInputError);
    });
});

describe("parsePaymentType", () => {
    test("defaults to cash", () => {
        assert.equal(parsePaymentType(undefined), "cash");
    });

    test("accepts kaspi and rejects unknown", () => {
        assert.equal(parsePaymentType("kaspi"), "kaspi");
        assert.throws(() => parsePaymentType("card"), isInputError);
    });
});

describe("parsePickupAmount", () => {
    test("accepts zero and positive integers", () => {
        assert.equal(parsePickupAmount(undefined), 0);
        assert.equal(parsePickupAmount("4300"), 4300);
    });

    test("rejects negative, fractional and text amounts", () => {
        assert.throws(() => parsePickupAmount(-100), isInputError);
        assert.throws(() => parsePickupAmount(10.5), isInputError);
        assert.throws(() => parsePickupAmount("abc"), isInputError);
    });
});

describe("stockFilter", () => {
    test("requires enough stock only for sizes being taken", () => {
        assert.deepEqual(stockFilter("am1", "full", { b12: 0, b19: 4 }), { _id: "am1", "full.b19": { $gte: 4 } });
    });

    test("merges extra conditions", () => {
        assert.deepEqual(
            stockFilter("am1", "empty", { b12: 2, b19: 0 }, { franchisee: "fr1" }),
            { _id: "am1", franchisee: "fr1", "empty.b12": { $gte: 2 } },
        );
    });
});

describe("incFor", () => {
    test("builds signed $inc for a field", () => {
        assert.deepEqual(incFor("full", { b12: 2, b19: 3 }, -1), { "full.b12": -2, "full.b19": -3 });
    });
});

describe("isInvoicePaid", () => {
    test("paid and completed are paid", () => {
        assert.equal(isInvoicePaid("paid"), true);
        assert.equal(isInvoicePaid("completed"), true);
        assert.equal(isInvoicePaid("pending"), false);
        assert.equal(isInvoicePaid(undefined), false);
    });
});

describe("franchiseeActionFlow", () => {
    test("fill moves franchisee full bottles into the market", () => {
        assert.deepEqual(franchiseeActionFlow("fill"), {
            source: "user", userField: "fullBottles", marketField: "full",
            historyAction: "franchiseeFill", shortageMessage: "Недостаточно полных бутылей на складе",
        });
    });

    test("takeEmpty moves market empties to the franchisee", () => {
        const flow = franchiseeActionFlow("takeEmpty");
        assert.equal(flow.source, "market");
        assert.equal(flow.marketField, "empty");
        assert.equal(flow.userField, "emptyBottles");
        assert.equal(flow.historyAction, "franchiseeEmptyPickup");
    });

    test("takeFull moves market full bottles to the franchisee", () => {
        const flow = franchiseeActionFlow("takeFull");
        assert.equal(flow.source, "market");
        assert.equal(flow.marketField, "full");
        assert.equal(flow.userField, "fullBottles");
        assert.equal(flow.historyAction, "franchiseeFullPickup");
        assert.match(flow.shortageMessage, /полных/);
    });

    test("unknown and inherited actions are rejected", () => {
        assert.throws(() => franchiseeActionFlow("steal"), isInputError);
        assert.throws(() => franchiseeActionFlow("toString"), isInputError);
        assert.throws(() => franchiseeActionFlow(undefined), isInputError);
    });
});
