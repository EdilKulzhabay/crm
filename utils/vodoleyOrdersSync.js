import VodoleyOrder from "../Models/VodoleyOrder.js";
import VodoleySyncState from "../Models/VodoleySyncState.js";
import { VodoleyApiError, vodoleyApi } from "./vodoleyApi.js";

/**
 * Кнопка «Получить заказы» (страница CRM «Заказы Vodoley»): один запрос after=<nextAfter>.
 * Порядок по описанию Vodoley: сначала сохраняем заказы, потом next_after — если упадём между
 * ними, следующий запрос вернёт те же заказы, и они просто перезапишутся по order_no.
 * Не чаще раза в 10 с (у них чаще — 429, а 20 отказов за час блокируют до конца часа).
 */
export const VODOLEY_STATE_KEY = "orders";
export const VODOLEY_MIN_INTERVAL_MS = 10 * 1000;
export const VODOLEY_PAGE_SIZE = 100;
const LOCK_MS = 60 * 1000;
const LIST_PAGE_SIZE = 100;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const str = (value) => (value == null ? "" : String(value));
const numOrNull = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** Заказ из выдачи → документ VodoleyOrder */
export function mapVodoleyOrder(order) {
    const address = order.address || {};
    const createdAt = order.created_at ? new Date(order.created_at) : null;
    return {
        orderNo: Number(order.order_no),
        seq: order.seq,
        test: order.test === true,
        status: str(order.status),
        statusName: str(order.status_name),
        vodoleyCreatedAt: createdAt && !Number.isNaN(createdAt.getTime()) ? createdAt : null,
        deliveryDate: str(order.delivery_date),
        source: str(order.source),
        window: order.window ? { from: str(order.window.from), to: str(order.window.to) } : null,
        client: {
            id: str(order.client?.id),
            aquaIds: Array.isArray(order.client?.aqua_ids) ? order.client.aqua_ids.map(str) : [],
            kind: str(order.client?.kind),
            name: str(order.client?.name),
        },
        phone: str(order.phone),
        recipient: order.recipient ? { name: str(order.recipient.name), phone: str(order.recipient.phone) } : null,
        address: {
            text: str(address.text),
            city: str(address.city),
            locality: str(address.locality),
            complex: str(address.complex),
            street: str(address.street),
            house: str(address.house),
            block: str(address.block),
            building: str(address.building),
            entrance: str(address.entrance),
            floor: str(address.floor),
            apartment: str(address.apartment),
            intercom: str(address.intercom),
            gateCode: str(address.gate_code),
            landmark: str(address.landmark),
            needsPass: address.needs_pass === true,
            passHours: str(address.pass_hours),
            lat: numOrNull(address.lat),
            lon: numOrNull(address.lon),
        },
        items: (Array.isArray(order.items) ? order.items : []).map((item) => ({
            code: str(item.code),
            name: str(item.name),
            price: numOrNull(item.price),
            qty: numOrNull(item.qty),
            sum: numOrNull(item.sum),
        })),
        total: numOrNull(order.total),
        payment: {
            method: str(order.payment?.method),
            label: str(order.payment?.label),
            collectMoney: numOrNull(order.payment?.collect_money),
            collectCoupons: numOrNull(order.payment?.collect_coupons),
        },
        empties: numOrNull(order.empties),
        comment: str(order.comment),
        raw: order,
    };
}

/** Один заказ может прийти в ответе дважды — оставляем версию с наибольшим seq */
export function latestBySeq(docs) {
    const byOrderNo = new Map();
    for (const doc of docs) {
        const prev = byOrderNo.get(doc.orderNo);
        if (!prev || doc.seq > prev.seq) byOrderNo.set(doc.orderNo, doc);
    }
    return [...byOrderNo.values()];
}

const isDuplicateKeyOnly = (error) => {
    const writeErrors = error?.writeErrors || error?.result?.writeErrors || [];
    return writeErrors.length > 0 && writeErrors.every((e) => (e.code ?? e.err?.code) === 11000);
};

export const defaultVodoleyOrdersRepository = {
    async acquireLock(now) {
        await VodoleySyncState.updateOne(
            { key: VODOLEY_STATE_KEY },
            { $setOnInsert: { key: VODOLEY_STATE_KEY } },
            { upsert: true }
        );
        return VodoleySyncState.findOneAndUpdate(
            { key: VODOLEY_STATE_KEY, $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }] },
            { $set: { lockedUntil: new Date(now.getTime() + LOCK_MS) } },
            { new: true }
        ).lean();
    },

    async finish(patch) {
        await VodoleySyncState.updateOne({ key: VODOLEY_STATE_KEY }, { $set: { ...patch, lockedUntil: null } });
    },

    /** Обновляет заказ, только если пришёл более новый seq; новый — вставляет */
    async upsertOrders(docs) {
        if (docs.length === 0) return { upserted: 0, modified: 0 };
        const ops = docs.map((doc) => ({
            updateOne: {
                filter: { orderNo: doc.orderNo, seq: { $lt: doc.seq } },
                update: { $set: doc },
                upsert: true,
            },
        }));
        try {
            const result = await VodoleyOrder.bulkWrite(ops, { ordered: false });
            return { upserted: result.upsertedCount || 0, modified: result.modifiedCount || 0 };
        } catch (error) {
            // E11000: у нас уже есть этот заказ с seq не меньше — повтор старой версии, пропускаем
            if (!isDuplicateKeyOnly(error)) throw error;
            const result = error.result || {};
            return {
                upserted: result.upsertedCount ?? result.nUpserted ?? 0,
                modified: result.modifiedCount ?? result.nModified ?? 0,
            };
        }
    },
};

