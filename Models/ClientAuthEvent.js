import mongoose from "mongoose";

export const CLIENT_AUTH_EVENT_TYPES = Object.freeze(["register", "login"]);
export const CLIENT_AUTH_METHODS = Object.freeze(["password", "otp"]);

/**
 * Журнал регистраций и входов клиентов в мобильное приложение (страница CRM «Регистрации и авторизации»).
 * phone — номер, по которому прошёл вход (может быть дополнительным номером клиента), mail — при входе по почте.
 * Пишется с момента выкатки: более ранних событий нет.
 */
const ClientAuthEventSchema = new mongoose.Schema(
    {
        client: { type: mongoose.Schema.Types.ObjectId, ref: "Client", required: true },
        type: { type: String, enum: CLIENT_AUTH_EVENT_TYPES, required: true },
        method: { type: String, enum: CLIENT_AUTH_METHODS, required: true },
        phone: { type: String, default: null },
        mail: { type: String, default: null },
    },
    { timestamps: { createdAt: true, updatedAt: false } }
);

ClientAuthEventSchema.index({ createdAt: -1 });
ClientAuthEventSchema.index({ type: 1, createdAt: -1 });

export default mongoose.model("ClientAuthEvent", ClientAuthEventSchema);
