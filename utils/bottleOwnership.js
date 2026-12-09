/**
 * Чьи бутыли где лежат (курьеры и аквамаркеты).
 *
 * Владелец бутыли — аквамаркет, из которого её впервые взял курьер (и его франчайзи);
 * aquaMarketId = null — бутыли цеха (полные не из аквамаркета, пустые сверх доставленных полных).
 *
 * - Курьер: bottleQueue — полные по владельцам (FIFO, по ней считается «реализовано»),
 *   emptyQueue — пустые по владельцам. Партия: { aquaMarketId, franchiseeId, b12, b19 }.
 * - Аквамаркет: foreignStock — чужие бутыли { aquaMarketId, franchiseeId, full, empty }.
 *   Свои = общий остаток (full/empty) − чужие. Чужие не могут превышать общий остаток:
 *   если остаток уменьшился мимо этого учёта (франчайзи забрал, самовывоз, правка в CRM),
 *   первыми считаются израсходованными свои, затем — самые поздние чужие (normalizeForeignStock).
 * - Выдача курьеру: сначала чужие, затем свои. Приём от курьера: сначала партии этого аквамаркета.
 */

import mongoose from "mongoose";

export const SIZES = Object.freeze(["b12", "b19"]);
const KINDS = Object.freeze(["full", "empty"]);
const MAX_BOTTLES = 100000;
const MAX_LOTS = 100;

export class BottleLotsInputError extends Error {
    constructor(message) {
        super(message);
        this.name = "BottleLotsInputError";
        this.statusCode = 400;
    }
}

const count = (value) => Math.max(0, Math.trunc(Number(value) || 0));
const idOf = (value) => (value == null || value === "" ? null : String(value));
const pairOf = (value) => ({ b12: count(value?.b12), b19: count(value?.b19) });
const hasBottles = (pair) => pair.b12 > 0 || pair.b19 > 0;
const isSameOwner = (a, b) => idOf(a.aquaMarketId) === idOf(b.aquaMarketId);

const toLot = (entry) => ({
    aquaMarketId: entry?.aquaMarketId ?? null,
    franchiseeId: entry?.franchiseeId ?? null,
    ...pairOf(entry),
});

const toForeign = (entry) => ({
    aquaMarketId: entry?.aquaMarketId ?? null,
    franchiseeId: entry?.franchiseeId ?? null,
    full: pairOf(entry?.full),
    empty: pairOf(entry?.empty),
});

const hasForeignBottles = (entry) => hasBottles(entry.full) || hasBottles(entry.empty);

/** Партия бутылей цеха */
export const departmentLot = (pair) => ({ aquaMarketId: null, franchiseeId: null, ...pairOf(pair) });

/** Сливает партии одного владельца, сохраняя порядок первого появления */
export function mergeLots(lots) {
    return lots.reduce((merged, raw) => {
        const lot = toLot(raw);
        if (!hasBottles(lot)) return merged;
        const index = merged.findIndex((existing) => isSameOwner(existing, lot));
        if (index === -1) return [...merged, lot];
        const existing = merged[index];
        const combined = { ...existing, b12: existing.b12 + lot.b12, b19: existing.b19 + lot.b19 };
        return merged.map((item, i) => (i === index ? combined : item));
    }, []);
}

/**
 * Забирает counts из очереди: FIFO по каждому объёму, партии preferredMarketId — первыми.
 * @returns {{ taken: object[], queue: object[], unmatched: {b12: number, b19: number} }}
 */
export function takeFromQueue(queue, counts, preferredMarketId = null) {
    const remaining = pairOf(counts);
    const work = (queue || []).map(toLot);
    const preferred = idOf(preferredMarketId);
    const order = preferred === null
        ? work
        : [...work.filter((lot) => idOf(lot.aquaMarketId) === preferred), ...work.filter((lot) => idOf(lot.aquaMarketId) !== preferred)];

    const taken = [];
    for (const lot of order) {
        const part = { b12: Math.min(remaining.b12, lot.b12), b19: Math.min(remaining.b19, lot.b19) };
        if (!hasBottles(part)) continue;
        // lot — локальная копия из work, исходная очередь не меняется
        lot.b12 -= part.b12;
        lot.b19 -= part.b19;
        remaining.b12 -= part.b12;
        remaining.b19 -= part.b19;
        taken.push({ aquaMarketId: lot.aquaMarketId, franchiseeId: lot.franchiseeId, ...part });
    }

    return { taken: mergeLots(taken), queue: work.filter(hasBottles), unmatched: remaining };
}

