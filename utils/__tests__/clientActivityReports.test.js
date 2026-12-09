import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { buildLapsedClientRows, loadLapsedClients } from "../lapsedClientsReport.js";
import { buildAuthSummary, parseAuthEventsQuery, recordClientAuthEvent, toAuthEventRow } from "../clientAuthEvents.js";
import { clientRhythm } from "../partnerClientActivity.js";

const TODAY = "2026-12-09";

describe("buildLapsedClientRows", () => {
    test("returns only lapsed clients, most recently lapsed first", () => {
        const rhythms = new Map([
            ["a", clientRhythm(["2026-11-01", "2026-11-04", "2026-11-07"], TODAY)], // 3 дня, пропал давно
            ["b", clientRhythm(["2026-11-20", "2026-11-27", "2026-12-01"], TODAY)], // ~6 дней, прошло 8
            ["c", clientRhythm(["2026-12-01", "2026-12-04", "2026-12-07"], TODAY)], // в ритме
            ["d", clientRhythm(["2026-11-01", "2026-11-04", "2026-11-07"], TODAY, true)], // заказ в работе
        ]);
        const clients = ["a", "b", "c", "d"].map((id) => ({ _id: id, userName: `u-${id}`, fullName: `f-${id}`, phone: `7700${id}` }));

        const rows = buildLapsedClientRows(rhythms, clients);

        assert.deepEqual(rows.map((row) => row._id), ["b", "a"]);
        assert.deepEqual(rows[0], {
            _id: "b",
            userName: "u-b",
            fullName: "f-b",
            phone: "7700b",
            intervalDays: 6,
            rhythmDays: ["2026-12-01", "2026-11-27", "2026-11-20"],
            lastOrderDay: "2026-12-01",
            daysSinceLast: 8,
        });
    });

    test("skips clients with fewer than three deliveries (no rhythm yet)", () => {
        const rhythms = new Map([["a", clientRhythm(["2026-01-01"], TODAY)]]);
        assert.deepEqual(buildLapsedClientRows(rhythms, [{ _id: "a" }]), []);
    });
});

describe("loadLapsedClients", () => {
    test("loads client documents only for lapsed ids", async () => {
        const requested = [];
        const rows = await loadLapsedClients({
            today: () => TODAY,
            loadRhythms: async () =>
                new Map([
                    ["a", clientRhythm(["2026-11-01", "2026-11-04", "2026-11-07"], TODAY)],
                    ["c", clientRhythm(["2026-12-01", "2026-12-04", "2026-12-07"], TODAY)],
                ]),
            loadClients: async (ids) => {
                requested.push(...ids);
                return [{ _id: "a", userName: "A" }];
            },
        });

        assert.deepEqual(requested, ["a"]);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].userName, "A");
    });

    test("does not query clients when nobody lapsed", async () => {
        const rows = await loadLapsedClients({
            today: () => TODAY,
            loadRhythms: async () => new Map(),
            loadClients: async () => assert.fail("must not be called"),
        });
        assert.deepEqual(rows, []);
    });
});

describe("parseAuthEventsQuery", () => {
    test("accepts a valid period and defaults type/page", () => {
        const query = parseAuthEventsQuery({ startDate: "2026-12-01", endDate: "2026-12-09" });
        assert.equal(query.ok, true);
        assert.equal(query.type, null);
        assert.equal(query.page, 1);
        assert.equal(query.range.start.toISOString(), "2026-11-30T19:00:00.000Z");
    });

    test("rejects bad dates, too long period and unknown type", () => {
        assert.equal(parseAuthEventsQuery({ startDate: "x", endDate: "2026-12-09" }).ok, false);
        assert.equal(parseAuthEventsQuery({ startDate: "2024-01-01", endDate: "2026-12-09" }).ok, false);
        assert.equal(parseAuthEventsQuery({ startDate: "2026-12-01", endDate: "2026-12-09", type: "$ne" }).ok, false);
    });

    test("normalizes type and page", () => {
        const query = parseAuthEventsQuery({ startDate: "2026-12-01", endDate: "2026-12-09", type: "login", page: "3" });
        assert.equal(query.type, "login");
        assert.equal(query.page, 3);
        assert.equal(parseAuthEventsQuery({ startDate: "2026-12-01", endDate: "2026-12-09", type: "all", page: "-1" }).page, 1);
    });
});

describe("buildAuthSummary", () => {
    test("maps aggregate rows to counts", () => {
        assert.deepEqual(
            buildAuthSummary([
                { _id: "register", count: 4, uniqueClients: 4 },
                { _id: "login", count: 10, uniqueClients: 7 },
            ]),
            { registrations: 4, logins: 10, uniqueLoginClients: 7 }
        );
        assert.deepEqual(buildAuthSummary([]), { registrations: 0, logins: 0, uniqueLoginClients: 0 });
    });
});

describe("toAuthEventRow", () => {
    test("keeps the phone used for login and current client names", () => {
        const row = toAuthEventRow({
            _id: "e1",
            type: "login",
            method: "otp",
            createdAt: "2026-12-09T05:00:00.000Z",
            phone: "77001112233",
            client: { _id: "c1", userName: "Айгуль", fullName: "ТОО Вода" },
        });
        assert.equal(row.clientId, "c1");
        assert.equal(row.phone, "77001112233");
        assert.equal(row.userName, "Айгуль");
    });

    test("handles a deleted client", () => {
        const row = toAuthEventRow({ _id: "e1", type: "register", method: "otp", client: null });
        assert.equal(row.clientId, null);
        assert.equal(row.fullName, "");
    });
});

describe("recordClientAuthEvent", () => {
    test("never throws when the write fails", async () => {
        const originalError = console.error;
        console.error = () => {};
        try {
            await recordClientAuthEvent(
                { clientId: "c1", type: "login", method: "otp", phone: "77001112233" },
                { create: async () => { throw new Error("db down"); } }
            );
        } finally {
            console.error = originalError;
        }
    });

    test("stores empty phone/mail as null", async () => {
        let saved;
        await recordClientAuthEvent({ clientId: "c1", type: "login", method: "password", mail: "a@b.kz" }, { create: async (doc) => { saved = doc; } });
        assert.deepEqual(saved, { client: "c1", type: "login", method: "password", phone: null, mail: "a@b.kz" });
    });
});
