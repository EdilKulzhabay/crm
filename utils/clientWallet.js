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
