import test from "node:test";
import assert from "node:assert/strict";
import { ORDER_COMPLETION_COOLDOWN_CODE, checkCompletionCooldown } from "../orderCompletionCooldown.js";

const now = new Date("2026-12-25T10:00:00Z");
const secondsAgo = (seconds) => new Date(now.getTime() - seconds * 1000);

test("checkCompletionCooldown: курьер ещё ничего не завершал — можно", () => {
    for (const value of [null, undefined]) assert.equal(checkCompletionCooldown(value, now), null);
});

test("checkCompletionCooldown: 5 минут прошло — можно", () => {
    for (const seconds of [300, 301, 86400]) assert.equal(checkCompletionCooldown(secondsAgo(seconds), now), null);
});

test("checkCompletionCooldown: раньше 5 минут — отказ с оставшимся временем", () => {
    const refusal = checkCompletionCooldown(secondsAgo(40), now);
    assert.equal(refusal.code, ORDER_COMPLETION_COOLDOWN_CODE);
    assert.equal(refusal.retryAfterSeconds, 260);
    assert.match(refusal.message, /через 4 мин 20 сек\./);
    assert.match(checkCompletionCooldown(secondsAgo(0), now).message, /через 5 мин\./);
    assert.match(checkCompletionCooldown(secondsAgo(299), now).message, /через 1 сек\./);
});
