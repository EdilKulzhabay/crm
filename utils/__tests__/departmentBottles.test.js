import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
    BottleInputError,
    OPERATIONS,
    parseBottleCounts,
    parseAdjustmentCounts,
    parseLimitCounts,
    limitChange,
    expectedLimitGuard,
    parseComment,
    operationForDepartment,
    franchiseeDeltaFor,
    franchiseeGuardFor,
    invertDelta,
    isOverLimit,
    deletableOperationsFor,
    historyStatusFilter,
    tookAwayTotalsGroup,
    departmentTotalsGroup,
} from "../departmentBottles.js";

describe("parseBottleCounts", () => {
    test("accepts non-negative integers and numeric strings", () => {
        assert.deepEqual(parseBottleCounts({ b12kol: "3", b19kol: 10 }), { b12kol: 3, b19kol: 10 });
    });

    test("treats missing and empty values as zero", () => {
        assert.deepEqual(parseBottleCounts({ b19kol: 5 }), { b12kol: 0, b19kol: 5 });
        assert.deepEqual(parseBottleCounts({ b12kol: "", b19kol: 1 }), { b12kol: 0, b19kol: 1 });
    });

    test("rejects negative, fractional and non-numeric counts", () => {
        for (const bad of [-1, 1.5, "abc", "1e3x", Infinity]) {
            assert.throws(() => parseBottleCounts({ b12kol: bad, b19kol: 1 }), BottleInputError);
        }
    });

    test("rejects an operation without bottles", () => {
        assert.throws(() => parseBottleCounts({ b12kol: 0, b19kol: 0 }), BottleInputError);
        assert.throws(() => parseBottleCounts(undefined), BottleInputError);
    });

    test("rejects counts above the sanity limit", () => {
        assert.throws(() => parseBottleCounts({ b12kol: 0, b19kol: 100001 }), BottleInputError);
    });
});

describe("parseAdjustmentCounts", () => {
    test("accepts signed integers", () => {
        assert.deepEqual(parseAdjustmentCounts({ b12kol: "-5", b19kol: 20 }), { b12kol: -5, b19kol: 20 });
    });

    test("rejects a zero adjustment and garbage", () => {
        assert.throws(() => parseAdjustmentCounts({ b12kol: 0, b19kol: "" }), BottleInputError);
        assert.throws(() => parseAdjustmentCounts({ b12kol: "1.5" }), BottleInputError);
        assert.throws(() => parseAdjustmentCounts({ b19kol: -100001 }), BottleInputError);
    });
});

describe("parseComment", () => {
    test("trims and requires a reason", () => {
        assert.equal(parseComment("  продажи курьеров за ноябрь "), "продажи курьеров за ноябрь");
        assert.throws(() => parseComment("  "), BottleInputError);
        assert.throws(() => parseComment(undefined), BottleInputError);
    });

    test("rejects an overly long reason", () => {
        assert.throws(() => parseComment("x".repeat(501)), BottleInputError);
    });
});

describe("operationForDepartment", () => {
    test("receiving employee receives, others give", () => {
        assert.equal(operationForDepartment({ receiving: true }), OPERATIONS.receive);
        assert.equal(operationForDepartment({ receiving: false }), OPERATIONS.give);
        assert.equal(operationForDepartment({}), OPERATIONS.give);
    });
});