/** Чужие ≤ общего остатка: излишек снимается с самых поздних записей */
export function normalizeForeignStock(foreignStock, totals) {
    const entries = (foreignStock || []).map(toForeign);
    for (const kind of KINDS) {
        for (const size of SIZES) {
            let excess = entries.reduce((sum, entry) => sum + entry[kind][size], 0) - count(totals?.[kind]?.[size]);
            for (let i = entries.length - 1; i >= 0 && excess > 0; i -= 1) {
                const cut = Math.min(excess, entries[i][kind][size]);
                entries[i] = { ...entries[i], [kind]: { ...entries[i][kind], [size]: entries[i][kind][size] - cut } };
                excess -= cut;
            }
        }
    }
    return entries.filter(hasForeignBottles);
}

/** Добавляет партии (full или empty) в чужие; партии самого аквамаркета — его собственные */
export function addToForeign(foreignStock, lots, kind, selfMarketId) {
    return lots.map(toLot).reduce((stock, lot) => {
        if (!hasBottles(lot) || idOf(lot.aquaMarketId) === idOf(selfMarketId)) return stock;
        const index = stock.findIndex((entry) => isSameOwner(entry, lot));
        const base = index === -1 ? toForeign({ aquaMarketId: lot.aquaMarketId, franchiseeId: lot.franchiseeId }) : stock[index];
        const updated = { ...base, [kind]: { b12: base[kind].b12 + lot.b12, b19: base[kind].b19 + lot.b19 } };
        return index === -1 ? [...stock, updated] : stock.map((entry, i) => (i === index ? updated : entry));
    }, (foreignStock || []).map(toForeign));
}

/** Выдача полных: сначала чужие (по порядку записей), остаток — свои */
function takeFullForeignFirst(foreignStock, counts) {
    const remaining = pairOf(counts);
    const taken = [];
    const stock = foreignStock.map((entry) => {
        const part = { b12: Math.min(remaining.b12, entry.full.b12), b19: Math.min(remaining.b19, entry.full.b19) };
        if (!hasBottles(part)) return entry;
        remaining.b12 -= part.b12;
        remaining.b19 -= part.b19;
        taken.push({ aquaMarketId: entry.aquaMarketId, franchiseeId: entry.franchiseeId, ...part });
        return { ...entry, full: { b12: entry.full.b12 - part.b12, b19: entry.full.b19 - part.b19 } };
    });
    return { taken, foreignStock: stock, own: remaining };
}

/**
 * Обмен бутылями курьер ↔ аквамаркет: новые очереди курьера и разбивка чужих в аквамаркете.
 * @param {{ market: object, courier: {bottleQueue?: object[], emptyQueue?: object[]},
 *           giveFull?: object, receiveFull?: object, receiveEmpty?: object,
 *           stockAfter: {full: object, empty: object} }} params  stockAfter — общий остаток после операции
 */
export function planCourierExchange({ market, courier, giveFull, receiveFull, receiveEmpty, stockAfter }) {
    const before = normalizeForeignStock(market.foreignStock, { full: market.full, empty: market.empty });

    const give = takeFullForeignFirst(before, giveFull);
    const ownLot = { aquaMarketId: market._id, franchiseeId: market.franchisee ?? null, ...give.own };
    const givenLots = mergeLots([...give.taken, ownLot]);

    const fullBack = takeFromQueue(courier.bottleQueue, receiveFull, market._id);
    const emptyBack = takeFromQueue(courier.emptyQueue, receiveEmpty);

    const withFull = addToForeign(give.foreignStock, [...fullBack.taken, departmentLot(fullBack.unmatched)], "full", market._id);
    const withEmpty = addToForeign(withFull, [...emptyBack.taken, departmentLot(emptyBack.unmatched)], "empty", market._id);

    return {
        foreignStock: normalizeForeignStock(withEmpty, stockAfter),
        bottleQueue: [...fullBack.queue, ...givenLots],
        emptyQueue: emptyBack.queue,
    };
}

/**
 * Пустые, собранные курьером с заказа: владельцам доставленных бутылей (до доставленного количества,
 * FIFO как «реализовано»), остаток — цеху.
 * @param {{ updates: object[], empties: object }} params updates — раскладка доставленного (deductBottleQueue)
 */
