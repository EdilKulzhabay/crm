import mongoose from "mongoose";

/**
 * Заказ Vodoley (Алматы), полученный из их выдачи GET /api/partner/v1/orders.
 * Уникален по orderNo: изменённый заказ приходит снова с новым seq и перезаписывает прежний
 * (только если seq больше сохранённого — старый повтор не затирает новое состояние).
 * В наши Order не превращается: страница CRM «Заказы Vodoley» только показывает их.
 */
const AddressSchema = new mongoose.Schema(
    {
        text: String,
        city: String,
        locality: String,
        complex: String,
        street: String,
        house: String,
        block: String,
        building: String,
        entrance: String,
        floor: String,
        apartment: String,
        intercom: String,
        gateCode: String,
        landmark: String,
        needsPass: Boolean,
        passHours: String,
        lat: { type: Number, default: null },
        lon: { type: Number, default: null },
    },
    { _id: false }
);

const VodoleyOrderSchema = new mongoose.Schema(
    {
        orderNo: { type: Number, required: true, unique: true },
        seq: { type: Number, required: true },
        test: { type: Boolean, default: false },
        status: String,
        statusName: String,
        vodoleyCreatedAt: Date,
        /** День доставки "YYYY-MM-DD" (как в выдаче) */
        deliveryDate: String,
        source: String,
        window: { from: String, to: String },
        client: {
            id: String,
            aquaIds: [String],
            kind: { type: String },
            name: String,
        },
        phone: String,
        recipient: { name: String, phone: String },
        address: AddressSchema,
        items: [{ _id: false, code: String, name: String, price: Number, qty: Number, sum: Number }],
        total: Number,
        payment: {
            method: String,
            label: String,
            collectMoney: Number,
            collectCoupons: Number,
        },
        empties: Number,
        comment: String,
        /** Исходный заказ из выдачи — на случай новых полей у Vodoley */
        raw: { type: mongoose.Schema.Types.Mixed },
    },
    { timestamps: true }
);

VodoleyOrderSchema.index({ deliveryDate: -1, orderNo: -1 });
VodoleyOrderSchema.index({ test: 1 });

export default mongoose.model("VodoleyOrder", VodoleyOrderSchema);
