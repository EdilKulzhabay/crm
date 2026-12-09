import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
    REALIZED_ACTION,
    buildRealizedHistoryDocs,
    resolveHintPeriod,
    realizationHintMatch,
    summarizeRealizationRows,
} from "../realizedBottles.js";

const isInputError = (error) => error.statusCode === 400;

describe("buildRealizedHistoryDocs", () => {
    test("department bottles (no aquamarket) are not recorded", () => {
        const docs = buildRealizedHistoryDocs({
            updates: [{ aquaMarketId: null, franchiseeId: null, b12: 0, b19: 2 }],
            orderId: "ord1",
            courierId: "cr1",
        });
        assert.deepEqual(docs, []);
    });

    test("one realized record per aquamarket with order, courier and franchisee", () => {
        const docs = buildRealizedHistoryDocs({
            updates: [{ aquaMarketId: "am1", franchiseeId: "fr1", b12: 0, b19: 3 }],
            orderId: "ord1",
            courierId: "cr1",
        });
        assert.deepEqual(docs, [{
            aquaMarket: "am1",
            actionType: REALIZED_ACTION,
            franchisee: "fr1",
            bottles: { b12: 0, b19: 3 },
            courierAggregator: "cr1",
            order: "ord1",
        }]);
    });

    test("skips markets with nothing realized and missing franchisee becomes null", () => {
        const docs = buildRealizedHistoryDocs({
            updates: [
                { aquaMarketId: "am1", b12: 0, b19: 0 },
                { aquaMarketId: "am2", b12: 2, b19: 0 },
            ],
            orderId: "ord1",
            courierId: "cr1",
        });
        assert.equal(docs.length, 1);
        assert.equal(docs[0].aquaMarket, "am2");
        assert.equal(docs[0].franchisee, null);
    });
});

describe("resolveHintPeriod", () => {
    const now = new Date("2026-12-03T10:00:00Z");

    test("explicit Almaty days win", () => {
        const period = resolveHintPeriod({ startDate: "2026-11-01", endDate: "2026-11-30" }, null, now);
        assert.equal(period.source, "custom");
        assert.equal(period.start.toISOString(), "2026-10-31T19:00:00.000Z");
        assert.equal(period.end.toISOString(), "2026-11-30T18:59:59.999Z");
    });

    test("without dates starts at the last adjustment", () => {
        const last = new Date("2026-11-20T08:00:00Z");
        assert.deepEqual(resolveHintPeriod({}, last, now), { start: last, end: now, source: "lastAdjustment" });
    });

    test("without dates and adjustments covers everything until now", () => {
        assert.deepEqual(resolveHintPeriod({}, null, now), { start: null, end: now, source: "all" });
    });

    test("rejects a single date, bad format and reversed range", () => {
        assert.throws(() => resolveHintPeriod({ startDate: "2026-11-01" }, null, now), isInputError);
        assert.throws(() => resolveHintPeriod({ startDate: "01.11.2026", endDate: "2026-11-30" }, null, now), isInputError);
        assert.throws(() => resolveHintPeriod({ startDate: "2026-11-30", endDate: "2026-11-01" }, null, now), isInputError);
    });
});

describe("realizationHintMatch", () => {
    test("limits to the markets, courier actions and period", () => {
        const start = new Date("2026-11-01T00:00:00Z");
        const end = new Date("2026-11-02T00:00:00Z");
        assert.deepEqual(realizationHintMatch(["am1"], { start, end }), {
            aquaMarket: { $in: ["am1"] },
            actionType: { $in: ["realized", "giving", "receiving"] },
            createdAt: { $gt: start, $lte: end },
        });
    });

    test("open start has only the upper bound", () => {
        const end = new Date("2026-11-02T00:00:00Z");
        assert.deepEqual(realizationHintMatch([], { start: null, end }).createdAt, { $lte: end });
    });
});

describe("summarizeRealizationRows", () => {
    test("maps grouped rows to realized, given full, returned full and empties", () => {
        const summary = summarizeRealizationRows([
            { _id: "realized", full12: 1, full19: 10, empty12: 0, empty19: 0 },
            { _id: "giving", full12: 2, full19: 15, empty12: 0, empty19: 4 },
            { _id: "receiving", full12: 0, full19: 3, empty12: 1, empty19: 8 },
        ]);
        assert.deepEqual(summary, {
            realized: { b12: 1, b19: 10 },
            givenToCouriers: { b12: 2, b19: 15 },
            returnedFullByCouriers: { b12: 0, b19: 3 },
            emptiesFromCouriers: { b12: 1, b19: 12 },
        });
    });

    test("no rows is all zeros", () => {
        const zero = { b12: 0, b19: 0 };
        assert.deepEqual(summarizeRealizationRows([]), {
            realized: zero,
            givenToCouriers: zero,
            returnedFullByCouriers: zero,
            emptiesFromCouriers: zero,
        });
    });
});
