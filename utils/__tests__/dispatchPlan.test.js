import test from "node:test";
import assert from "node:assert/strict";
import { DispatchPlanError, parseDispatchPlan, reviewDispatchPlan } from "../dispatchPlan.js";
import { buildDispatchSnapshot, maskPhones } from "../dispatchSnapshot.js";
import requireDispatchAgentKey from "../requireDispatchAgentKey.js";

const id = (n) => String(n).padStart(24, "0");
const [COURIER, ORDER_A, ORDER_B, MARKET] = [1, 2, 3, 4].map(id);
const orderStop = (orderId) => ({ type: "order", orderId });
const planOf = (stops, extra = {}) => ({ routes: [{ courierId: COURIER, stops }], ...extra });
const base = (courier = {}) => ({
    orders: [{ _id: ORDER_A, products: { b12: 0, b19: 8 } }, { _id: ORDER_B, products: { b12: 1, b19: 4 } }],
    couriers: [{ _id: COURIER, fullName: "Аскар", onTheLine: true, capacity12: 1, capacity19: 10, orders: [], point: { lat: 43.2, lon: 76.9 }, ...courier }],
    aquaMarkets: [{ _id: MARKET }],
});
const review = (stops, courier) => reviewDispatchPlan(parseDispatchPlan(planOf(stops)), base(courier));

test("parseDispatchPlan: убирает лишние поля и принимает план без unassigned", () => {
    const plan = parseDispatchPlan({ ...planOf([{ ...orderStop(ORDER_A), hack: 1 }]), model: "gpt", date: "x" });
    assert.deepEqual(plan, {
        agentModel: "gpt", summary: "", unassigned: [],
        routes: [{ courierId: COURIER, reason: "", stops: [{ type: "order", orderId: ORDER_A, reason: "" }] }],
    });
});

test("parseDispatchPlan: отклоняет неверную форму", () => {
    const invalid = [
        null, [], {}, { routes: [null] }, planOf([{ type: "order", orderId: "1" }]), planOf([{ type: "other" }]),
        planOf([{ type: "order", orderId: { $ne: null } }]),
        planOf([{ type: "aquaMarket", aquaMarketId: MARKET, take: { b19: -1 } }]),
    ];
    invalid.forEach((body) => assert.throws(() => parseDispatchPlan(body), DispatchPlanError));
});

test("parseDispatchPlan: один заказ нельзя отдать дважды", () => {
    assert.throws(() => parseDispatchPlan(planOf([orderStop(ORDER_A), orderStop(ORDER_A)])), /дважды/);
    assert.throws(() => parseDispatchPlan(planOf([orderStop(ORDER_A)], { unassigned: [{ orderId: ORDER_A }] })), /дважды/);
});

test("reviewDispatchPlan: выдуманный моделью заказ отклоняется", () => {
    assert.throws(() => review([orderStop(id(99))]), /Заказ .* не найден/);
});

test("reviewDispatchPlan: считает воду на весь маршрут, а не на каждый заказ отдельно", () => {
    assert.deepEqual(review([orderStop(ORDER_A)]).warnings, []);
    assert.deepEqual(review([orderStop(ORDER_A), orderStop(ORDER_B)]).warnings, ["Аскар: на остановке 2 не хватает воды (19 л: 2)"]);
});

test("reviewDispatchPlan: заезд в аквамаркет пополняет запас", () => {
    const refill = { type: "aquaMarket", aquaMarketId: MARKET, take: { b19: 2 } };
    assert.deepEqual(review([orderStop(ORDER_A), refill, orderStop(ORDER_B)]).warnings, []);
});

test("reviewDispatchPlan: заказы из очереди занимают воду и не считаются дважды", () => {
    const queued = { orders: [{ orderId: ORDER_B, products: { b12: 1, b19: 4 } }] };
    assert.equal(review([orderStop(ORDER_A)], queued).warnings.length, 1);
    assert.deepEqual(review([orderStop(ORDER_B)], queued).warnings, []);
});

