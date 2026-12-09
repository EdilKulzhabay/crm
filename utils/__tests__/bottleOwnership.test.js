import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
    BottleLotsInputError,
    allocateCollectedEmpties,
    foreignHoldingsOf,
    normalizeForeignStock,
    parseForeignStockInput,
    parseQueueInput,
    planCourierExchange,
    summarizeFranchiseeLots,
    takeFromQueue,
} from "../bottleOwnership.js";

const pair = (b12, b19) => ({ b12, b19 });
const lot = (aquaMarketId, franchiseeId, b12, b19) => ({ aquaMarketId, franchiseeId, b12, b19 });
const foreign = (aquaMarketId, franchiseeId, full, empty) => ({ aquaMarketId, franchiseeId, full, empty });
const DEPT = null;
const VALID_ID = "6b146930157b356100cf6cdf";

describe("takeFromQueue", () => {
    test("FIFO per size, partial lots stay in the queue", () => {
        const result = takeFromQueue([lot("a1", "f1", 0, 2), lot("a2", "f2", 1, 3)], pair(1, 3));
        assert.deepEqual(result.taken, [lot("a1", "f1", 0, 2), lot("a2", "f2", 1, 1)]);
        assert.deepEqual(result.queue, [lot("a2", "f2", 0, 2)]);
        assert.deepEqual(result.unmatched, pair(0, 0));
    });

    test("preferred market lots go first", () => {
        const result = takeFromQueue([lot("a1", "f1", 0, 2), lot("a2", "f2", 0, 2)], pair(0, 3), "a2");
        assert.deepEqual(result.taken, [lot("a2", "f2", 0, 2), lot("a1", "f1", 0, 1)]);
        assert.deepEqual(result.queue, [lot("a1", "f1", 0, 1)]);
    });

    test("not enough in the queue → unmatched remainder", () => {
        const result = takeFromQueue([lot("a1", "f1", 0, 1)], pair(2, 3));
        assert.deepEqual(result.unmatched, pair(2, 2));
        assert.deepEqual(result.queue, []);
    });
});

describe("normalizeForeignStock", () => {
    test("foreign bottles cannot exceed the market total: newest entries are cut first", () => {
        const stock = [foreign("a1", "f1", pair(0, 3), pair(0, 0)), foreign(DEPT, DEPT, pair(0, 4), pair(0, 2))];
        const normalized = normalizeForeignStock(stock, { full: pair(0, 5), empty: pair(0, 1) });
        assert.deepEqual(normalized, [foreign("a1", "f1", pair(0, 3), pair(0, 0)), foreign(DEPT, DEPT, pair(0, 2), pair(0, 1))]);
    });

    test("zero entries are dropped", () => {
        assert.deepEqual(normalizeForeignStock([foreign("a1", "f1", pair(0, 2), pair(0, 0))], { full: pair(0, 0), empty: pair(0, 0) }), []);
    });
});

describe("allocateCollectedEmpties", () => {
    test("empties go to owners of delivered bottles, the rest belongs to the department", () => {
        const updates = [lot("a1", "f1", 0, 2), lot("a2", "f2", 0, 1)];
        assert.deepEqual(allocateCollectedEmpties({ updates, empties: pair(1, 5) }), [
            lot("a1", "f1", 0, 2),
            lot("a2", "f2", 0, 1),
            lot(DEPT, DEPT, 1, 2),
        ]);
    });

    test("fewer empties than delivered: FIFO over owners", () => {
        assert.deepEqual(allocateCollectedEmpties({ updates: [lot("a1", "f1", 0, 2), lot("a2", "f2", 0, 2)], empties: pair(0, 3) }), [
            lot("a1", "f1", 0, 2),
            lot("a2", "f2", 0, 1),
        ]);
    });
});

