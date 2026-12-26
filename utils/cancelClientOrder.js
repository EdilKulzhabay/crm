import Client from "../Models/Client.js";
import Order from "../Models/Order.js";
import { FINISHED_ORDER_STATUSES } from "./orderCourierAssignment.js";

/** Сколько вернуть на кошелёк за отменённый заказ; null — оплаты с кошелька не было */
export function buildCancelRefundInc(order) {
    if (order.paymentMethod === "balance") {
        const sum = Number(order.sum) || 0;
        return sum > 0 ? { balance: sum } : null;
    }
    if (order.paymentMethod !== "coupon") return null;
    const b12 = Number(order.products?.b12) || 0;
    const b19 = Number(order.products?.b19) || 0;
    const inc = { ...(b12 > 0 && { paidBootlesFor12: b12 }), ...(b19 > 0 && { paidBootlesFor19: b19 }) };
    return Object.keys(inc).length > 0 ? inc : null;
}

const defaultRepository = {
    /** Атомарно: из двух одновременных отмен заказ получит только одна, возврат — один */
    claimCancel: (orderId, clientId, reason) =>
        Order.findOneAndUpdate(
            { _id: orderId, client: clientId, status: { $nin: FINISHED_ORDER_STATUSES } },
            { $set: { status: "cancelled", reason, cancelledBy: "client" } },
            { new: true }
        ),
    findOrder: (orderId, clientId) => Order.findOne({ _id: orderId, client: clientId }),
    refund: (clientId, inc) => Client.updateOne({ _id: clientId }, { $inc: inc }),
};

/**
 * Отмена заказа клиентом. Повторная отмена ничего не возвращает второй раз.
 * @returns {Promise<{ result: "cancelled" | "already_cancelled" | "finished" | "not_found", order: object | null }>}
 */
export async function cancelClientOrder({ orderId, clientId, reason }, repo = defaultRepository) {
    const order = await repo.claimCancel(orderId, clientId, String(reason ?? ""));
    if (!order) {
        const existing = await repo.findOrder(orderId, clientId);
        if (!existing) return { result: "not_found", order: null };
        return { result: existing.status === "cancelled" ? "already_cancelled" : "finished", order: existing };
    }
    const inc = buildCancelRefundInc(order);
    if (inc) {
        try {
            await repo.refund(clientId, inc);
        } catch (error) {
            // Заказ уже отменён: без этой строки потерянный возврат никто не заметит
            console.error("[cancelClientOrder] возврат не выполнен, вернуть вручную:", { orderId, clientId, inc });
            throw error;
        }
    }
    return { result: "cancelled", order };
}
