import test from "node:test";
import assert from "node:assert/strict";
import {
    MAX_EVENTS_PER_REPORT,
    PaymentDiagnosticsError,
    formatDiagnosticLogLine,
    parseDiagnosticsReport,
    sanitizeDiagnosticEvent,
} from "../paymentDiagnostics.js";

test("sanitizeDiagnosticEvent: keeps only whitelisted fields of a known type", () => {
    const event = sanitizeDiagnosticEvent({
        type: "env",
        at: 1766000000000,
        data: { hasPaymentRequest: false, userAgent: "Mozilla/5.0 (Linux; Android 14; wv) Chrome/120.0", $where: "x", token: "secret" },
    });
    assert.equal(event.type, "env");
    assert.deepEqual(event.data, { hasPaymentRequest: false, userAgent: "Mozilla/5.0 (Linux; Android 14; wv) Chrome/120.0" });
    assert.equal(event.at.getTime(), 1766000000000);
});

test("sanitizeDiagnosticEvent: rejects unknown types and non-objects", () => {
    assert.equal(sanitizeDiagnosticEvent({ type: "evil", data: {} }), null);
    assert.equal(sanitizeDiagnosticEvent("env"), null);
    assert.equal(sanitizeDiagnosticEvent([{ type: "env" }]), null);
});

test("sanitizeDiagnosticEvent: truncates strings and lists, drops nested objects", () => {
    const event = sanitizeDiagnosticEvent({
        type: "env",
        data: { userAgent: "a".repeat(2000), iframeHosts: Array(30).fill("x.kz"), pageHost: { $gt: "" } },
    });
    assert.equal(event.data.userAgent.length, 500);
    assert.equal(event.data.iframeHosts.length, 10);
    assert.equal("pageHost" in event.data, false);
});

test("parseDiagnosticsReport: caps events, validates orderId and provider", () => {
    const events = Array(50).fill({ type: "notice", data: { message: "hi" } });
    const report = parseDiagnosticsReport({ orderId: "FB123abc", provider: "evil", events });
    assert.equal(report.events.length, MAX_EVENTS_PER_REPORT);
    assert.equal(report.orderId, "FB123abc");
    assert.equal(report.provider, "forte");
    assert.equal(parseDiagnosticsReport({ orderId: { $ne: 1 }, events }).orderId, null);
});

test("parseDiagnosticsReport: throws when nothing valid was sent", () => {
    assert.throws(() => parseDiagnosticsReport({ events: [{ type: "evil" }] }), PaymentDiagnosticsError);
    assert.throws(() => parseDiagnosticsReport(null), PaymentDiagnosticsError);
});

test("formatDiagnosticLogLine: greppable single line", () => {
    const line = formatDiagnosticLogLine(
        { clientId: "c1", orderId: null, provider: "forte" },
        { type: "payment-request", data: { stage: "show", result: "error", errorName: "NotSupportedError" } }
    );
    assert.equal(line, '[PaymentDiag] client=c1 order=- provider=forte payment-request {"stage":"show","result":"error","errorName":"NotSupportedError"}');
});
