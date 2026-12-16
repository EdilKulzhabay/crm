/**
 * Выдача заказов Vodoley: GET https://crm.vodoley.kz/api/partner/v1/orders?after=<seq>.
 * Ключ — только в заголовке Authorization: Bearer (в адресе — 403), запросы только с нашего
 * сервера (185.146.3.110), только https. Ключ никогда не пишем в логи и ответы.
 *
 * Env: VODOLEY_API_KEY (обязателен), VODOLEY_API_URL (по умолчанию — боевой адрес выше).
 */
export const VODOLEY_DEFAULT_URL = "https://crm.vodoley.kz/api/partner/v1/orders";
const REQUEST_TIMEOUT_MS = 20000;
const DEFAULT_RETRY_AFTER_SEC = 10;

export class VodoleyApiError extends Error {
    /**
     * @param {string} code NOT_CONFIGURED | BAD_REQUEST | FORBIDDEN | AFTER_TOO_BIG | RATE_LIMITED | BAD_RESPONSE | NETWORK | HTTP_<status>
     * @param {string} message для оператора CRM
     * @param {{ status?: number, lastSeq?: number, retryAfterSec?: number }} [extra]
     */
    constructor(code, message, extra = {}) {
        super(message);
        this.name = "VodoleyApiError";
        this.code = code;
        Object.assign(this, extra);
    }
}

export const isVodoleyConfigured = (env = process.env) => Boolean(env.VODOLEY_API_KEY);

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** Проверяет форму ответа 200, чтобы не сохранить next_after от мусора */
export function validateOrdersResponse(body) {
    if (!isObject(body) || !Array.isArray(body.orders) || !Number.isInteger(body.next_after)) {
        throw new VodoleyApiError("BAD_RESPONSE", "Vodoley вернул ответ неожиданного вида");
    }
    for (const order of body.orders) {
        if (!isObject(order) || !Number.isInteger(order.seq) || order.order_no == null) {
            throw new VodoleyApiError("BAD_RESPONSE", "В ответе Vodoley заказ без seq или order_no");
        }
    }
    return body;
}

const readJson = async (response) => {
    try {
        return await response.json();
    } catch {
        return null;
    }
};

async function toApiError(response) {
    const { status } = response;
    if (status === 400) return new VodoleyApiError("BAD_REQUEST", "Vodoley: неверный номер after", { status });
    if (status === 403) {
        return new VodoleyApiError(
            "FORBIDDEN",
            "Vodoley отказал (403): проверьте ключ и что запрос идёт с сервера 185.146.3.110",
            { status }
        );
    }
    if (status === 409) {
        const body = await readJson(response);
        const lastSeq = Number.isInteger(body?.last_seq) ? body.last_seq : null;
        return new VodoleyApiError(
            "AFTER_TOO_BIG",
            `Vodoley: сохранённый номер больше последнего выданного (last_seq = ${lastSeq ?? "?"})`,
            { status, lastSeq }
        );
    }
    if (status === 429) {
        const header = Number(response.headers.get("retry-after"));
        const retryAfterSec = Number.isFinite(header) && header > 0 ? header : DEFAULT_RETRY_AFTER_SEC;
        return new VodoleyApiError("RATE_LIMITED", `Vodoley: слишком часто, повторите через ${retryAfterSec} с`, {
            status,
            retryAfterSec,
        });
    }
    return new VodoleyApiError(`HTTP_${status}`, `Vodoley ответил ошибкой ${status}`, { status });
}

/**
 * @param {{ fetchImpl?: typeof fetch, env?: Record<string, string | undefined> }} [deps]
 */
export function createVodoleyApi({ fetchImpl = (...args) => fetch(...args), env = process.env } = {}) {
    return {
        /** @param {number} after @returns {Promise<{mode: string, orders: object[], next_after: number, server_time?: string}>} */
        async fetchOrders(after) {
            const key = env.VODOLEY_API_KEY;
            if (!key) throw new VodoleyApiError("NOT_CONFIGURED", "Не задан ключ Vodoley (VODOLEY_API_KEY)");
            const baseUrl = env.VODOLEY_API_URL || VODOLEY_DEFAULT_URL;
            if (!baseUrl.startsWith("https://")) {
                throw new VodoleyApiError("NOT_CONFIGURED", "Адрес Vodoley должен быть https");
            }

            let response;
            try {
                response = await fetchImpl(`${baseUrl}?after=${after}`, {
                    method: "GET",
                    headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
                    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
                });
            } catch (error) {
                throw new VodoleyApiError("NETWORK", `Vodoley недоступен: ${error?.name === "TimeoutError" ? "таймаут" : "ошибка сети"}`);
            }

            if (response.status !== 200) throw await toApiError(response);
            return validateOrdersResponse(await readJson(response));
        },
    };
}

export const vodoleyApi = createVodoleyApi();