describe("franchiseeDeltaFor", () => {
    const counts = { b12kol: 2, b19kol: 50 };

    test("give lowers the limit and adds full bottles", () => {
        assert.deepEqual(franchiseeDeltaFor(OPERATIONS.give, counts), {
            b12kol: -2, b19kol: -50, "fullBottles.b12": 2, "fullBottles.b19": 50,
        });
    });

    test("receive raises the limit and removes empties", () => {
        assert.deepEqual(franchiseeDeltaFor(OPERATIONS.receive, counts), {
            b12kol: 2, b19kol: 50, "emptyBottles.b12": -2, "emptyBottles.b19": -50,
        });
    });

    test("defect lowers the limit, removes empties and counts the defect", () => {
        assert.deepEqual(franchiseeDeltaFor(OPERATIONS.defect, counts), {
            b12kol: -2, b19kol: -50,
            "emptyBottles.b12": -2, "emptyBottles.b19": -50,
            "defective.b12": 2, "defective.b19": 50,
        });
    });

    test("adjustment changes only the limit, with its sign", () => {
        assert.deepEqual(franchiseeDeltaFor(OPERATIONS.adjustment, { b12kol: -3, b19kol: 20 }), { b12kol: -3, b19kol: 20 });
    });

    test("compensation raises the limit and pays off bottles to compensate", () => {
        assert.deepEqual(franchiseeDeltaFor(OPERATIONS.compensation, counts), {
            b12kol: 2, b19kol: 50, "bottlesToCompensate.b12": -2, "bottlesToCompensate.b19": -50,
        });
    });

    test("rejects an unknown operation", () => {
        assert.throws(() => franchiseeDeltaFor("steal", counts), /Неизвестная операция/);
    });
});

describe("franchiseeGuardFor", () => {
    test("compensation requires enough accumulated bottles for each size taken", () => {
        assert.deepEqual(franchiseeGuardFor(OPERATIONS.compensation, { b12kol: 0, b19kol: 3 }), {
            "bottlesToCompensate.b19": { $gte: 3 },
        });
    });

    test("other operations have no guard (give may go over the limit)", () => {
        assert.deepEqual(franchiseeGuardFor(OPERATIONS.give, { b12kol: 1, b19kol: 3 }), {});
    });
});

describe("invertDelta", () => {
    test("every operation followed by its inverse sums to zero", () => {
        for (const operation of Object.values(OPERATIONS)) {
            const delta = franchiseeDeltaFor(operation, { b12kol: 3, b19kol: 4 });
            const inverse = invertDelta(delta);
            for (const key of Object.keys(delta)) {
                assert.equal(delta[key] + inverse[key], 0, `${operation}.${key}`);
            }
        }
    });

    test("reverting a receive restores emptyBottles, not fullBottles", () => {
        // Регрессия: удаление приёмки пустых правило fullBottles вместо emptyBottles
        const inverse = invertDelta(franchiseeDeltaFor(OPERATIONS.receive, { b12kol: 1, b19kol: 7 }));
        assert.deepEqual(inverse, { b12kol: -1, b19kol: -7, "emptyBottles.b12": 1, "emptyBottles.b19": 7 });
    });
});

describe("isOverLimit", () => {
    test("flags a give that pushed a limit below zero", () => {
        assert.equal(isOverLimit(OPERATIONS.give, { b12kol: 0, b19kol: 60 }, { b12kol: 0, b19kol: -10 }), true);
    });

    test("ignores sizes that were not given", () => {
        assert.equal(isOverLimit(OPERATIONS.give, { b12kol: 0, b19kol: 5 }, { b12kol: -3, b19kol: 0 }), false);
    });

    test("never flags other operations", () => {
        assert.equal(isOverLimit(OPERATIONS.defect, { b12kol: 0, b19kol: 5 }, { b12kol: 0, b19kol: -5 }), false);
        assert.equal(isOverLimit(OPERATIONS.adjustment, { b12kol: 0, b19kol: -5 }, { b12kol: 0, b19kol: -5 }), false);
    });
});

describe("deletableOperationsFor", () => {
    test("superadmin (no department) may delete everything", () => {
        assert.equal(deletableOperationsFor(undefined), null);
    });

    test("receiving employee deletes receipts and defects, giving employee only gives", () => {
        assert.deepEqual(deletableOperationsFor({ receiving: true }), [OPERATIONS.receive, OPERATIONS.defect]);
        assert.deepEqual(deletableOperationsFor({ receiving: false }), [OPERATIONS.give]);
    });
});

