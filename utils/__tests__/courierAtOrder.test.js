import test from "node:test";
import assert from "node:assert/strict";
import { COURIER_LOCATION_REFUSAL, checkCourierAtOrder } from "../courierAtOrder.js";

const orderPoint = { lat: 43.238949, lon: 76.889709 };
/** Точка севернее адреса: 1° широты ≈ 111 195 м */
const northOf = (meters, accuracy = 10) => ({
    lat: orderPoint.lat + meters / 111195,
    lon: orderPoint.lon,
    accuracy,
});
const check = (params) => checkCourierAtOrder({ orderPoint, isLocationRequired: false, ...params });

test("checkCourierAtOrder: у адреса и на границе 150 м — можно", () => {
    for (const meters of [0, 100, 150]) assert.equal(check({ location: northOf(meters) }), null);
});

test("checkCourierAtOrder: дальше 150 м — отказ с расстоянием", () => {
    const refusal = check({ location: northOf(200) });
    assert.equal(refusal.code, COURIER_LOCATION_REFUSAL.tooFar);
    assert.equal(refusal.distance, 200);
    assert.match(refusal.message, /200 м/);
});

test("checkCourierAtOrder: далеко, но погрешность больше радиуса — просим точную геолокацию", () => {
    assert.equal(check({ location: northOf(900, 2000) }).code, COURIER_LOCATION_REFUSAL.inaccurate);
});

test("checkCourierAtOrder: геолокация выключена или испорчена — отказ", () => {
    for (const location of [null, {}, { lat: "43", lon: 76 }, { lat: NaN, lon: 76 }]) {
        assert.equal(check({ location }).code, COURIER_LOCATION_REFUSAL.required);
    }
});

test("checkCourierAtOrder: старое приложение без location проходит, пока не включён запрет", () => {
    assert.equal(check({ location: undefined }), null);
    assert.equal(
        check({ location: undefined, isLocationRequired: true }).code,
        COURIER_LOCATION_REFUSAL.appOutdated
    );
});

test("checkCourierAtOrder: у заказа нет координат — не блокируем", () => {
    for (const point of [undefined, null, { lat: null, lon: null }]) {
        assert.equal(check({ orderPoint: point, location: null, isLocationRequired: true }), null);
    }
});
