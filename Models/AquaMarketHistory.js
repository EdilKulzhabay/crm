import mongoose from "mongoose";
import { REALIZED_ACTION } from "../utils/realizedBottles.js";
import { EMPTY_SHORTFALL_ACTION } from "../utils/orderEmptyBottles.js";

const AquaMarketHistoryScheme = new mongoose.Schema(
    {
        aquaMarket: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "AquaMarket"
        },
        actionType: {
            type: String,
            enum: ["giving", "receiving", "fill", "pickup", "franchiseeFill", "franchiseeEmptyPickup", "franchiseeFullPickup", REALIZED_ACTION, EMPTY_SHORTFALL_ACTION]
        },
        franchisee: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },
        bottles: {
            b12: { type: Number, default: 0 },
            b19: { type: Number, default: 0 }
        },
        emptyBottles: {
            b12: { type: Number, default: 0 },
            b19: { type: Number, default: 0 }
        },
        courierAggregator: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "CourierAggregator"
        },
        // Для "realized" и "emptyShortfall": заказ, который закрыл курьер
        order: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            default: null
        },
        amount: { type: Number, default: 0 },
        paymentType: { type: String, enum: ["kaspi", "cash", null], default: null }
    },
    {
        timestamps: true
    }
)

// Аналитика по периоду и типу действия (выдача курьерам, самовывоз)
AquaMarketHistoryScheme.index({ actionType: 1, createdAt: 1 })
// История и подсказка по реализованным для аквамаркетов франчайзи за период
AquaMarketHistoryScheme.index({ aquaMarket: 1, actionType: 1, createdAt: 1 })

export default mongoose.model("AquaMarketHistory", AquaMarketHistoryScheme)