const K2 = id(5);
const ORDER_C = id(6);
/** К1 едет к A, в очереди B и C; К2 свободен */
const reviewTwoCouriers = (k1Stops, k2Stops) => {
    const products = { b12: 0, b19: 4 };
    const plan = parseDispatchPlan({ routes: [{ courierId: COURIER, stops: k1Stops.map(orderStop) }, { courierId: K2, stops: k2Stops.map(orderStop) }] });
    return reviewDispatchPlan(plan, {
        orders: [
            { _id: ORDER_A, products, status: "onTheWay", courierAggregator: COURIER },
            { _id: ORDER_B, products, status: "awaitingOrder", courierAggregator: COURIER },
            { _id: ORDER_C, products, status: "awaitingOrder", courierAggregator: COURIER },
        ],
        couriers: [
            { _id: COURIER, fullName: "К1", onTheLine: true, capacity19: 4, order: { orderId: ORDER_A }, orders: [ORDER_A, ORDER_B, ORDER_C].map((orderId) => ({ orderId, products })) },
            { _id: K2, fullName: "К2", onTheLine: true, capacity19: 8, order: null, orders: [] },
        ],
        aquaMarkets: [],
    });
};

test("reviewDispatchPlan: заказы 2 и 3 можно передать свободному курьеру, вода К1 на них не тратится", () => {
    const result = reviewTwoCouriers([ORDER_A], [ORDER_B, ORDER_C]);
    assert.deepEqual(result.warnings, []);
    assert.equal(result.routes[1].stops[0].previousCourierId, COURIER);
});

test("reviewDispatchPlan: заказ, к которому курьер уже едет, передать или отложить нельзя", () => {
    assert.deepEqual(reviewTwoCouriers([], [ORDER_A]).warnings, ["К2: остановку 1 нельзя передать, туда уже едет другой курьер"]);
    assert.match(reviewTwoCouriers([ORDER_B, ORDER_A], [ORDER_C]).warnings[0], /К1: остановка 2 должна быть первой/);
});

test("reviewDispatchPlan: курьер не на линии — предупреждение, точка старта сохраняется", () => {
    const result = review([], { onTheLine: false });
    assert.deepEqual(result.warnings, ["Аскар: не на линии"]);
    assert.deepEqual(result.routes[0].startPoint, { lat: 43.2, lon: 76.9 });
});

test("buildDispatchSnapshot: без имён, телефонов и адресов", () => {
    const now = Date.parse("2026-12-24T10:00:00Z");
    const snapshot = buildDispatchSnapshot({
        date: "2026-12-24", now, aquaMarkets: [],
        orders: [{ _id: ORDER_A, client: { fullName: "Секрет" }, clientPhone: "87770000000", address: { actual: "Абая 1", point: { lat: 43, lon: 76 } }, products: { b19: 2 }, date: { time: "" }, createdAt: "2026-12-24T09:30:00Z", comment: "до 15:00, звонить +7 (777) 000-00-00" }],
        couriers: [{ _id: COURIER, fullName: "Аскар", phone: "8777", capacity19: 5, order: { orderId: ORDER_B, clientTitle: "Секрет", clientPhone: "8777", clientPoints: { lat: 43, lon: 76 }, products: { b19: 1 } } }],
    });
    assert.doesNotMatch(JSON.stringify(snapshot), /Секрет|Аскар|Абая|777/);
    assert.equal(snapshot.orders[0].waitingMinutes, 30);
    assert.equal(snapshot.orders[0].comment, "до 15:00, звонить [телефон]");
    assert.equal(snapshot.orders[0].currentCourierId, null);
    assert.equal(snapshot.couriers[0].point, null);
    assert.equal(snapshot.couriers[0].currentStop.orderId, ORDER_B);
});

test("maskPhones: время, этаж и количество не трогает", () => {
    assert.equal(maskPhones("с 14:00 до 18:00, этаж 12"), "с 14:00 до 18:00, этаж 12");
});

test("requireDispatchAgentKey: пускает только с верным ключом", (t) => {
    const previous = process.env.DISPATCH_AGENT_API_KEY;
    t.after(() => {
        if (previous === undefined) delete process.env.DISPATCH_AGENT_API_KEY;
        else process.env.DISPATCH_AGENT_API_KEY = previous;
    });
    const run = (key) => {
        let status = null;
        const res = { status(code) { status = code; return res; }, json: () => res };
        requireDispatchAgentKey({ headers: key ? { "x-api-key": key } : {} }, res, () => { status = "next"; });
        return status;
    };
    delete process.env.DISPATCH_AGENT_API_KEY;
    assert.equal(run("x"), 503);
    process.env.DISPATCH_AGENT_API_KEY = "test-key";
    assert.deepEqual([run(), run("wrong"), run("test-key")], [401, 401, "next"]);
});
