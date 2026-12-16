import mongoose from "mongoose";

/**
 * Состояние получения заказов Vodoley (один документ, key = "orders").
 * nextAfter — next_after из последнего успешно сохранённого ответа; lockedUntil — защита
 * от двух одновременных нажатий; nextAllowedAt — не чаще раза в 10 с и Retry-After после 429.
 */
const VodoleySyncStateSchema = new mongoose.Schema(
    {
        key: { type: String, required: true, unique: true },
        nextAfter: { type: Number, default: 0 },
        mode: { type: String, default: null },
        lastSyncAt: { type: Date, default: null },
        lastServerTime: { type: String, default: null },
        lastError: { type: String, default: null },
        lockedUntil: { type: Date, default: null },
        nextAllowedAt: { type: Date, default: null },
    },
    { timestamps: true }
);

export default mongoose.model("VodoleySyncState", VodoleySyncStateSchema);