/**
 * @param {{ api?: { fetchOrders(after: number): Promise<any> }, repo?: typeof defaultVodoleyOrdersRepository, now?: () => Date, logger?: Pick<Console, "error"> }} [deps]
 */
export function createVodoleyOrdersSync({
    api = vodoleyApi,
    repo = defaultVodoleyOrdersRepository,
    now = () => new Date(),
    logger = console,
} = {}) {
    return async function syncVodoleyOrders() {
        const startedAt = now();
        const state = await repo.acquireLock(startedAt);
        if (!state) return { ok: false, code: "BUSY", message: "Заказы уже получаются, подождите" };

        const nextAllowedAt = state.nextAllowedAt ? new Date(state.nextAllowedAt) : null;
        if (nextAllowedAt && nextAllowedAt > startedAt) {
            await repo.finish({});
            const waitSec = Math.ceil((nextAllowedAt - startedAt) / 1000);
            return { ok: false, code: "TOO_SOON", waitSec, message: `Повторите через ${waitSec} с` };
        }

        const after = Number.isInteger(state.nextAfter) ? state.nextAfter : 0;
        const minNext = new Date(startedAt.getTime() + VODOLEY_MIN_INTERVAL_MS);
        try {
            const body = await api.fetchOrders(after);
            const docs = latestBySeq(body.orders.map(mapVodoleyOrder));
            const saved = await repo.upsertOrders(docs);
            await repo.finish({
                nextAfter: body.next_after,
                mode: body.mode || null,
                lastSyncAt: now(),
                lastServerTime: body.server_time || null,
                lastError: null,
                nextAllowedAt: minNext,
            });
            return {
                ok: true,
                mode: body.mode || null,
                received: body.orders.length,
                created: saved.upserted,
                updated: saved.modified,
                nextAfter: body.next_after,
                hasMore: body.orders.length >= VODOLEY_PAGE_SIZE,
            };
        } catch (error) {
            const isApiError = error instanceof VodoleyApiError;
            const message = isApiError ? error.message : "Не удалось получить заказы Vodoley";
            if (!isApiError) logger.error("[Vodoley] sync failed:", error?.message || error);
            const retryAt = error?.retryAfterSec ? new Date(startedAt.getTime() + error.retryAfterSec * 1000) : minNext;
            await repo.finish({ lastError: message, nextAllowedAt: retryAt });
            return { ok: false, code: isApiError ? error.code : "INTERNAL", message, lastSeq: error?.lastSeq ?? null };
        }
    };
}

export const syncVodoleyOrders = createVodoleyOrdersSync();

export async function loadVodoleySyncState() {
    const state = await VodoleySyncState.findOne({ key: VODOLEY_STATE_KEY })
        .select("nextAfter mode lastSyncAt lastServerTime lastError")
        .lean();
    return state || { nextAfter: 0, mode: null, lastSyncAt: null, lastServerTime: null, lastError: null };
}

/** Фильтр списка: {deliveryDate?: "YYYY-MM-DD", includeTest?: boolean, status?: string, page?: number} */
export function parseVodoleyOrdersQuery(body = {}) {
    const filter = {};
    if (body.deliveryDate) {
        if (!DAY_RE.test(String(body.deliveryDate))) return { ok: false, message: "Неверная дата доставки" };
        filter.deliveryDate = String(body.deliveryDate);
    }
    if (body.includeTest !== true) filter.test = { $ne: true };
    if (body.status) filter.status = String(body.status);
    const page = Math.max(1, Number.parseInt(body.page, 10) || 1);
    return { ok: true, filter, page };
}

export async function loadVodoleyOrders({ filter, page }) {
    const [orders, total] = await Promise.all([
        VodoleyOrder.find(filter)
            .select("-raw")
            .sort({ deliveryDate: -1, orderNo: -1 })
            .skip((page - 1) * LIST_PAGE_SIZE)
            .limit(LIST_PAGE_SIZE)
            .lean(),
        VodoleyOrder.countDocuments(filter),
    ]);
    return { orders, total, page, totalPages: Math.max(1, Math.ceil(total / LIST_PAGE_SIZE)) };
}

/** После проверки пробного режима Vodoley просит удалить выдуманные заказы */
export async function deleteVodoleyTestOrders() {
    const { deletedCount } = await VodoleyOrder.deleteMany({ test: true });
    return deletedCount;
}