export function allocateCollectedEmpties({ updates, empties }) {
    const remaining = pairOf(empties);
    const owned = updates.map((update) => {
        const part = { b12: Math.min(remaining.b12, count(update.b12)), b19: Math.min(remaining.b19, count(update.b19)) };
        remaining.b12 -= part.b12;
        remaining.b19 -= part.b19;
        return { aquaMarketId: update.aquaMarketId ?? null, franchiseeId: update.franchiseeId ?? null, ...part };
    });
    return mergeLots([...owned, departmentLot(remaining)]);
}

/** Сумма партий франчайзи (lots — партии очередей или пары из foreignStock) */
export function summarizeFranchiseeLots(lots, franchiseeId) {
    const target = idOf(franchiseeId);
    return lots
        .filter((lot) => idOf(lot.franchiseeId) === target)
        .reduce((sum, lot) => ({ b12: sum.b12 + count(lot.b12), b19: sum.b19 + count(lot.b19) }), { b12: 0, b19: 0 });
}

/** Сколько бутылей франчайзи лежит в чужом аквамаркете (разбивка нормализуется по остатку) */
export function foreignHoldingsOf(market, franchiseeId) {
    const entries = normalizeForeignStock(market.foreignStock, { full: market.full, empty: market.empty });
    return {
        full: summarizeFranchiseeLots(entries.map((entry) => ({ franchiseeId: entry.franchiseeId, ...entry.full })), franchiseeId),
        empty: summarizeFranchiseeLots(entries.map((entry) => ({ franchiseeId: entry.franchiseeId, ...entry.empty })), franchiseeId),
    };
}

// ─── Ввод суперадмина ───────────────────────────────────────────────────────

function parseCount(value, label) {
    if (value === undefined || value === null || value === "") return 0;
    const number = Number(value);
    if (!Number.isInteger(number) || number < 0 || number > MAX_BOTTLES) {
        throw new BottleLotsInputError(`${label}: целое число от 0 до ${MAX_BOTTLES}`);
    }
    return number;
}

const parsePair = (value, label) => ({ b12: parseCount(value?.b12, `${label} 12,5 л`), b19: parseCount(value?.b19, `${label} 18,9 л`) });

function parseOwner(value) {
    const id = idOf(value);
    if (id === null) return null;
    if (!mongoose.isValidObjectId(id)) throw new BottleLotsInputError("Неверный владелец бутылей");
    return id;
}

function parseRows(input) {
    if (!Array.isArray(input)) throw new BottleLotsInputError("Неверный формат списка бутылей");
    if (input.length > MAX_LOTS) throw new BottleLotsInputError(`Не больше ${MAX_LOTS} строк`);
    return input;
}

/** Очередь курьера из CRM: [{ aquaMarketId | null (цех), b12, b19 }], franchiseeId подставляет сервер */
export function parseQueueInput(input) {
    return parseRows(input)
        .map((row) => ({ aquaMarketId: parseOwner(row?.aquaMarketId), ...parsePair(row, "Количество") }))
        .filter(hasBottles);
}

/** Чужие бутыли аквамаркета из CRM: [{ aquaMarketId | null (цех), full, empty }], записи одного владельца сливаются */
export function parseForeignStockInput(input) {
    return parseRows(input)
        .map((row) => ({ aquaMarketId: parseOwner(row?.aquaMarketId), full: parsePair(row?.full, "Полные"), empty: parsePair(row?.empty, "Пустые") }))
        .reduce((merged, row) => {
            if (!hasForeignBottles(row)) return merged;
            const index = merged.findIndex((entry) => isSameOwner(entry, row));
            if (index === -1) return [...merged, row];
            const existing = merged[index];
            const combined = {
                ...existing,
                full: { b12: existing.full.b12 + row.full.b12, b19: existing.full.b19 + row.full.b19 },
                empty: { b12: existing.empty.b12 + row.empty.b12, b19: existing.empty.b19 + row.empty.b19 },
            };
            return merged.map((entry, i) => (i === index ? combined : entry));
        }, []);
}

/** Сумма чужих по виду (для проверки «не больше общего остатка») */
export function sumForeign(foreignStock, kind) {
    return (foreignStock || []).reduce((sum, entry) => ({
        b12: sum.b12 + count(entry[kind]?.b12),
        b19: sum.b19 + count(entry[kind]?.b19),
    }), { b12: 0, b19: 0 });
}
