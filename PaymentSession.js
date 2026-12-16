import mongoose from "mongoose";

const PaymentSessionSchema = new mongoose.Schema(
    {
        orderId: { type: String, required: true, unique: true },
        clientId: { type: mongoose.Schema.Types.ObjectId, ref: "Client", required: true },
        amount: { type: Number, required: true },
        currency: { type: String, default: "KZT" },
        status: { type: String, default: "pending", enum: ["pending", "success", "fail"] },
        coInvId: { type: String },
        /** Старые сессии без поля — PayPlus */
        provider: { type: String, enum: ["payplus", "forte"], default: "payplus" },
        /** ForteBank e-Commerce (utils/forteClient.js): id и пароль заказа нужны для getOrder */
        forteOrderId: { type: String },
        fortePassword: { type: String, select: false },
        /** Последний статус от банка: Preparing, FullyPaid, Declined… */
        forteStatus: { type: String },
        /** Когда последний раз спрашивали банк */
        forteCheckedAt: { type: Date },
    },
    { timestamps: true }
);

// Фоновая сверка незавершённых оплат Forte (utils/forteSessionsWatcher.js)
PaymentSessionSchema.index({ provider: 1, status: 1, createdAt: 1 });

export default mongoose.model("PaymentSession", PaymentSessionSchema);