describe("historyStatusFilter", () => {
    test("maps CRM statuses to operations", () => {
        assert.deepEqual(historyStatusFilter("all"), {});
        assert.deepEqual(historyStatusFilter("receiving"), { operation: OPERATIONS.receive });
        assert.deepEqual(historyStatusFilter("giving"), { operation: OPERATIONS.give });
        assert.deepEqual(historyStatusFilter("defect"), { operation: OPERATIONS.defect });
        assert.deepEqual(historyStatusFilter("adjustment"), { operation: OPERATIONS.adjustment });
    });

    test("rejects an unknown status instead of silently showing everything", () => {
        assert.throws(() => historyStatusFilter("hacked"), BottleInputError);
    });
});

describe("aggregation groups", () => {
    test("tookAwayTotalsGroup sums only give operations", () => {
        assert.deepEqual(tookAwayTotalsGroup().totalTookAwayB19, {
            $sum: { $cond: [{ $eq: ["$operation", "give"] }, { $ifNull: ["$data.b19kol", 0] }, 0] },
        });
    });

    test("departmentTotalsGroup has a total per operation and size", () => {
        assert.deepEqual(Object.keys(departmentTotalsGroup()), [
            "totalGivenB12", "totalGivenB19",
            "totalReceivedB12", "totalReceivedB19",
            "totalDefectB12", "totalDefectB19",
            "totalAdjustmentB12", "totalAdjustmentB19",
            "totalCompensationB12", "totalCompensationB19",
        ]);
    });
});

describe("parseLimitCounts", () => {
    test("absolute limit: integers, zero and negative allowed, empty is zero", () => {
        assert.deepEqual(parseLimitCounts({ b12kol: "0", b19kol: -4 }, "Лимит"), { b12kol: 0, b19kol: -4 });
        assert.deepEqual(parseLimitCounts({ b19kol: "" }, "Лимит"), { b12kol: 0, b19kol: 0 });
    });

    test("rejects fractions, text, huge numbers and non-objects", () => {
        assert.throws(() => parseLimitCounts({ b12kol: 1.5 }, "Лимит"), BottleInputError);
        assert.throws(() => parseLimitCounts({ b19kol: "abc" }, "Лимит"), BottleInputError);
        assert.throws(() => parseLimitCounts({ b19kol: 100001 }, "Лимит"), BottleInputError);
        assert.throws(() => parseLimitCounts("5", "Лимит"), BottleInputError);
    });
});

describe("limitChange", () => {
    test("delta is target minus the value the user saw, with an auto comment", () => {
        const change = limitChange({ expected: { b12kol: 0, b19kol: 10 }, target: { b12kol: 0, b19kol: 25 } });
        assert.deepEqual(change.counts, { b12kol: 0, b19kol: 15 });
        assert.equal(change.comment, "Установлено вручную: 18,9 л 10 → 25");
    });

    test("both sizes changed are listed in the comment", () => {
        const change = limitChange({ expected: { b12kol: 3, b19kol: 10 }, target: { b12kol: 0, b19kol: 8 } });
        assert.deepEqual(change.counts, { b12kol: -3, b19kol: -2 });
        assert.equal(change.comment, "Установлено вручную: 12,5 л 3 → 0, 18,9 л 10 → 8");
    });

    test("no change is rejected", () => {
        assert.throws(
            () => limitChange({ expected: { b12kol: 1, b19kol: 2 }, target: { b12kol: 1, b19kol: 2 } }),
            /не изменил/,
        );
    });
});

describe("expectedLimitGuard", () => {
    test("exact match; zero also matches a missing field (old franchisees)", () => {
        assert.deepEqual(expectedLimitGuard({ b12kol: 0, b19kol: -3 }), { b12kol: { $in: [0, null] }, b19kol: -3 });
    });
});
