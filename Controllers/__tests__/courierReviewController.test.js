import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createCourierReviewController } from "../CourierReviewController.js";
import { REVIEWS_PAGE_SIZE, buildCourierReviewsFilter, toCourierReview } from "../../utils/courierReviews.js";

const COURIER_ID = "65f0000000000000000000c1";
const order = {
    _id: "65f0000000000000000000a1",
    clientReview: 4,
    clientReviewComment: "Опоздал",
    clientNotes: [],
    date: { d: "2026-12-20" },
    address: { actual: "Абая 10" },
    client: { _id: "65f0000000000000000000b1", fullName: "Айгуль", phone: "77000000001" },
};

const call = async (findOrders, body) => {
    const res = { statusCode: 200, body: null };
    res.status = (code) => ((res.statusCode = code), res);
    res.json = (data) => ((res.body = data), res);
    const controller = createCourierReviewController({ findOrders, logger: { error() {} } });
    await controller.getCourierReviewsAdmin({ body }, res);
    return res;
};

describe("оценки курьера", () => {
    test("фильтр: доставленные заказы этого курьера с оценкой", () => {
        assert.deepEqual(buildCourierReviewsFilter(COURIER_ID), {
            courierAggregator: COURIER_ID,
            status: "delivered",
            clientReview: { $gt: 0 },
        });
    });

    test("в оценке видно клиента, комментарий и заказ", () => {
        assert.deepEqual(toCourierReview(order), {
            orderId: order._id,
            rating: 4,
            comment: "Опоздал",
            isAuto: false,
            date: "2026-12-20",
            address: "Абая 10",
            client: { id: order.client._id, name: "Айгуль", phone: "77000000001" },
        });
    });

    test("удалённый клиент и имя только в userName не ломают список", () => {
        assert.equal(toCourierReview({ ...order, client: null }).client, null);
        const named = toCourierReview({ ...order, client: { _id: "1", userName: "ТОО Вода" } });
        assert.equal(named.client.name, "ТОО Вода");
    });

    test("пятёрка от смены пароля помечается, оценка самого клиента — нет", () => {
        const auto = { ...order, clientReview: 5, clientReviewComment: "", clientNotes: ["Быстрая доставка"] };
        assert.equal(toCourierReview(auto).isAuto, true);
        assert.equal(toCourierReview({ ...auto, clientReview: 3 }).isAuto, false);
        assert.equal(toCourierReview({ ...auto, clientReviewComment: "Спасибо" }).isAuto, false);
        assert.equal(toCourierReview({ ...auto, clientNotes: [] }).isAuto, false);
    });

    test("hasMore и размер страницы", async () => {
        const full = await call(async () => Array(REVIEWS_PAGE_SIZE + 1).fill(order), { courierId: COURIER_ID });
        assert.equal(full.body.reviews.length, REVIEWS_PAGE_SIZE);
        assert.equal(full.body.hasMore, true);
        const last = await call(async () => [order], { courierId: COURIER_ID, page: 2 });
        assert.equal(last.body.hasMore, false);
    });

    test("некорректный курьер или страница — 400 без запроса в базу", async () => {
        const failing = async () => assert.fail("запроса быть не должно");
        for (const body of [undefined, {}, { courierId: { $ne: null } }, { courierId: "abc" }, { courierId: COURIER_ID, page: 0 }]) {
            assert.equal((await call(failing, body)).statusCode, 400);
        }
    });

    test("сбой базы — 500", async () => {
        const res = await call(async () => { throw new Error("db"); }, { courierId: COURIER_ID });
        assert.equal(res.statusCode, 500);
    });
});
