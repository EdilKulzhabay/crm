/**
 * Покупка недостающих талонов в приложении (клиенты на талонах, paymentMethod "coupon").
 *
 * Талон — предоплаченная бутыль. Оплата Kaspi/Forte с покупкой талонов зачисляет клиенту
 * бутыли (paidBootlesFor19/12), а не деньги: иначе заказ на талонах после оплаты снова
 * отклонялся «Недостаточно оплаченных бутылей». Сколько и почём — считает только сервер
 * по черновику заказа и текущему кошельку клиента; цена — обычная цена клиента (price19/12),
 * снимок сохраняется в счёте/сессии на момент покупки.
 */

/** Новая тара (бутыль без обмена) — те же цены, что списывает createClientOrderCore */
export const NEW_TARE_PRICE = Object.freeze({ b19: 3500, b12: 2500 });

export class CouponPurchaseError extends Error {
    constructor(message) {
        super(message);
        this.name = "CouponPurchaseError";
    }
}

const toCount = (value) => {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/**
 * Обменная и новая тара заказа. emptyBottles не передан (повтор заказа, старые версии) —
 * вся тара обменная, как раньше.
 * @param {{ b12?: number|string, b19?: number|string }} products
 * @param {{ b12?: number, b19?: number } | undefined} emptyBottles
 */
export function computeOrderTare(products, emptyBottles) {
    const exchanged = (volume) =>
        Number.isFinite(Number(emptyBottles?.[volume]))
            ? Math.max(0, Number(emptyBottles[volume]))
            : Number(products?.[volume] || 0);
    const exchangedB19 = exchanged("b19");
    const exchangedB12 = exchanged("b12");
    const newTareB19 = Math.max(0, Number(products?.b19 || 0) - exchangedB19);
    const newTareB12 = Math.max(0, Number(products?.b12 || 0) - exchangedB12);
    return {
        exchangedB19,
        exchangedB12,
        tareSum: newTareB19 * NEW_TARE_PRICE.b19 + newTareB12 * NEW_TARE_PRICE.b12,
    };
}

/**
 * Сколько талонов не хватает на заказ и сколько заплатить.
 * amount = талоны + недостающие деньги на новую тару (её талоны не покрывают, она с баланса).
 * @returns {{ b19: number, b12: number, price19: number, price12: number, couponAmount: number, amount: number } | null}
 *   null — талонов хватает, покупать нечего
 * @throws {CouponPurchaseError} клиент не на талонах или у него не указана цена
 */
export function planCouponPurchase({ client, draft }) {
    if (client?.paymentMethod !== "coupon") {
        throw new CouponPurchaseError("Покупка талонов доступна только при оплате талонами");
    }
    const b19 = Math.max(0, toCount(draft?.products?.b19) - Math.max(0, Number(client.paidBootlesFor19) || 0));
    const b12 = Math.max(0, toCount(draft?.products?.b12) - Math.max(0, Number(client.paidBootlesFor12) || 0));
    if (b19 + b12 === 0) return null;

    const price19 = Number(client.price19) || 0;
    const price12 = Number(client.price12) || 0;
    if ((b19 > 0 && price19 <= 0) || (b12 > 0 && price12 <= 0)) {
        throw new CouponPurchaseError("Для вашего профиля не указана цена воды. Обратитесь в офис.");
    }

    const couponAmount = b19 * price19 + b12 * price12;
    const { tareSum } = computeOrderTare(draft.products, draft.emptyBottles);
    const tareMoney = Math.max(0, tareSum - Math.max(0, Number(client.balance) || 0));
    return { b19, b12, price19, price12, couponAmount, amount: couponAmount + tareMoney };
}

/** Снимок для ApiPayInvoice / PaymentSession (amount — отдельно, это сумма платежа) */
export function toStoredCouponPurchase(plan) {
    if (!plan) return null;
    const { b19, b12, price19, price12, couponAmount } = plan;
    return { b19, b12, price19, price12, couponAmount };
}

/**
 * $inc клиенту при зачислении оплаты: покупка талонов — бутыли, остаток (тара, округление) — на баланс.
 * Оплачено меньше стоимости талонов (не должно быть: сумму задаёт сервер) — всё на баланс.
 * @param {number} amount оплаченная сумма
 * @param {{ b19: number, b12: number, couponAmount: number } | null | undefined} couponPurchase
 * @returns {Record<string, number>}
 */
export function buildPaymentCreditInc(amount, couponPurchase) {
    const paid = Number(amount) || 0;
    if (!couponPurchase || paid < Number(couponPurchase.couponAmount)) {
        return { balance: paid };
    }
    const inc = {};
    if (couponPurchase.b19 > 0) inc.paidBootlesFor19 = couponPurchase.b19;
    if (couponPurchase.b12 > 0) inc.paidBootlesFor12 = couponPurchase.b12;
    const rest = Math.round((paid - Number(couponPurchase.couponAmount)) * 100) / 100;
    if (rest > 0) inc.balance = rest;
    return inc;
}

/** Журнал операций клиента (как при ручной правке в CRM), oldValue — из результата $inc */
export function buildCreditOperationLogs({ clientId, inc, updatedClient, changedBy, reason }) {
    return Object.entries(inc).map(([field, delta]) => ({
        client: clientId,
        field,
        oldValue: Number(updatedClient?.[field] || 0) - delta,
        newValue: Number(updatedClient?.[field] || 0),
        changedBy,
        reason,
    }));
}

/**
 * Покупка талонов из запроса приложения: черновик заказа на талонах обязателен,
 * сколько купить — считаем по текущему кошельку клиента из базы.
 * @param {{ ClientModel: { findById: Function }, clientId: string, draft: object | null }} params
 * @throws {CouponPurchaseError}
 */
export async function resolveCouponPurchase({ ClientModel, clientId, draft }) {
    if (!draft || draft.opForm !== "coupon") {
        throw new CouponPurchaseError("Не удалось определить заказ для покупки талонов");
    }
    const client = await ClientModel.findById(clientId)
        .select("paymentMethod paidBootlesFor19 paidBootlesFor12 price19 price12 balance")
        .lean();
    if (!client) throw new CouponPurchaseError("Клиент не найден");
    const plan = planCouponPurchase({ client, draft });
    if (!plan) throw new CouponPurchaseError("Талонов уже хватает на этот заказ — оформите его ещё раз");
    return plan;
}
