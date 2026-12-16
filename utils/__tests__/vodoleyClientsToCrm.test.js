import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
    VodoleyCrmImportError,
    importVodoleyClientsToCrm,
    mapVodoleyPaymentForm,
    planVodoleyPrepaid,
    toCrmClient,
} from "../vodoleyClientsToCrm.js";

const FRANCHISEE_ID = "65a000000000000000000001";
const PARTNER_ID = "65a000000000000000000002";

const row = (patch = {}) => ({
    vodoleyId: "CRM-1",
    contactName: "Контакт",
    name: "Наименование",
    kind: "person",
    phone: "+77001112233",
    extraPhones: ["+77001112233", "+77009998877"],
    email: "A@B.KZ",
    price19: 1500,
    paymentForm: "Наличные/QR",
    bin: "",
    legalDetails: "",
    prepaidBalance: 0,
    bottlesAtClient: 2,
    toClarify: [],
    otherNotes: [],
    addresses: [{ text: "ул. Тестовая, 1", lat: 43.2, lon: 76.9, landmark: "синие ворота", recipientName: "Анна", recipientPhone: "+77005554433" }],
    ...patch,
});

describe("planVodoleyPrepaid", () => {
    test("divides prepaid by price; remainder stays in tenge", () => {
        assert.deepEqual(planVodoleyPrepaid(4000, 1500), { paidBootlesFor19: 2, balance: 1000 });
        assert.deepEqual(planVodoleyPrepaid(546000, 1500), { paidBootlesFor19: 364, balance: 0 });
    });
    test("no price — whole amount to balance; no prepaid — nothing", () => {
        assert.deepEqual(planVodoleyPrepaid(3000, null), { paidBootlesFor19: 0, balance: 3000 });
        assert.deepEqual(planVodoleyPrepaid(0, 1500), { paidBootlesFor19: 0, balance: 0 });
        assert.deepEqual(planVodoleyPrepaid(-500, 1500), { paidBootlesFor19: 0, balance: 0 });
    });
});

describe("mapVodoleyPaymentForm", () => {
    test("paid bottles force coupons; known forms map to ours", () => {
        assert.deepEqual(mapVodoleyPaymentForm("Наличные/QR", true), { opForm: "coupon", paymentMethod: "coupon" });
        assert.deepEqual(mapVodoleyPaymentForm("Наличные/QR", false), { opForm: "fakt", paymentMethod: "fakt" });
        assert.deepEqual(mapVodoleyPaymentForm("Постоплата", false), { opForm: "postpay" });
        assert.deepEqual(mapVodoleyPaymentForm("", false), {});
    });
});

describe("toCrmClient", () => {
    test("company with prepaid gets bottles, coupons, source and partner without bonus", () => {
        const doc = toCrmClient(row({ kind: "company", prepaidBalance: 3000, paymentForm: "Талоны", bin: "123456789012" }), {
            franchiseeId: FRANCHISEE_ID,
            partnerId: PARTNER_ID,
        });
        assert.equal(doc.clientType, false);
        assert.equal(doc.paidBootlesFor19, 2);
        assert.equal(doc.balance, 0);
        assert.equal(doc.paymentMethod, "coupon");
        assert.equal(doc.bin, "123456789012");
        assert.equal(doc.referredByPartner, PARTNER_ID);
        assert.equal(doc.partnerSignupBonusPaid, true);
        assert.equal(doc.sourceCompany, "vodoley");
        assert.equal(doc.sourceExternalId, "CRM-1");
    });
    test("phones normalized, duplicates of main phone dropped, address details in notes", () => {
        const doc = toCrmClient(row(), { franchiseeId: FRANCHISEE_ID });
        assert.equal(doc.phone, "77001112233");
        assert.deepEqual(doc.additionalPhones, ["77009998877"]);
        assert.equal(doc.mail, "a@b.kz");
        assert.equal(doc.addresses[0].street, "ул. Тестовая, 1");
        assert.deepEqual(doc.addresses[0].point, { lat: 43.2, lon: 76.9 });
        assert.equal(doc.addresses[0].phone, "77005554433");
        assert.match(doc.notes, /Адрес 1: ориентир: синие ворота; получатель: Анна \+77005554433/);
        assert.equal(doc.referredByPartner, null);
        assert.equal(doc.clientBottleCount, 2);
    });
});

function fakeRepo({ imported = [], failOn = null } = {}) {
    const created = [];
    const logs = [];
    return {
        created,
        logs,
        findFranchisee: async (id) => (id === FRANCHISEE_ID ? { fullName: "Франчайзи" } : null),
        findPartner: async (id) => (id === PARTNER_ID ? { userName: "Партнёр" } : null),
        findImportedIds: async () => new Set(imported),
        createClient: async (doc) => {
            if (failOn === doc.sourceExternalId) throw Object.assign(new Error("dup"), { code: 11000 });
            const saved = { ...doc, _id: `id-${created.length}` };
            created.push(saved);
            return saved;
        },
        insertLogs: async (items) => logs.push(...items),
    };
}

describe("importVodoleyClientsToCrm", () => {
    const options = { franchiseeId: FRANCHISEE_ID, partnerId: PARTNER_ID, changedBy: "Админ" };

    test("requires an active franchisee and a valid partner before writing", async () => {
        const repo = fakeRepo();
        await assert.rejects(importVodoleyClientsToCrm([row()], { ...options, franchiseeId: "" }, repo), VodoleyCrmImportError);
        await assert.rejects(
            importVodoleyClientsToCrm([row()], { ...options, partnerId: "65a0000000000000000000ff" }, repo),
            /Партнёр не найден/
        );
        assert.equal(repo.created.length, 0);
    });

    test("skips already imported and concurrent duplicates; logs prepaid credit", async () => {
        const repo = fakeRepo({ imported: ["CRM-1"], failOn: "CRM-3" });
        const result = await importVodoleyClientsToCrm(
            [row(), row({ vodoleyId: "CRM-2", prepaidBalance: 4000 }), row({ vodoleyId: "CRM-3" })],
            options,
            repo
        );
        assert.deepEqual(result, { created: 1, alreadyImported: 2, paidBottles: 2, balance: 1000, errors: [] });
        assert.deepEqual(
            repo.logs.map((l) => [l.field, l.newValue, l.changedBy]),
            [["paidBootlesFor19", 2, "Админ"], ["balance", 1000, "Админ"]]
        );
    });
});
