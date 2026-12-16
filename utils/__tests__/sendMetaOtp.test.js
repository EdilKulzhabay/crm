import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { buildMetaOtpPayload, sendMetaWhatsAppOtp } from "../../whatsApp/sendMetaOtp.js";
import { sendOtpCode } from "../sendOtpCode.js";

const silentLogger = { log() {}, error() {} };
const ENV = {
    META_WA_ACCESS_TOKEN: "token",
    META_WA_PHONE_NUMBER_ID: "1563645260161744",
    META_WA_OTP_TEMPLATE_NAME: "otp_code",
};
const okPost = async () => ({ data: { messages: [{ id: "wamid.1" }] } });

describe("buildMetaOtpPayload", () => {
    test("puts code into body and copy-code button", () => {
        const payload = buildMetaOtpPayload({ to: "77001234567", code: "123456", templateName: "otp_code", lang: "ru" });
        assert.equal(payload.messaging_product, "whatsapp");
        assert.equal(payload.to, "77001234567");
        assert.equal(payload.template.name, "otp_code");
        assert.equal(payload.template.language.code, "ru");
        const [body, button] = payload.template.components;
        assert.deepEqual(body, { type: "body", parameters: [{ type: "text", text: "123456" }] });
        assert.deepEqual(button, { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "123456" }] });
    });
});

describe("sendMetaWhatsAppOtp", () => {
    test("posts to Graph API with bearer token and normalized phone", async () => {
        const calls = [];
        const post = async (url, body, config) => { calls.push({ url, body, config }); return okPost(); };
        const result = await sendMetaWhatsAppOtp("8 700 123 45 67", "654321", "client-login", { post, env: ENV, logger: silentLogger });
        assert.deepEqual(result, { ok: true });
        assert.equal(calls[0].url, "https://graph.facebook.com/v23.0/1563645260161744/messages");
        assert.equal(calls[0].config.headers.Authorization, "Bearer token");
        assert.equal(calls[0].body.to, "77001234567");
    });

    test("rejects invalid phone without calling Meta", async () => {
        let called = false;
        const post = async () => { called = true; return okPost(); };
        const result = await sendMetaWhatsAppOtp("123", "1", "client-login", { post, env: ENV, logger: silentLogger });
        assert.deepEqual(result, { ok: false, error: "INVALID_PHONE" });
        assert.equal(called, false);
    });

    test("fails when not configured", async () => {
        const result = await sendMetaWhatsAppOtp("77001234567", "1", "client-login", {
            post: okPost, env: { META_WA_ACCESS_TOKEN: "token" }, logger: silentLogger,
        });
        assert.deepEqual(result, { ok: false, error: "META_NOT_CONFIGURED" });
    });

    test("returns Graph API error message with code", async () => {
        const post = async () => {
            throw Object.assign(new Error("Request failed"), {
                response: { data: { error: { message: "Template name does not exist", code: 132001 } } },
            });
        };
        const result = await sendMetaWhatsAppOtp("77001234567", "1", "client-login", { post, env: ENV, logger: silentLogger });
        assert.deepEqual(result, { ok: false, error: "Template name does not exist (code 132001)" });
    });

    test("treats response without message id as failure", async () => {
        const result = await sendMetaWhatsAppOtp("77001234567", "1", "client-login", {
            post: async () => ({ data: {} }), env: ENV, logger: silentLogger,
        });
        assert.deepEqual(result, { ok: false, error: "meta_no_message_id" });
    });
});

describe("sendOtpCode", () => {
    const tracker = (result) => {
        const calls = [];
        return { calls, fn: async (...args) => { calls.push(args); return result; } };
    };

    test("uses Telegram when OTP_PROVIDER is not meta", async () => {
        const meta = tracker({ ok: true });
        const telegram = tracker({ ok: true });
        await sendOtpCode("77001234567", "1", "client-login", { env: {}, sendMeta: meta.fn, sendTelegram: telegram.fn });
        assert.equal(meta.calls.length, 0);
        assert.equal(telegram.calls.length, 1);
    });

    test("uses only Meta when it succeeds", async () => {
        const meta = tracker({ ok: true });
        const telegram = tracker({ ok: true });
        const result = await sendOtpCode("77001234567", "1", "client-login", {
            env: { OTP_PROVIDER: "meta" }, sendMeta: meta.fn, sendTelegram: telegram.fn,
        });
        assert.deepEqual(result, { ok: true });
        assert.equal(telegram.calls.length, 0);
    });

    test("falls back to Telegram when Meta fails", async () => {
        const meta = tracker({ ok: false, error: "META_NOT_CONFIGURED" });
        const telegram = tracker({ ok: true });
        const result = await sendOtpCode("77001234567", "1", "client-login", {
            env: { OTP_PROVIDER: "meta" }, sendMeta: meta.fn, sendTelegram: telegram.fn, logger: silentLogger,
        });
        assert.deepEqual(result, { ok: true });
        assert.deepEqual(telegram.calls[0], ["77001234567", "1", "client-login"]);
    });

    test("does not fall back on invalid phone", async () => {
        const meta = tracker({ ok: false, error: "INVALID_PHONE" });
        const telegram = tracker({ ok: true });
        const result = await sendOtpCode("1", "1", "client-login", {
            env: { OTP_PROVIDER: "meta" }, sendMeta: meta.fn, sendTelegram: telegram.fn,
        });
        assert.deepEqual(result, { ok: false, error: "INVALID_PHONE" });
        assert.equal(telegram.calls.length, 0);
    });
});
