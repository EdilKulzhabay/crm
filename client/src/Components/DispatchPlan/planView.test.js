import { buildPlanView, formatBottles, getDispatcherChoice } from "./planView";

const order = (id, extra = {}) => ({ _id: id, address: { point: { lat: 43, lon: 76 } }, products: { b19: 1 }, ...extra });

test("getDispatcherChoice сравнивает выбор ИИ с диспетчером", () => {
    expect(getDispatcherChoice(order("a"), "c1").isMatch).toBeNull();
    expect(getDispatcherChoice(order("a", { courierAggregator: { _id: "c1" } }), "c1").isMatch).toBe(true);
    expect(getDispatcherChoice(order("a", { courierAggregator: { _id: "c2", fullName: "Аскар" } }), "c1")).toEqual({
        label: "Диспетчер назначил: Аскар", isMatch: false,
    });
});

test("buildPlanView: маршрут, заказы вне плана и совпадения", () => {
    const view = buildPlanView({
        plan: {
            routes: [{ courierId: "c1", startPoint: { lat: 43.1, lon: 76.1 }, stops: [{ type: "order", orderId: "a" }, { type: "order", orderId: "gone" }] }],
            unassigned: [{ orderId: "b", reason: "Нет воды" }],
        },
        orders: [order("a", { courierAggregator: { _id: "c1" } }), order("b")],
        couriers: [{ _id: "c1", fullName: "Аскар" }, { _id: "c2", fullName: "Данияр" }],
        aquaMarkets: [],
    });
    expect(view.routes[0].line).toEqual([[43.1, 76.1], [43, 76]]);
    expect(view.outsidePlan).toEqual([{ order: order("b"), reason: "Нет воды" }]);
    expect(view.idleCouriers.map((courier) => courier._id)).toEqual(["c2"]);
    expect(view.comparison).toEqual({ decided: 1, matched: 1 });
});

test("buildPlanView: без плана показывает ожидающие заказы", () => {
    const view = buildPlanView({ plan: null, orders: [order("a")], couriers: [], aquaMarkets: [] });
    expect(view.routes).toEqual([]);
    expect(view.outsidePlan).toHaveLength(1);
});

test("formatBottles", () => {
    expect(formatBottles({ b12: 2, b19: 1 })).toBe("19 л × 1, 12 л × 2");
});
