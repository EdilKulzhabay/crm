/** Пауза между завершениями заказов: курьеры по ошибке закрывали два похожих адреса подряд */
export const ORDER_COMPLETION_COOLDOWN_MS = 5 * 60 * 1000;
export const ORDER_COMPLETION_COOLDOWN_CODE = "ORDER_COMPLETION_COOLDOWN";

const formatRemaining = (ms) => {
    const totalSeconds = Math.ceil(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return [minutes > 0 && `${minutes} мин`, seconds > 0 && `${seconds} сек`].filter(Boolean).join(" ");
};

/**
 * Прошло ли достаточно времени с прошлого завершённого заказа курьера.
 * @param {Date | null | undefined} lastCompletedAt
 * @param {Date} [now]
 * @returns {null | { code: string, message: string, retryAfterSeconds: number }} null — завершать можно
 */
export function checkCompletionCooldown(lastCompletedAt, now = new Date()) {
    if (!lastCompletedAt) return null;

    const remainingMs = lastCompletedAt.getTime() + ORDER_COMPLETION_COOLDOWN_MS - now.getTime();
    if (remainingMs <= 0) return null;

    return {
        code: ORDER_COMPLETION_COOLDOWN_CODE,
        message: `Вы недавно завершили другой заказ. Этот можно завершить через ${formatRemaining(remainingMs)}. Проверьте, что адрес правильный`,
        retryAfterSeconds: Math.ceil(remainingMs / 1000),
    };
}
