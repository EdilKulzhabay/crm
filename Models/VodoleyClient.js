import mongoose from "mongoose";

/**
 * Клиент из базы Vodoley («База клиентов Алматы, формат Каната»), разобранный по полям.
 * vodoleyId — столбец Q «ID клиента Vodoley» (CRM-<номер>), он же client.id в заказах Vodoley.
 * Примечание из файла разложено: по адресам (ориентир, получатель, домофон, калитка, пропуск)
 * и по клиенту (оплачено талонами, что уточнить). Не разобранное — в otherNotes.
 */
const AddressSchema = new mongoose.Schema(
    {
        text: String,
        lat: { type: Number, default: null },
        lon: { type: Number, default: null },
        landmark: { type: String, default: "" },
        recipientName: { type: String, default: "" },
        recipientPhone: { type: String, default: "" },
        intercom: { type: String, default: "" },
        gateCode: { type: String, default: "" },
        needsPass: { type: Boolean, default: false },
        passHours: { type: String, default: "" },
    },
    { _id: false }
);

const VodoleyClientSchema = new mongoose.Schema(
    {
        vodoleyId: { type: String, required: true, unique: true },
        contactName: { type: String, default: "" },
        name: { type: String, default: "" },
        kind: { type: String, enum: ["person", "company"], default: "person" },
        phone: { type: String, default: "" },
        extraPhones: { type: [String], default: [] },
        email: { type: String, default: "" },
        price19: { type: Number, default: null },
        paymentForm: { type: String, default: "" },
        bin: { type: String, default: "" },
        legalDetails: { type: String, default: "" },
        prepaidBalance: { type: Number, default: null },
        /** "YYYY-MM-DD" */
        lastOrderDate: { type: String, default: "" },
        bottlesAtClient: { type: Number, default: null },
        couponBottlesPaid: { type: Number, default: null },
        freeWaterAtVodoley: { type: Boolean, default: false },
        /** Что нужно уточнить у клиента: phone | address | bottles */
        toClarify: { type: [String], default: [] },
        otherNotes: { type: [String], default: [] },
        rawNote: { type: String, default: "" },
        addresses: { type: [AddressSchema], default: [] },
    },
    { timestamps: true }
);

VodoleyClientSchema.index({ name: 1 });
VodoleyClientSchema.index({ phone: 1 });

export default mongoose.model("VodoleyClient", VodoleyClientSchema);
