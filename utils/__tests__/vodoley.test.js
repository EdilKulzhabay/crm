import { describe, test } from "node:test";
import assert from "node:assert/strict";
import XLSX from "xlsx";
import { VodoleyApiError, createVodoleyApi } from "../vodoleyApi.js";
import { createVodoleyOrdersSync, latestBySeq, mapVodoleyOrder, parseVodoleyOrdersQuery } from "../vodoleyOrdersSync.js";
import {
    VodoleyImportError,
    parseAddressNote,
    parseClientNote,
    parseClientRow,
    parseClientsWorkbook,
    parseRecipient,
    toIsoDay,
} from "../vodoleyClientsImport.js";

const silentLogger = { error() {} };

const sampleOrder = (overrides = {}) => ({
    seq: 1,
    test: true,
    order_no: 9000001,
    status: "new",
    status_name: "Новый",
    created_at: "2026-12-15T10:01:00+05:00",
    delivery_date: "2026-12-16",
    source: "whatsapp",
    window: { from: "09:00", to: "18:00" },
    client: { id: "CRM-900001", aqua_ids: ["AQUA-900101"], kind: "person", name: "ТЕСТ — НЕ ВОЗИТЬ" },
    phone: "+77000000001",
    recipient: null,
    address: { text: "г. Алматы, мкр. Пробный, 1, кв. 15", gate_code: "", needs_pass: false, lat: 43.238, lon: 76.889 },
    items: [{ code: "water19", name: "Вода 18,9 л", price: 1500, qty: 2, sum: 3000 }],
    total: 3000,
    payment: { method: "cash", collect_money: 3000, collect_coupons: 0, label: "наличные 3 000 ₸" },
    empties: 2,
    comment: "ТЕСТ",
    ...overrides,
});

describe("vodoleyApi", () => {
    const okResponse = (body) => ({ status: 200, json: async () => body, headers: new Headers() });

    test("sends Bearer key in header and after in query", async () => {
        const calls = [];
        const api = createVodoleyApi({
            env: { VODOLEY_API_KEY: "secret" },
            fetchImpl: async (url, init) => {
                calls.push({ url, init });
                return okResponse({ mode: "test", orders: [], next_after: 0 });
            },
        });
        await api.fetchOrders(6);
        assert.equal(calls[0].url, "https://crm.vodoley.kz/api/partner/v1/orders?after=6");
        assert.equal(calls[0].init.headers.Authorization, "Bearer secret");
        assert.equal(calls[0].init.method, "GET");
        assert.doesNotMatch(calls[0].url, /secret/);
    });

    test("fails without key and never calls the network", async () => {
        let called = false;
        const api = createVodoleyApi({ env: {}, fetchImpl: async () => { called = true; } });
        await assert.rejects(api.fetchOrders(0), (e) => e instanceof VodoleyApiError && e.code === "NOT_CONFIGURED");
        assert.equal(called, false);
    });

    test("maps 409 with last_seq and 429 with Retry-After", async () => {
        const conflict = createVodoleyApi({
            env: { VODOLEY_API_KEY: "k" },
            fetchImpl: async () => ({ status: 409, json: async () => ({ last_seq: 6 }), headers: new Headers() }),
        });
        await assert.rejects(conflict.fetchOrders(10), (e) => e.code === "AFTER_TOO_BIG" && e.lastSeq === 6);

        const limited = createVodoleyApi({
            env: { VODOLEY_API_KEY: "k" },
            fetchImpl: async () => ({ status: 429, json: async () => null, headers: new Headers({ "Retry-After": "25" }) }),
        });
        await assert.rejects(limited.fetchOrders(0), (e) => e.code === "RATE_LIMITED" && e.retryAfterSec === 25);
    });

    test("rejects 200 with malformed body", async () => {
        const api = createVodoleyApi({ env: { VODOLEY_API_KEY: "k" }, fetchImpl: async () => okResponse({ orders: [] }) });
        await assert.rejects(api.fetchOrders(0), (e) => e.code === "BAD_RESPONSE");
    });
});

describe("mapVodoleyOrder / latestBySeq", () => {
    test("maps snake_case fields", () => {
        const doc = mapVodoleyOrder(sampleOrder());
        assert.equal(doc.orderNo, 9000001);
        assert.equal(doc.deliveryDate, "2026-12-16");
        assert.equal(doc.client.id, "CRM-900001");
        assert.equal(doc.payment.collectMoney, 3000);
        assert.equal(doc.address.lat, 43.238);
        assert.equal(doc.test, true);
    });

    test("keeps only the newest version of an order within one response", () => {
        const docs = [sampleOrder({ seq: 3, status: "accepted" }), sampleOrder({ seq: 5, status: "delivered" })].map(mapVodoleyOrder);
        const result = latestBySeq(docs);
        assert.equal(result.length, 1);
        assert.equal(result[0].status, "delivered");
    });

    test("orders list hides test orders by default and validates date", () => {
        assert.deepEqual(parseVodoleyOrdersQuery({}).filter, { test: { $ne: true } });
        assert.deepEqual(parseVodoleyOrdersQuery({ includeTest: true, deliveryDate: "2026-12-16" }).filter, {
            deliveryDate: "2026-12-16",
        });
        assert.equal(parseVodoleyOrdersQuery({ deliveryDate: "16.12.2026" }).ok, false);
    });
});