describe("planCourierExchange", () => {
    const market = (overrides = {}) => ({
        _id: "a2", franchisee: "f2", full: pair(0, 10), empty: pair(0, 0), foreignStock: [], ...overrides,
    });

    test("courier returns full and empty from A1 to A2: A2 now holds A1 bottles, queues shrink", () => {
        const plan = planCourierExchange({
            market: market(),
            courier: { bottleQueue: [lot("a1", "f1", 0, 3)], emptyQueue: [lot("a1", "f1", 0, 4)] },
            receiveFull: pair(0, 2),
            receiveEmpty: pair(0, 5),
            stockAfter: { full: pair(0, 12), empty: pair(0, 5) },
        });
        assert.deepEqual(plan.bottleQueue, [lot("a1", "f1", 0, 1)]);
        assert.deepEqual(plan.emptyQueue, []);
        assert.deepEqual(plan.foreignStock, [
            foreign("a1", "f1", pair(0, 2), pair(0, 4)),
            foreign(DEPT, DEPT, pair(0, 0), pair(0, 1)),
        ]);
    });

    test("bottles returned to their own market are not foreign", () => {
        const plan = planCourierExchange({
            market: market(),
            courier: { bottleQueue: [lot("a1", "f1", 0, 2), lot("a2", "f2", 0, 2)], emptyQueue: [] },
            receiveFull: pair(0, 2),
            stockAfter: { full: pair(0, 12), empty: pair(0, 0) },
        });
        assert.deepEqual(plan.bottleQueue, [lot("a1", "f1", 0, 2)]);
        assert.deepEqual(plan.foreignStock, []);
    });

    test("giving full to a courier: foreign bottles first, then own, appended to the queue", () => {
        const plan = planCourierExchange({
            market: market({ empty: pair(0, 1), foreignStock: [foreign("a1", "f1", pair(0, 3), pair(0, 1))] }),
            courier: { bottleQueue: [lot("a9", "f9", 0, 1)], emptyQueue: [] },
            giveFull: pair(0, 5),
            stockAfter: { full: pair(0, 5), empty: pair(0, 1) },
        });
        assert.deepEqual(plan.bottleQueue, [lot("a9", "f9", 0, 1), lot("a1", "f1", 0, 3), lot("a2", "f2", 0, 2)]);
        assert.deepEqual(plan.foreignStock, [foreign("a1", "f1", pair(0, 0), pair(0, 1))]);
    });

    test("result breakdown never exceeds the stock after the operation", () => {
        const plan = planCourierExchange({
            market: market({ foreignStock: [foreign("a1", "f1", pair(0, 8), pair(0, 0))] }),
            courier: { bottleQueue: [], emptyQueue: [] },
            stockAfter: { full: pair(0, 3), empty: pair(0, 0) },
        });
        assert.deepEqual(plan.foreignStock, [foreign("a1", "f1", pair(0, 3), pair(0, 0))]);
    });
});

describe("foreignHoldingsOf", () => {
    test("franchisee bottles in a foreign market, capped by the market stock", () => {
        const market = {
            full: pair(0, 2), empty: pair(1, 9),
            foreignStock: [foreign("a1", "f1", pair(0, 3), pair(0, 4)), foreign("a3", "f1", pair(0, 0), pair(1, 1)), foreign("a9", "f9", pair(0, 0), pair(0, 2))],
        };
        assert.deepEqual(foreignHoldingsOf(market, "f1"), { full: pair(0, 2), empty: pair(1, 5) });
    });
});

describe("summarizeFranchiseeLots", () => {
    test("sums only lots of the franchisee", () => {
        const sum = summarizeFranchiseeLots([lot("a1", "f1", 1, 2), lot("a2", "f2", 5, 5), lot("a3", "f1", 0, 3)], "f1");
        assert.deepEqual(sum, pair(1, 5));
    });
});

describe("parseQueueInput", () => {
    test("normalizes ids, department owner and drops empty rows", () => {
        const parsed = parseQueueInput([
            { aquaMarketId: VALID_ID, b12: "1", b19: 2 },
            { aquaMarketId: "", b12: 0, b19: 4 },
            { aquaMarketId: VALID_ID, b12: 0, b19: 0 },
        ]);
        assert.deepEqual(parsed, [
            { aquaMarketId: VALID_ID, b12: 1, b19: 2 },
            { aquaMarketId: null, b12: 0, b19: 4 },
        ]);
    });

    test("rejects bad ids, fractions, negatives and non-arrays", () => {
        assert.throws(() => parseQueueInput([{ aquaMarketId: "bad", b19: 1 }]), BottleLotsInputError);
        assert.throws(() => parseQueueInput([{ aquaMarketId: null, b19: 1.5 }]), BottleLotsInputError);
        assert.throws(() => parseQueueInput([{ aquaMarketId: null, b19: -1 }]), BottleLotsInputError);
        assert.throws(() => parseQueueInput("x"), BottleLotsInputError);
    });
});

describe("parseForeignStockInput", () => {
    test("full and empty pairs, merged by owner", () => {
        const parsed = parseForeignStockInput([
            { aquaMarketId: VALID_ID, full: { b19: 2 }, empty: { b19: 1 } },
            { aquaMarketId: VALID_ID, full: { b12: 1 }, empty: {} },
            { aquaMarketId: null, full: {}, empty: { b19: 3 } },
        ]);
        assert.deepEqual(parsed, [
            { aquaMarketId: VALID_ID, full: pair(1, 2), empty: pair(0, 1) },
            { aquaMarketId: null, full: pair(0, 0), empty: pair(0, 3) },
        ]);
    });
});
