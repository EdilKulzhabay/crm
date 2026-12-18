import mongoose from "mongoose";

/** Сколько храним диагностику платёжной страницы — только на время разбора проблемы */
const DIAGNOSTIC_TTL_SECONDS = 30 * 24 * 60 * 60;

/** Событие с платёжной страницы в приложении (utils/paymentDiagnostics.js) */
const PaymentDiagnosticSchema = new mongoose.Schema(
    {
        client: { type: mongoose.Schema.Types.ObjectId, ref: "Client", required: true },
        /** PaymentSession.orderId (FB…), если сессия уже создана */
        orderId: { type: String, default: null },
        provider: { type: String, default: "forte" },
        type: { type: String, required: true },
        at: { type: Date, required: true },
        data: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    { timestamps: true }
);

PaymentDiagnosticSchema.index({ createdAt: 1 }, { expireAfterSeconds: DIAGNOSTIC_TTL_SECONDS });
PaymentDiagnosticSchema.index({ client: 1, createdAt: -1 });
PaymentDiagnosticSchema.index({ orderId: 1 });

export default mongoose.model("PaymentDiagnostic", PaymentDiagnosticSchema);
