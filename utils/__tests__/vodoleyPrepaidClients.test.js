import test from "node:test";
import assert from "node:assert/strict";
import {
    PREPAID_EXPORT_LIMIT,
    formatClientAddress,
    loadVodoleyPrepaidClients,
    summarizePrepaidRows,
    toPrepaidClientRow,
    vodoleyPrepaidFilter,
} from "../vodoleyPrepaidClients.js";

test("vodoleyPrepaidFilter: only vodoley clients with paid bottles of any volume", () => {
    assert.deepEqual(vodoleyPrepaidFilter(), {
        sourceCompany: "vodoley",
        $or: [{ paidBootlesFor19: { $gt: 0 } }, { paidBootlesFor12: { $gt: 0 } }],
    });
});

test("formatClientAddress: joins filled parts, empty for missing address", () => {
    assert.equal(formatClientAddress({ street: "Абая 1", floor: "3", apartment: "12" }), "Абая 1, этаж 3, кв./офис 12");
    assert.equal(formatClientAddress(undefined), "");
});

test("toPrepaidClientRow: exposes only report fields and resolves franchisee name", () => {
    const row = toPrepaidClientRow(
        {
            _id: "c1",
            sourceExternalId: "CRM-7",
            fullName: "ТОО Ромашка",
            phone: "+77001112233",
            clientType: false,
            paidBootlesFor19: 12,
            paidBootlesFor12: null,
            balance: 500,
            franchisee: "f1",
            password: "hash",
            refreshSessions: [{ token: "secret" }],
            addresses: [{ street: "Абая 1" }, { street: "Сатпаева 2" }],
        },
        new Map([["f1", "Франчайзи Алматы"]])
    );
    assert.equal(row.vodoleyId, "CRM-7");
    assert.equal(row.isCompany, true);
    assert.equal(row.paidBootlesFor19, 12);
    assert.equal(row.paidBootlesFor12, 0);
    assert.equal(row.franchisee, "Франчайзи Алматы");
    assert.equal(row.address, "Абая 1");
    assert.equal(row.addressesCount, 2);
    assert.equal("password" in row, false);
    assert.equal("refreshSessions" in row, false);
});

test("summarizePrepaidRows: totals bottles per volume", () => {
    assert.deepEqual(
        summarizePrepaidRows([
            { paidBootlesFor19: 5, paidBootlesFor12: 0 },
            { paidBootlesFor19: 2, paidBootlesFor12: 3 },
        ]),
        { clients: 2, bottles19: 7, bottles12: 3 }
    );
});

/** Цепочка find().select().sort().limit().lean() как у mongoose */
function fakeModel(docs, calls) {
    return {
        find(filter) {
            calls.push(filter);
            const chain = {
                select: () => chain,
                sort: () => chain,
                limit: (n) => {
                    chain.limited = n;
                    return chain;
                },
                lean: async () => docs.slice(0, chain.limited ?? docs.length),
            };
            return chain;
        },
    };
}

test("loadVodoleyPrepaidClients: one franchisee query for all rows", async () => {
    const clientCalls = [];
    const userCalls = [];
    const result = await loadVodoleyPrepaidClients({
        ClientModel: fakeModel(
            [
                { _id: "a", paidBootlesFor19: 3, franchisee: "f1" },
                { _id: "b", paidBootlesFor19: 1, franchisee: "f1" },
            ],
            clientCalls
        ),
        UserModel: fakeModel([{ _id: "f1", fullName: "Франчайзи" }], userCalls),
    });
    assert.equal(userCalls.length, 1);
    assert.deepEqual(userCalls[0], { _id: { $in: ["f1"] } });
    assert.equal(result.rows[0].franchisee, "Франчайзи");
    assert.deepEqual(result.summary, { clients: 2, bottles19: 4, bottles12: 0 });
    assert.equal(result.truncated, false);
});

test("loadVodoleyPrepaidClients: flags truncation above the export limit", async () => {
    const docs = Array.from({ length: PREPAID_EXPORT_LIMIT + 1 }, (_, i) => ({ _id: String(i), paidBootlesFor19: 1 }));
    const result = await loadVodoleyPrepaidClients({
        ClientModel: fakeModel(docs, []),
        UserModel: fakeModel([], []),
    });
    assert.equal(result.truncated, true);
    assert.equal(result.rows.length, PREPAID_EXPORT_LIMIT);
});
