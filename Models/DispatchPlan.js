import mongoose from "mongoose";

const PLAN_TTL_SECONDS = 60 * 60 * 24 * 30;

const BottlesSchema = {
    b12: { type: Number, default: 0 },
    b19: { type: Number, default: 0 },
};

/**
 * План распределения заказов от ИИ-диспетчера (Mac mini). Только для просмотра на /aggregatorAction2:
 * заказы и курьеров он не меняет.
 */
const DispatchPlanSchema = new mongoose.Schema(
    {
        /** День заказов (Алматы), YYYY-MM-DD */
        date: { type: String, required: true },
        /** Какая модель составила план */
        agentModel: { type: String, default: "" },
        summary: { type: String, default: "" },
        routes: [{
            _id: false,
            courierId: { type: mongoose.Schema.Types.ObjectId, ref: "CourierAggregator", required: true },
            /** Где был курьер, когда план пришёл */
            startPoint: { lat: { type: Number }, lon: { type: Number } },
            reason: { type: String, default: "" },
            stops: [{
                _id: false,
                type: { type: String, enum: ["order", "aquaMarket"], required: true },
                orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
                /** У кого заказ был, когда план пришёл; нет — не был назначен */
                previousCourierId: { type: mongoose.Schema.Types.ObjectId, ref: "CourierAggregator" },
                aquaMarketId: { type: mongoose.Schema.Types.ObjectId, ref: "AquaMarket" },
                /** Сколько полных взять в аквамаркете */
                take: BottlesSchema,
                reason: { type: String, default: "" },
            }],
        }],
        unassigned: [{
            _id: false,
            orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true },
            reason: { type: String, default: "" },
        }],
        /** Ошибки плана, которые нашёл сервер (не хватает воды, курьер не на линии) */
        warnings: { type: [String], default: [] },
    },
    { timestamps: true }
);

DispatchPlanSchema.index({ date: 1, createdAt: -1 });
DispatchPlanSchema.index({ createdAt: 1 }, { expireAfterSeconds: PLAN_TTL_SECONDS });

export default mongoose.model("DispatchPlan", DispatchPlanSchema);
