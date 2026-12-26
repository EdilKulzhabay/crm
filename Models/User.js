import mongoose from "mongoose";
import { hideSecrets } from "../utils/hideSecrets.js";

const UserSchema = new mongoose.Schema(
    {
        userName: {
            type: String,
            required: true,
        },
        fullName: {
            type: String,
            required: true,
        },
        password: {
            type: String,
            required: true,
        },
        phone: {
            type: String,
            required: true,
        },
        mail: {
            type: String,
            required: true,
        },
        role: {
            type: String,
            required: true,
            default: "admin",
        },
        status: {
            type: String,
            default: "active",
        },
        notificationStatus: {
            type: String,
            default: "active",
        },
        notificationTypes: [],
        // Франчайзи: сколько полных бутылей ещё может забрать в цехе (может быть < 0 — выдали больше лимита).
        // См. utils/departmentBottles.js
        b12kol: {
            type: Number,
            default: 0
        },
        b19kol: {
            type: Number,
            default: 0
        },
        notificationPushTokens: {
            type: [String],
            default: []
        },
        isBussinessCenter: {
            type: Boolean,
            default: false
        },
        fullBottles: {
            b12: { type: Number, default: 0 },
            b19: { type: Number, default: 0 }
        },
        emptyBottles: {
            b12: { type: Number, default: 0 },
            b19: { type: Number, default: 0 }
        },
        // Франчайзи: сколько бракованных бутылей сдал в цех за всё время (операции defect)
        defective: {
            b12: { type: Number, default: 0 },
            b19: { type: Number, default: 0 }
        },
        // Бутыли, которые клиенты не вернули курьерам (пустых меньше полных) — компания возмещает франчайзи
        bottlesToCompensate: {
            b12: { type: Number, default: 0 },
            b19: { type: Number, default: 0 }
        },
        aquaMarkets: [{
            type: mongoose.Schema.Types.ObjectId,
            ref: "AquaMarket"
        }]
    },
    {
        timestamps: true,
    }
);

UserSchema.plugin(hideSecrets);

export default mongoose.model("User", UserSchema);
