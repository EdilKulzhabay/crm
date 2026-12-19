/**
 * Черновик заказа, который сервер создаёт сам сразу после зачисления оплаты (Kaspi — ApiPayInvoice,
 * Forte — PaymentSession). Формат — тело addOrderClientMobile; clientId берётся из счёта/сессии,
 * а не из черновика.
 */

/** Минимальная проверка формы: остальное проверит createClientOrderCore при создании заказа */
export function isValidPendingOrderDraft(draft) {
    return Boolean(
        draft &&
            typeof draft === "object" &&
            draft.address &&
            typeof draft.address === "object" &&
            draft.products &&
            typeof draft.products === "object" &&
            (draft.opForm === "credit" || draft.opForm === "coupon")
    );
}

/** Черновик без clientId: заказ создаётся только на владельца оплаты */
export function toStoredPendingOrderDraft(draft) {
    if (!isValidPendingOrderDraft(draft)) return null;
    const { clientId: _ignored, ...rest } = draft;
    return rest;
}

/** Счёт или сессия принадлежит клиенту из токена */
export function isOwnedByClient(ownerId, userId) {
    return ownerId != null && userId != null && String(ownerId) === String(userId);
}
