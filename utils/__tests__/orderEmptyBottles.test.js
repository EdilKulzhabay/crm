import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
    EMPTY_SHORTFALL_ACTION,
    allocateEmptyShortfall,
    buildShortfallHistoryDocs,
    shortfallOrdersMatch,
    toShortfallOrderRow,
} from "../orderEmptyBottles.js";

const pair = (b12, b19) => ({ b12, b19 });

describe("allocateEmptyShortfall", () => {
    // Пустые от клиента записываются владельцам FIFO (allocateCollectedEmpties), недостача — то, что каждому не вернули
    test("returned empties cover the first owners, the shortfall belongs to the rest", () => {
        const updates = [
            { aquaMarketId: "am1", franchiseeId: "fr1", b12: 0, b19: 2 },
            { aquaMarketId: "am2", franchiseeId: "fr2", b12: 0, b19: 2 },
        ];
        assert.deepEqual(allocateEmptyShortfall({ updates, delivered: pair(0, 4), empties: pair(0, 2) }), [
            { aquaMarketId: "am2", franchiseeId: "fr2", b12: 0, b19: 2 },
        ]);
    });

    test("partial cover is split per owner and per size", () => {
        const updates = [
            { aquaMarketId: "am1", franchiseeId: "fr1", b12: 0, b19: 2 },
            { aquaMarketId: "am2", franchiseeId: "fr2", b12: 1, b19: 1 },
        ];
        assert.deepEqual(allocateEmptyShortfall({ updates, delivered: pair(1, 3), empties: pair(0, 1) }), [
            { aquaMarketId: "am1", franchiseeId: "fr1", b12: 0, b19: 1 },
            { aquaMarketId: "am2", franchiseeId: "fr2", b12: 1, b19: 1 },
        ]);
    });

    test("only bottles taken from aquamarkets count", () => {
        const updates = [{ aquaMarketId: "am1", franchiseeId: "fr1", b12: 0, b19: 2 }];
        assert.deepEqual(allocateEmptyShortfall({ updates, delivered: pair(0, 5), empties: pair(0, 0) }), updates);
    });

    test("enough or extra empties mean no shortfall", () => {
        const updates = [{ aquaMarketId: "am1", franchiseeId: "fr1", b12: 0, b19: 2 }];
        assert.deepEqual(allocateEmptyShortfall({ updates, delivered: pair(0, 2), empties: pair(0, 2) }), []);
        assert.deepEqual(allocateEmptyShortfall({ updates, delivered: pair(0, 2), empties: pair(0, 5) }), []);
    });

    test("department bottles and markets without a franchisee are skipped", () => {
        const updates = [
            { aquaMarketId: null, franchiseeId: null, b12: 0, b19: 1 },
            { aquaMarketId: "am9", franchiseeId: null, b12: 0, b19: 3 },
        ];
        assert.deepEqual(allocateEmptyShortfall({ updates, delivered: pair(0, 4), empties: pair(0, 0) }), []);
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

describe("shortfallOrdersMatch", () => {
    test("delivered, not reviewed orders in the period where empties are fewer than full for any size", () => {
        const start = new Date("2026-11-01T00:00:00Z");
        const end = new Date("2026-11-30T00:00:00Z");
        const match = shortfallOrdersMatch({ start, end });
        assert.equal(match.status, "delivered");
        assert.equal(match.shortfallReviewedAt, null);
        assert.deepEqual(match.deliveredTime, { $gte: start, $lte: end });
        assert.equal(match.$expr.$or.length, 2);
    });
});

describe("toShortfallOrderRow", () => {
    test("shows full, empty and how many empties are missing per size", () => {
        const row = toShortfallOrderRow({
            _id: "o1",
            deliveredTime: "2026-11-05T10:00:00Z",
            products: pair(1, 5),
            emptyBottles: pair(1, 2),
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
            full: pair(1, 5),
            empty: pair(1, 2),
            missing: pair(0, 3),
        });
    });

    test("missing relations do not break the row", () => {
        const row = toShortfallOrderRow({ _id: "o2", products: { b19: 2 }, emptyBottles: {} });
        assert.equal(row.client, "");
        assert.deepEqual(row.missing, pair(0, 2));
    });
});