describe("createVodoleyOrdersSync", () => {
    const createRepo = (state = {}) => {
        const repo = {
            state: { nextAfter: 0, lockedUntil: null, nextAllowedAt: null, ...state },
            saved: [],
            events: [],
            async acquireLock(now) {
                if (repo.state.lockedUntil && repo.state.lockedUntil > now) return null;
                repo.state.lockedUntil = new Date(now.getTime() + 60000);
                return { ...repo.state };
            },
            async finish(patch) {
                repo.events.push("finish");
                Object.assign(repo.state, patch, { lockedUntil: null });
            },
            async upsertOrders(docs) {
                repo.events.push("upsert");
                repo.saved.push(...docs);
                return { upserted: docs.length, modified: 0 };
            },
        };
        return repo;
    };
    const NOW = new Date("2026-12-15T12:00:00Z");

    test("saves orders before next_after and reports hasMore", async () => {
        const repo = createRepo({ nextAfter: 0 });
        const afters = [];
        const sync = createVodoleyOrdersSync({
            repo,
            now: () => NOW,
            logger: silentLogger,
            api: {
                async fetchOrders(after) {
                    afters.push(after);
                    return { mode: "test", orders: [sampleOrder(), sampleOrder({ seq: 2, order_no: 9000002 })], next_after: 6 };
                },
            },
        });
        const result = await sync();
        assert.equal(result.ok, true);
        assert.equal(result.received, 2);
        assert.equal(result.hasMore, false);
        assert.deepEqual(afters, [0]);
        assert.deepEqual(repo.events, ["upsert", "finish"]);
        assert.equal(repo.state.nextAfter, 6);
        assert.equal(repo.state.mode, "test");
        assert.equal(repo.state.nextAllowedAt.getTime(), NOW.getTime() + 10000);
    });

    test("refuses a second request within 10 seconds without calling Vodoley", async () => {
        const repo = createRepo({ nextAllowedAt: new Date(NOW.getTime() + 4000) });
        let called = false;
        const sync = createVodoleyOrdersSync({ repo, now: () => NOW, api: { async fetchOrders() { called = true; } } });
        const result = await sync();
        assert.equal(result.code, "TOO_SOON");
        assert.equal(result.waitSec, 4);
        assert.equal(called, false);
        assert.equal(repo.state.lockedUntil, null);
    });

    test("refuses while another request holds the lock", async () => {
        const repo = createRepo({ lockedUntil: new Date(NOW.getTime() + 30000) });
        const sync = createVodoleyOrdersSync({ repo, now: () => NOW, api: { async fetchOrders() { throw new Error("no"); } } });
        assert.equal((await sync()).code, "BUSY");
    });

    test("on 429 keeps next_after and waits Retry-After", async () => {
        const repo = createRepo({ nextAfter: 6 });
        const sync = createVodoleyOrdersSync({
            repo,
            now: () => NOW,
            api: {
                async fetchOrders() {
                    throw new VodoleyApiError("RATE_LIMITED", "slow down", { retryAfterSec: 30 });
                },
            },
        });
        const result = await sync();
        assert.equal(result.ok, false);
        assert.equal(result.code, "RATE_LIMITED");
        assert.equal(repo.state.nextAfter, 6);
        assert.equal(repo.state.nextAllowedAt.getTime(), NOW.getTime() + 30000);
        assert.equal(repo.state.lastError, "slow down");
        assert.equal(repo.saved.length, 0);
    });

    test("unexpected storage error keeps next_after so orders are re-fetched", async () => {
        const repo = createRepo({ nextAfter: 0 });
        repo.upsertOrders = async () => { throw new Error("db down"); };
        const sync = createVodoleyOrdersSync({
            repo,
            now: () => NOW,
            logger: silentLogger,
            api: { async fetchOrders() { return { mode: "test", orders: [sampleOrder()], next_after: 6 }; } },
        });
        const result = await sync();
        assert.equal(result.code, "INTERNAL");
        assert.equal(repo.state.nextAfter, 0);
    });
});

