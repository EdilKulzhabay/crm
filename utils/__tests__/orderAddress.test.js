import test from "node:test";
import assert from "node:assert/strict";
import {
    ORDER_ADDRESS_FIELD_MAX_LENGTH,
    OrderAddressError,
    courierOrderAddressSet,
    formatActualAddress,
    parseOrderAddress,
} from "../orderAddress.js";

const input = {
    name: " Дом ",
    street: " Абая ",
    house: "10",
    apartment: "5",
    link: "https://2gis.kz/almaty/geo/1",
    point: { lat: "43,2", lon: "76.9" },
};
const context = { currentAddress: { link: "https://maps.example/old", phone: "777" }, isPhysicalPerson: true };

test("formatActualAddress: квартира у физлица, офис у юрлица", () => {
    const parts = { street: "Абая", house: "10", apartment: "5" };
    assert.equal(formatActualAddress(parts, true), "Абая 10 кв. 5");
    assert.equal(formatActualAddress(parts, false), "Абая 10 офис 5");
});

test("formatActualAddress: пропускает пустые части без лишних пробелов", () => {
    assert.equal(formatActualAddress({ street: " Абая ", house: "", apartment: "" }, true), "Абая");
});

test("parseOrderAddress: собирает адрес из полей формы, телефон остаётся прежним", () => {
    assert.deepEqual(parseOrderAddress(input, context), {
        name: "Дом",
        street: "Абая",
        house: "10",
        apartment: "5",
        actual: "Абая 10 кв. 5",
        link: "https://2gis.kz/almaty/geo/1",
        phone: "777",
        point: { lat: 43.2, lon: 76.9 },
    });
});

test("parseOrderAddress: пустые ссылка и координаты допустимы", () => {
    const address = parseOrderAddress({ street: "Абая", link: "", point: { lat: "", lon: "" } }, context);
    assert.equal(address.link, "");
    assert.deepEqual(address.point, { lat: null, lon: null });
});

test("parseOrderAddress: прежняя ссылка заказа принимается, новая — только 2ГИС", () => {
    const link = context.currentAddress.link;
    assert.equal(parseOrderAddress({ ...input, link }, context).link, link);
    for (const bad of ["javascript:alert(1)", "https://evil.example/2gis.kz", "абв"]) {
        assert.throws(() => parseOrderAddress({ ...input, link: bad }, context), OrderAddressError);
    }
});

test("parseOrderAddress: отклоняет неверные поля", () => {
    const tooLong = "а".repeat(ORDER_ADDRESS_FIELD_MAX_LENGTH + 1);
    const badInputs = [
        undefined,
        { ...input, street: " " },
        { ...input, street: { $ne: 1 } },
        { ...input, name: tooLong },
        { ...input, point: { lat: "43.2", lon: "" } },
        { ...input, point: { lat: "abc", lon: "76.9" } },
        { ...input, point: { lat: 95, lon: 76.9 } },
        { ...input, point: { lat: { $gt: 0 }, lon: 76.9 } },
    ];
    for (const bad of badInputs) assert.throws(() => parseOrderAddress(bad, context), OrderAddressError);
});

test("courierOrderAddressSet: поля копии у курьера с префиксом", () => {
    assert.deepEqual(courierOrderAddressSet("orders.$[stop]", parseOrderAddress(input, context)), {
        "orders.$[stop].clientAddress": "Абая 10 кв. 5",
        "orders.$[stop].clientAddressLink": "https://2gis.kz/almaty/geo/1",
        "orders.$[stop].clientPoints": { lat: 43.2, lon: 76.9 },
    });
});
