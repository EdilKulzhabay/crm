import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { buildOtpMessage, sendTelegramOtp } from "../../telegram/sendOtpCode.js";

const silentLogger = { log() {}, error() {} };
const ENV = { TELEGRAM_BOT_TOKEN_SUPPORT: "bot-token", TELEGRAM_OTP_CHAT_ID: "-1001" };

describe("buildOtpMessage", () => {
    test("contains code, wa.me link, purpose label and Almaty time", () => {
        const text = buildOtpMessage({
            phoneNorm: "77001234567",
            code: "123456",
            purpose: "client-login",
            sentAt: new Date("2026-11-30T09:05:00Z"),
        });

        assert.match(text, /<code>123456<\/code>/);
        assert.match(text, /Телефон: \+77001234567\n/);
        assert.match(text, /WhatsApp: https:\/\/wa\.me\/77001234567\n/);
        assert.doesNotMatch(text, /<a /);
        assert.match(text, /Вход клиента/);
        assert.match(text, /14:05/);
    });

    test("courier registration has its own label", () => {
        const text = buildOtpMessage({ phoneNorm: "77001234567", code: "4321", purpose: "courier-register" });
        assert.match(text, /Назначение: Регистрация курьера/);
    });

    test("falls back to escaped raw purpose for unknown keys", () => {
        const text = buildOtpMessage({ phoneNorm: "77000000000", code: "1", purpose: "other<x>" });
        assert.match(text, /Назначение: other&lt;x&gt;/);
    });
});

describe("sendTelegramOtp", () => {
    test("posts HTML message to the OTP chat with normalized phone", async () => {
        const calls = [];
        const post = async (url, body) => {
            calls.push({ url, body });
            return { data: { ok: true } };
        };

        const result = await sendTelegramOtp("8 700 123 45 67", "654321", "partner-register", { post, env: ENV, logger: silentLogger });

        assert.deepEqual(result, { ok: true });
        assert.equal(calls.length, 1);
        assert.equal(calls[0].url, "https://api.telegram.org/botbot-token/sendMessage");
        assert.equal(calls[0].body.chat_id, "-1001");
        assert.equal(calls[0].body.parse_mode, "HTML");
        assert.match(calls[0].body.text, /wa\.me\/77001234567/);
        assert.match(calls[0].body.text, /Регистрация партнёра/);
    });

    test("rejects invalid phone without calling Telegram", async () => {
        let called = false;
        const post = async () => { called = true; return { data: { ok: true } }; };

        const result = await sendTelegramOtp("123", "111111", "client-login", { post, env: ENV, logger: silentLogger });

        assert.deepEqual(result, { ok: false, error: "INVALID_PHONE" });
        assert.equal(called, false);
    });

    test("fails when chat is not configured", async () => {
        const result = await sendTelegramOtp("77001234567", "111111", "client-login", {
            post: async () => ({ data: { ok: true } }),
            env: { TELEGRAM_BOT_TOKEN_SUPPORT: "bot-token" },
            logger: silentLogger,
        });

        assert.deepEqual(result, { ok: false, error: "TELEGRAM_NOT_CONFIGURED" });
    });

    test("returns Telegram error description", async () => {
        const apiError = async () => ({ data: { ok: false, description: "chat not found" } });
        const thrown = async () => {
            throw Object.assign(new Error("boom"), { response: { data: { description: "Forbidden" } } });
        };

        assert.deepEqual(
            await sendTelegramOtp("77001234567", "1", "client-login", { post: apiError, env: ENV, logger: silentLogger }),
            { ok: false, error: "chat not found" }
        );
        assert.deepEqual(
            await sendTelegramOtp("77001234567", "1", "client-login", { post: thrown, env: ENV, logger: silentLogger }),
            { ok: false, error: "Forbidden" }
        );
    });
});
