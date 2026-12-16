import { describe, test, mock } from "node:test";
import assert from "node:assert/strict";
import {
    ClientPhonesError,
    clientHasPhone,
    findClientByAnyPhone,
    normalizeAdditionalPhones,
} from "../clientPhones.js";

describe("normalizeAdditionalPhones", () => {
    test("normalizes formats, drops duplicates and the primary number", () => {
        const result = normalizeAdditionalPhones(
            ["+7 (701) 111-22-33", "87011112233", "7011112244", "+7 700 000 00 00"],
            "+7 700 000-00-00"
        );

        assert.deepEqual(result, ["77011112233", "77011112244"]);
    });

    test("rejects an invalid number", () => {
        assert.throws(() => normalizeAdditionalPhones(["12345"], "77000000000"), ClientPhonesError);
    });

    test("rejects a non-array payload", () => {
        assert.throws(() => normalizeAdditionalPhones("77011112233", "77000000000"), ClientPhonesError);
    });

    test("accepts any number of additional phones", () => {
        const phones = Array.from({ length: 20 }, (_, i) => `770111122${String(i).padStart(2, "0")}`);

        assert.equal(normalizeAdditionalPhones(phones, "77000000000").length, 20);
    });

    test("accepts an empty list (removes all additional phones)", () => {
        assert.deepEqual(normalizeAdditionalPhones([], "77000000000"), []);
    });
});

describe("clientHasPhone", () => {
    const client = { phone: "+7 (700) 000-00-00", additionalPhones: ["77011112233"] };

    test("matches the primary phone in any format", () => {
        assert.equal(clientHasPhone(client, "77000000000"), true);
    });

    test("matches an additional phone", () => {
        assert.equal(clientHasPhone(client, "77011112233"), true);
    });

    test("does not match a number sharing only the suffix", () => {
        assert.equal(clientHasPhone(client, "79011112233"), false);
    });
});

describe("findClientByAnyPhone", () => {
    const createModel = (clients) => {
        const calls = [];
        return {
            calls,
            find(filter) {
                calls.push(filter);
                return { limit: async () => clients };
            },
        };
    };

    test("finds a client by an additional phone and searches both fields", async () => {
        const owner = { _id: "c1", phone: "77000000000", additionalPhones: ["77011112233"] };
        const model = createModel([owner]);

        const found = await findClientByAnyPhone(model, "+7 701 111 22 33");

        assert.equal(found, owner);
        assert.deepEqual(Object.keys(model.calls[0].$or[0]), ["phone"]);
        assert.deepEqual(Object.keys(model.calls[0].$or[1]), ["additionalPhones"]);
    });

    test("among duplicates prefers an active client over a deleted one", async () => {
        const deleted = { _id: "old", status: "deleted", phone: "77011112233", updatedAt: new Date("2026-12-01") };
        const active = { _id: "real", status: "active", phone: "77011112233", updatedAt: new Date("2026-01-01") };
        const warn = mock.method(console, "warn", () => {});

        const found = await findClientByAnyPhone(createModel([deleted, active]), "87011112233");

        assert.equal(found, active);
        assert.equal(warn.mock.callCount(), 1);
        warn.mock.restore();
    });

    test("among active duplicates prefers the main phone, then the recently updated record", async () => {
        const viaAdditional = { _id: "a", status: "active", phone: "77000000000", additionalPhones: ["77011112233"], updatedAt: new Date("2026-12-09") };
        const stale = { _id: "b", status: "active", phone: "77011112233", updatedAt: new Date("2026-01-01") };
        const fresh = { _id: "c", status: "active", phone: "+7 701 111 22 33", updatedAt: new Date("2026-12-01") };
        const warn = mock.method(console, "warn", () => {});

        const found = await findClientByAnyPhone(createModel([viaAdditional, stale, fresh]), "77011112233");

        assert.equal(found, fresh);
        warn.mock.restore();
    });

    test("excludes the given client from the lookup", async () => {
        const model = createModel([]);

        await findClientByAnyPhone(model, "77011112233", { excludeClientId: "c1" });

        assert.deepEqual(model.calls[0]._id, { $ne: "c1" });
    });

    test("returns null for an unparseable phone without querying", async () => {
        const model = createModel([]);

        assert.equal(await findClientByAnyPhone(model, "abc"), null);
        assert.equal(model.calls.length, 0);
    });
});