describe("vodoley client notes", () => {
    test("recipient with and without name", () => {
        assert.deepEqual(parseRecipient("Евгения +7 701 234 56 78"), { name: "Евгения", phone: "+77012345678" });
        assert.deepEqual(parseRecipient("Имя не указано +77012345678"), { name: "", phone: "+77012345678" });
        assert.deepEqual(parseRecipient("Simba Auto"), { name: "Simba Auto", phone: "" });
    });

    test("address note splits landmark, recipient, intercom, gate and pass", () => {
        assert.deepEqual(parseAddressNote("ориентир: Цокольный этаж, магазин Limiko, получатель: Ольга +77011112233, нужен пропуск (с 9-00)"), {
            landmark: "Цокольный этаж, магазин Limiko",
            recipientName: "Ольга",
            recipientPhone: "+77011112233",
            needsPass: true,
            passHours: "с 9-00",
        });
        assert.deepEqual(parseAddressNote("домофон #4230, калитка/ворота 0890#"), { intercom: "#4230", gateCode: "0890#" });
        assert.equal(parseAddressNote("ориентир: Нужен пропуск ТРЦ").needsPass, undefined);
        assert.equal(parseAddressNote("что-то непонятное"), null);
    });

    test("client-level parts and per-address prefixes", () => {
        const note =
            "адрес 1: ориентир: Вход со стороны улицы; адрес 2: получатель: Диана +77011112233; Оплачено талонами: 71 бут.; телефон уточнить; у Vodoley вода была бесплатной";
        const result = parseClientNote(note, 2);
        assert.equal(result.couponBottlesPaid, 71);
        assert.deepEqual(result.toClarify, ["phone"]);
        assert.equal(result.freeWaterAtVodoley, true);
        assert.equal(result.addressFields[0].landmark, "Вход со стороны улицы");
        assert.equal(result.addressFields[1].recipientName, "Диана");
        assert.deepEqual(result.otherNotes, []);
    });

    test("unprefixed address note applies only when there is one address", () => {
        assert.equal(parseClientNote("ориентир: СТО", 1).addressFields[0].landmark, "СТО");
        assert.deepEqual(parseClientNote("ориентир: СТО", 2).otherNotes, ["ориентир: СТО"]);
        assert.deepEqual(parseClientNote("адрес 5: ориентир: СТО", 2).otherNotes, ["адрес 5: ориентир: СТО"]);
    });

    test("toIsoDay handles text and Excel serial dates", () => {
        assert.equal(toIsoDay("04.12.2026"), "2026-12-04");
        assert.equal(toIsoDay(46360), "2026-12-04");
        assert.equal(toIsoDay(""), "");
    });
});

describe("vodoley clients workbook", () => {
    const HEADERS = [
        "Контактное лицо", "Наименование", "Тип клиента", "Телефон", "Доп. телефоны", "Email", "Цена 19 л, ₸",
        "Адреса доставки", "Координаты адресов", "Форма оплаты", "БИН/ИИН", "Юр. наименование и реквизиты",
        "Остаток предоплаты, ₸", "Дата последнего заказа", "Тара у клиента 19 л, шт.", "Примечание", "ID клиента Vodoley",
    ];
    const row = [
        "Лида", "Ali-Han", "Юр. лицо", "8 707 111 22 33", "+77012223344; 87273334455", "", 1500,
        "Алматы, Толе би 206; Алматы, Абая 1", "43.250676,76.891232; 43.1,76.2", "Талоны", "181240007735", "ТОО Ali-Han",
        6000, "01.12.2026", 2, "адрес 2: домофон 15; Оплачено талонами: 4 бут.", "CRM-136",
    ];
    const toBuffer = (rows) => {
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Клиенты");
        return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    };

    test("parses a row into client fields", () => {
        const client = parseClientRow(Object.fromEntries(HEADERS.map((h, i) => [h, row[i]])));
        assert.equal(client.vodoleyId, "CRM-136");
        assert.equal(client.kind, "company");
        assert.equal(client.phone, "+77071112233");
        assert.deepEqual(client.extraPhones, ["+77012223344", "+77273334455"]);
        assert.equal(client.lastOrderDate, "2026-12-01");
        assert.equal(client.couponBottlesPaid, 4);
        assert.equal(client.addresses.length, 2);
        assert.equal(client.addresses[0].lat, 43.250676);
        assert.equal(client.addresses[1].intercom, "15");
        assert.equal(client.addresses[0].intercom, "");
    });

    test("reports rows without ID and duplicate IDs", () => {
        const noId = [...row.slice(0, 16), ""];
        const { clients, errors } = parseClientsWorkbook(toBuffer([HEADERS, row, noId, row]));
        assert.equal(clients.length, 1);
        assert.deepEqual(errors.map((e) => e.row), [3, 4]);
    });

    test("rejects a file without required columns", () => {
        assert.throws(() => parseClientsWorkbook(toBuffer([["Имя"], ["x"]])), VodoleyImportError);
    });
});
