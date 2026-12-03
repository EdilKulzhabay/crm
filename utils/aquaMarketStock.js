import mongoose from "mongoose";
import { BottleInputError, MAX_BOTTLES_PER_OPERATION } from "./departmentBottles.js";

/**
 * Правила склада аквамаркета (full / empty {b12, b19}) для приложения Franchisee.
 * Списание — только атомарным findOneAndUpdate с фильтром stockFilter ($gte),
 * чтобы два одновременных запроса не увели остаток в минус.
 */

export const PAYMENT_TYPES = Object.freeze(["cash", "kaspi"]);
export const MAX_PICKUP_AMOUNT = 10_000_000;
const BOTTLE_SIZES = Object.freeze(["b12", "b19"]);

const isPlainObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

const toCount = (value) => {
    if (value === undefined || value === null || value === "") return 0;
    const count = Number(value);
    return Number.isInteger(count) && count >= 0 && count <= MAX_BOTTLES_PER_OPERATION ? count : null;
};

/**
 * @param {unknown} value — {b12, b19} из запроса
 * @param {string} label — название поля для сообщения об ошибке
 * @returns {{b12: number, b19: number}}
 */
export function parseBottlePair(value, label) {
    if (value === undefined || value === null) return { b12: 0, b19: 0 };
    if (!isPlainObject(value)) throw new BottleInputError(`${label}: неверный формат`);
    const pair = { b12: toCount(value.b12), b19: toCount(value.b19) };
    if (pair.b12 === null || pair.b19 === null) {
        throw new BottleInputError(`${label}: количество должно быть целым числом от 0 до ${MAX_BOTTLES_PER_OPERATION}`);
    }
    return pair;
}

export const pairTotal = (pair) => pair.b12 + pair.b19;

/** @returns {string|null} id курьера или null, если не передан */
export function parseOptionalCourierId(value) {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string" || !/^[a-f\d]{24}$/i.test(value) || !mongoose.Types.ObjectId.isValid(value)) {
        throw new BottleInputError("Неверный курьер");
    }
    return value;
}

export function parsePaymentType(value) {
    if (value === undefined || value === null) return "cash";
    if (!PAYMENT_TYPES.includes(value)) throw new BottleInputError("Неверный способ оплаты");
    return value;
}

export function parsePickupAmount(value) {
    if (value === undefined || value === null || value === "") return 0;
    const amount = Number(value);
    if (!Number.isInteger(amount) || amount < 0 || amount > MAX_PICKUP_AMOUNT) {
        throw new BottleInputError("Неверная сумма оплаты");
    }
    return amount;
}

/** Фильтр «остатка field хватает на pair» (размеры с 0 не проверяются) */
export function stockFilter(id, field, pair, extra = {}) {
    const filter = { _id: id, ...extra };
    for (const size of BOTTLE_SIZES) {
        if (pair[size] > 0) filter[`${field}.${size}`] = { $gte: pair[size] };
    }
    return filter;
}

/** {"full.b12": sign*b12, "full.b19": sign*b19} */
export const incFor = (field, pair, sign) => ({
    [`${field}.b12`]: sign * pair.b12,
    [`${field}.b19`]: sign * pair.b19,
});

export const isInvoicePaid = (status) => status === "paid" || status === "completed";

/**
 * Обмен бутылями между франчайзи и его аквамаркетом (приложение Franchisee).
 * source — откуда списываем атомарно с проверкой остатка ($gte); получателю добавляем,
 * при сбое списание откатывается.
 */
const FRANCHISEE_ACTION_FLOWS = Object.freeze({
    fill: Object.freeze({
        source: "user", userField: "fullBottles", marketField: "full",
        historyAction: "franchiseeFill", shortageMessage: "Недостаточно полных бутылей на складе",
    }),
    takeEmpty: Object.freeze({
        source: "market", userField: "emptyBottles", marketField: "empty",
        historyAction: "franchiseeEmptyPickup", shortageMessage: "Недостаточно пустых бутылей в аквамаркете",
    }),
    takeFull: Object.freeze({
        source: "market", userField: "fullBottles", marketField: "full",
        historyAction: "franchiseeFullPickup", shortageMessage: "Недостаточно полных бутылей в аквамаркете",
    }),
});

/** @returns {{source: "user"|"market", userField: string, marketField: string, historyAction: string, shortageMessage: string}} */
export function franchiseeActionFlow(actionType) {
    if (typeof actionType !== "string" || !Object.hasOwn(FRANCHISEE_ACTION_FLOWS, actionType)) {
        throw new BottleInputError("Неверный тип действия");
    }
    return { ...FRANCHISEE_ACTION_FLOWS[actionType] };
}
