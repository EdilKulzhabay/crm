import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
    EMPTY_SHORTFALL_ACTION,
    allocateEmptyShortfall,
    buildShortfallHistoryDocs,
    extraEmptiesMatch,
    toExtraEmptiesRow,
} from "../orderEmptyBottles.js";

const pair = (b12, b19) => ({ b12, b19 });

describe("allocateEmptyShortfall", () => {
    const updates = [
        { aquaMarketId: "am1", franchiseeId: "fr1", b12: 0, b19: 2 },
        { aquaMarketId: "am2", franchiseeId: "fr2", b12: 1, b19: 2 },
    ];

    test("shortfall goes to markets in the same FIFO order as realization", () => {
        assert.deepEqual(allocateEmptyShortfall({ updates, delivered: pair(0, 4), empties: pair(0, 2) }), [
            { aquaMarketId: "am1", franchiseeId: "fr1", b12: 0, b19: 2 },
        ]);
    });

    test("shortfall spills over to the next market and is counted per size", () => {
        assert.deepEqual(allocateEmptyShortfall({ updates, delivered: pair(1, 4), empties: pair(0, 1) }), [
            { aquaMarketId: "am1", franchiseeId: "fr1", b12: 0, b19: 2 },
            { aquaMarketId: "am2", franchiseeId: "fr2", b12: 1, b19: 1 },
        ]);
    });

    test("shortfall is capped by bottles taken from aquamarkets", () => {
        const allocations = allocateEmptyShortfall({ updates: [updates[0]], delivered: pair(0, 5), empties: pair(0, 0) });
        assert.deepEqual(allocations, [{ aquaMarketId: "am1", franchiseeId: "fr1", b12: 0, b19: 2 }]);
    });

    test("enough or extra empties mean no shortfall", () => {
        assert.deepEqual(allocateEmptyShortfall({ updates, delivered: pair(0, 4), empties: pair(0, 4) }), []);
        assert.deepEqual(allocateEmptyShortfall({ updates, delivered: pair(0, 2), empties: pair(0, 5) }), []);
    });

    test("markets without a franchisee are skipped", () => {
        const noFranchisee = [{ aquaMarketId: "am9", franchiseeId: null, b12: 0, b19: 3 }];
        assert.deepEqual(allocateEmptyShortfall({ updates: noFranchisee, delivered: pair(0, 3), empties: pair(0, 0) }), []);
    });
});

describe("buildShortfallHistoryDocs", () => {
    test("one emptyShortfall record per allocation with order and courier", () => {
        const docs = buildShortfallHistoryDocs({
            allocations: [{ aquaMarketId: "am1", franchiseeId: "fr1", b12: 0, b19: 2 }],
            orderId: "ord1",
            courierId: "cr1",
        });
        assert.deepEqual(docs, [{
            aquaMarket: "am1",
            actionType: EMPTY_SHORTFALL_ACTION,
            franchisee: "fr1",
            bottles: pair(0, 2),
            courierAggregator: "cr1",
            order: "ord1",
        }]);
    });
});

describe("extraEmptiesMatch", () => {
    test("delivered orders in the period where empties exceed full for any size", () => {
        const start = new Date("2026-11-01T00:00:00Z");
        const end = new Date("2026-11-30T00:00:00Z");
        const match = extraEmptiesMatch({ start, end });
        assert.equal(match.status, "delivered");
        assert.deepEqual(match.deliveredTime, { $gte: start, $lte: end });
        assert.equal(match.$expr.$or.length, 2);
    });
});

describe("toExtraEmptiesRow", () => {
    test("shows full, empty and how many extra empties per size", () => {
        const row = toExtraEmptiesRow({
            _id: "o1",
            deliveredTime: "2026-11-05T10:00:00Z",
            products: pair(0, 2),
            emptyBottles: pair(1, 5),
            client: { fullName: "Иван", userName: "ivan" },
            franchisee: { fullName: "Франчайзи" },
            address: { actual: "ул. 1" },
            courierAggregator: { fullName: "Курьер" },
        });
        assert.deepEqual(row, {
            _id: "o1",
            deliveredTime: "2026-11-05T10:00:00Z",
            client: "Иван",
            franchisee: "Франчайзи",
            courier: "Курьер",
            address: "ул. 1",
            full: pair(0, 2),
            empty: pair(1, 5),
            extra: pair(1, 3),
        });
    });

    test("missing relations do not break the row", () => {
        const row = toExtraEmptiesRow({ _id: "o2", products: {}, emptyBottles: { b19: 1 } });
        assert.equal(row.client, "");
        assert.deepEqual(row.extra, pair(0, 1));
    });
});
