/**
 * Кошелёк клиента: баланс (₸) и оплаченные бутыли.
 *
 * Клиенты с формой оплаты «Постоплата» (Client.opForm "postpay") платят потом —
 * заказ из приложения не блокируется нехваткой, баланс и бутыли уходят в минус.
 */
export const POSTPAY_OP_FORM = "postpay";

/**
 * @param {{ opForm?: string } | null | undefined} client
 * @returns {boolean}
 */
export function clientAllowsNegativeWallet(client) {
    return client?.opForm === POSTPAY_OP_FORM;
}

/** Бонус клиенту за каждый заказ из приложения */
export const ORDER_BONUS = 50;

/**
 * $inc клиенту при создании заказа из приложения: бонус, счётчик заказов и списание.
 * Баланс списывается при оплате с баланса; при талонах — бутыли, а новая тара — с баланса.
 * @param {{ paymentMethod: string, products: { b12?: number|string, b19?: number|string }, sum: number, tareSum: number }} params
 * @returns {Record<string, number>}
 */
export function buildOrderWalletInc({ paymentMethod, products, sum, tareSum }) {
    const inc = { bonus: ORDER_BONUS, appOrdersPlacedCount: 1 };
    if (paymentMethod === "balance") {
        inc.balance = -Number(sum);
    }
    if (paymentMethod === "coupon") {
        const b12 = Number(products?.b12) || 0;
        const b19 = Number(products?.b19) || 0;
        if (b12 > 0) inc.paidBootlesFor12 = -b12;
        if (b19 > 0) inc.paidBootlesFor19 = -b19;
        if (tareSum > 0) inc.balance = -Number(tareSum);
    }
    return inc;
}
