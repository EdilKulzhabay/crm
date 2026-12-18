/**
 * Диагностика платёжной страницы в приложении (Google Pay на странице ForteBank).
 * Тестирует не программист, доступа к телефону нет — приложение присылает, что видит
 * страница банка: есть ли Payment Request API, версия WebView (Chrome/NN в user-agent),
 * ошибки JS страницы, результат вызова Google Pay. Всё — недоверенный ввод: только
 * известные типы и поля, строки обрезаются, событий в отчёте ограниченное число.
 */

export const DIAGNOSTIC_EVENT_TYPES = ["env", "payment-request", "page-error", "notice"];
export const MAX_EVENTS_PER_REPORT = 20;
const MAX_STRING_LENGTH = 500;
const MAX_LIST_LENGTH = 10;
const ORDER_ID_PATTERN = /^FB[A-Za-z0-9_-]{1,60}$/;
const PROVIDERS = ["forte", "payplus"];

/** Какие поля сохраняем у каждого типа события */
const FIELDS_BY_TYPE = {
    env: ["hasPaymentRequest", "isSecureContext", "userAgent", "pageHost", "iframeHosts", "androidApi", "appVersion"],
    "payment-request": ["stage", "methods", "result", "errorName", "errorMessage"],
    "page-error": ["message", "source", "line"],
    notice: ["message"],
};

export class PaymentDiagnosticsError extends Error {}

function cleanValue(value) {
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value === "string") return value.slice(0, MAX_STRING_LENGTH);
    if (Array.isArray(value)) {
        return value
            .slice(0, MAX_LIST_LENGTH)
            .filter((item) => typeof item === "string")
            .map((item) => item.slice(0, MAX_STRING_LENGTH));
    }
    return null;
}

/** @returns {{ type: string, at: Date, data: Record<string, unknown> } | null} */
export function sanitizeDiagnosticEvent(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const fields = FIELDS_BY_TYPE[raw.type];
    if (!fields) return null;
    const source = raw.data && typeof raw.data === "object" && !Array.isArray(raw.data) ? raw.data : {};
    const data = {};
    for (const field of fields) {
        const value = cleanValue(source[field]);
        if (value !== null && value !== undefined) data[field] = value;
    }
    const time = Number(raw.at);
    return { type: raw.type, at: Number.isFinite(time) && time > 0 ? new Date(time) : new Date(), data };
}

/**
 * @param {unknown} body тело запроса {orderId?, provider?, events}
 * @returns {{ orderId: string | null, provider: string, events: object[] }}
 */
export function parseDiagnosticsReport(body) {
    const events = Array.isArray(body?.events)
        ? body.events.slice(0, MAX_EVENTS_PER_REPORT).map(sanitizeDiagnosticEvent).filter(Boolean)
        : [];
    if (!events.length) throw new PaymentDiagnosticsError("Нет событий диагностики");
    const orderId = typeof body.orderId === "string" && ORDER_ID_PATTERN.test(body.orderId) ? body.orderId : null;
    const provider = PROVIDERS.includes(body.provider) ? body.provider : "forte";
    return { orderId, provider, events };
}

/** Одна строка в лог сервера на событие — ищется по `[PaymentDiag]` */
export function formatDiagnosticLogLine({ clientId, orderId, provider }, event) {
    return `[PaymentDiag] client=${clientId} order=${orderId || "-"} provider=${provider} ${event.type} ${JSON.stringify(event.data)}`;
}
