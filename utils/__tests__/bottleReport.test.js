import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
    parseReportRange,
    franchiseeReportPipeline,
    aquaMarketReportPipeline,
    buildBottleReport,
} from "../bottleReport.js";

const isInputError = (error) => error.statusCode === 400;
const pair = (b12, b19) => ({ b12, b19 });
const ZERO = pair(0, 0);

describe("parseReportRange", () => {
    test("Almaty days become a UTC range", () => {
        const range = parseReportRange("2026-11-01", "2026-11-30");
        assert.equal(range.start.toISOString(), "2026-10-31T19:00:00.000Z");
        assert.equal(range.end.toISOString(), "2026-11-30T18:59:59.999Z");
    });

    test("missing, malformed or reversed dates are rejected", () => {
        assert.throws(() => parseReportRange(undefined, "2026-11-30"), isInputError);
        assert.throws(() => parseReportRange("2026-11-30", "2026-11-01"), isInputError);
        assert.throws(() => parseReportRange({ $gt: "" }, "2026-11-01"), isInputError);
    });

    test("ranges longer than a year are rejected", () => {
        assert.throws(() => parseReportRange("2024-01-01", "2026-01-01"), isInputError);
    });
});

describe("pipelines", () => {
    const range = { start: new Date("2026-11-01T00:00:00Z"), end: new Date("2026-11-30T00:00:00Z") };

    test("franchisee pipeline filters by period and franchisees and groups by franchisee", () => {
        const [match, group] = franchiseeReportPipeline(range, ["fr1"]);
        assert.deepEqual(match.$match, { createdAt: { $gte: range.start, $lte: range.end }, franchisee: { $in: ["fr1"] } });
        assert.equal(group.$group._id, "$franchisee");
        assert.ok(group.$group.totalGivenB19);
        assert.ok(group.$group.overLimitCount);
    });

    test("aquamarket pipeline filters by period and markets and groups by market", () => {
        const [match, group] = aquaMarketReportPipeline(range, ["am1"]);
        assert.deepEqual(match.$match.createdAt, { $gte: range.start, $lte: range.end });
        assert.deepEqual(match.$match.aquaMarket, { $in: ["am1"] });
        assert.ok(match.$match.actionType.$in.includes("realized"));
        assert.equal(group.$group._id, "$aquaMarket");
        assert.ok(group.$group.givingFull19);
        assert.ok(group.$group.pickupAmount);
    });
});

describe("buildBottleReport", () => {
    const franchisees = [
        { _id: "fr1", fullName: "Иванов", b12kol: 5, b19kol: -3, fullBottles: pair(0, 10), emptyBottles: pair(1, 2), defective: pair(0, 4), bottlesToCompensate: pair(0, 6) },
        { _id: "fr2", fullName: "Петров" },
    ];
    const aquaMarkets = [
        { _id: "am1", franchisee: "fr1", address: "ул. 1", full: pair(0, 7), empty: pair(0, 3), realized: pair(0, 40) },
    ];
    const franchiseeRows = [{
        _id: "fr1",
        totalGivenB12: 0, totalGivenB19: 50,
        totalReceivedB12: 0, totalReceivedB19: 30,
        totalDefectB12: 0, totalDefectB19: 2,
        totalAdjustmentB12: 0, totalAdjustmentB19: 10,
        totalCompensationB12: 0, totalCompensationB19: 3,
        overLimitCount: 1, overLimitB12: 0, overLimitB19: 8,
    }];
    const marketRows = [{
        _id: "am1",
        givingFull12: 0, givingFull19: 20, givingEmpty12: 0, givingEmpty19: 5,
        receivingFull12: 0, receivingFull19: 2, receivingEmpty12: 0, receivingEmpty19: 6,
        pickupFull12: 0, pickupFull19: 3, pickupEmpty12: 0, pickupEmpty19: 1, pickupAmount: 3900, pickupCount: 2,
        realizedFull12: 0, realizedFull19: 15,
        franchiseeFillFull12: 0, franchiseeFillFull19: 25,
        fillFull12: 0, fillFull19: 4,
        franchiseeEmptyPickupFull12: 0, franchiseeEmptyPickupFull19: 9,
        franchiseeFullPickupFull12: 1, franchiseeFullPickupFull19: 6,
        emptyShortfallFull12: 0, emptyShortfallFull19: 7,
    }];

    const report = buildBottleReport({ franchisees, aquaMarkets, franchiseeRows, marketRows });

    test("franchisee period numbers come from department history", () => {
        assert.deepEqual(report.franchisees[0].period, {
            given: pair(0, 50),
            received: pair(0, 30),
            defect: pair(0, 2),
            adjustment: pair(0, 10),
            compensation: pair(0, 3),
            overLimit: { count: 1, bottles: pair(0, 8) },
        });
    });

    test("franchisee current balances", () => {
        assert.deepEqual(report.franchisees[0].current, {
            limit: pair(5, -3),
            full: pair(0, 10),
            empty: pair(1, 2),
            defective: pair(0, 4),
            toCompensate: pair(0, 6),
        });
    });

    test("aquamarket period numbers are attached to their franchisee", () => {
        const [market] = report.franchisees[0].aquaMarkets;
        assert.equal(market.address, "ул. 1");
        assert.deepEqual(market.period, {
            givenToCouriers: pair(0, 20),
            emptiesFromCouriers: pair(0, 11),
            returnedFullByCouriers: pair(0, 2),
            realized: pair(0, 15),
            pickup: { full: pair(0, 3), empty: pair(0, 1), amount: 3900, count: 2 },
            filled: pair(0, 29),
            emptiesTakenByFranchisee: pair(0, 9),
            fullTakenByFranchisee: pair(1, 6),
            emptyShortfall: pair(0, 7),
        });
        assert.deepEqual(market.current, { full: pair(0, 7), empty: pair(0, 3), realizedTotal: pair(0, 40) });
    });

    test("franchisee without activity or markets is all zeros", () => {
        const fr2 = report.franchisees[1];
        assert.deepEqual(fr2.period.given, ZERO);
        assert.deepEqual(fr2.period.overLimit, { count: 0, bottles: ZERO });
        assert.deepEqual(fr2.current.limit, ZERO);
        assert.deepEqual(fr2.aquaMarkets, []);
        assert.deepEqual(fr2.aquaMarketTotals.realized, ZERO);
    });

    test("franchisee aquamarket totals and overall totals are summed", () => {
        assert.deepEqual(report.franchisees[0].aquaMarketTotals.realized, pair(0, 15));
        assert.deepEqual(report.totals.given, pair(0, 50));
        assert.deepEqual(report.totals.realized, pair(0, 15));
        assert.equal(report.totals.overLimitCount, 1);
        assert.equal(report.totals.pickupAmount, 3900);
        assert.deepEqual(report.franchisees[0].aquaMarketTotals.emptyShortfall, pair(0, 7));
        assert.deepEqual(report.totals.emptyShortfall, pair(0, 7));
        assert.deepEqual(report.totals.compensation, pair(0, 3));
        assert.deepEqual(report.totals.toCompensate, pair(0, 6));
    });
});
