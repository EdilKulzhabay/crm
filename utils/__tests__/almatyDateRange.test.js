import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { parseAlmatyDayRange } from "../almatyDateRange.js";

describe("parseAlmatyDayRange", () => {
    test("covers whole Almaty days (UTC+5)", () => {
        const range = parseAlmatyDayRange("2026-10-01", "2026-10-02");

        assert.equal(range.start.toISOString(), "2026-09-30T19:00:00.000Z");
        assert.equal(range.end.toISOString(), "2026-10-02T18:59:59.999Z");
    });

    test("rejects malformed or reversed dates", () => {
        assert.equal(parseAlmatyDayRange("2026-10", "2026-10-02"), null);
        assert.equal(parseAlmatyDayRange(undefined, "2026-10-02"), null);
        assert.equal(parseAlmatyDayRange("2026-10-05", "2026-10-02"), null);
        assert.equal(parseAlmatyDayRange("2026-13-40", "2026-13-41"), null);
    });
});

describe("clientsCreatedAtRange", async () => {
    const { clientsCreatedAtRange } = await import("../almatyDateRange.js");
    const now = new Date("2026-12-15T10:00:00.000Z");

    test("end day is included up to 23:59:59.999 Almaty", () => {
        const range = clientsCreatedAtRange("2026-12-01", "2026-12-15", now);
        assert.equal(range.$gte.toISOString(), "2026-11-30T19:00:00.000Z");
        assert.equal(range.$lte.toISOString(), "2026-12-15T18:59:59.999Z");
    });

    test("empty or partial dates fall back to defaults", () => {
        for (const [start, end] of [["", ""], [undefined, undefined], ["2026-1", "2026-12-1"]]) {
            const range = clientsCreatedAtRange(start, end, now);
            assert.equal(range.$gte.toISOString(), "2023-12-31T19:00:00.000Z");
            assert.equal(range.$lte, now);
        }
    });
});
