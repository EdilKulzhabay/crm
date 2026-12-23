import mongoose from "mongoose";
import { CLIENT_SOURCE_PATTERN, OWN_CLIENT_SOURCE } from "./Client.js";

const OrderSchema = new mongoose.Schema(
    {
        franchisee: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
        },
        client: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Client",
        },
        address: {
            name: {
                type: String,
            },
            actual: {
                type: String,
            },
            /** Части actual — есть только у заказов, где адрес меняли на странице заказа */
            street: {
                type: String,
            },
            house: {
                type: String,
            },
            apartment: {
                type: String,
            },
            link: {
                type: String,
            },
            phone: {
                type: String
            },
            point: {
                lat: {
                    type: Number,
                },
                lon: {
                    type: Number,
                }
            }
        },
        products: {
            b12: {
                type: Number,
                default: 0,
            },
            b19: {
                type: Number,
                default: 0,
            },
        },
        date: {
            d: {
                type: String,
            },
            time: {
                type: String,
            },
        },
        status: {
            type: String,
            default: "awaitingOrder",
        },
        sum: {
            type: Number,
            default: 0,
        },
        courier: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Courier",
        },
        courierAggregator: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "CourierAggregator",
            default: null
        },
        history: [String],
        transferred: {
            type: Boolean,
            default: false
        },
        transferredFranchise: {
            type: String,
        },
        opForm: {
            type: String
        },
        comment: {
            type: String
        },
        clientReview: {
            type: Number,
            default: 0
        },
        clientReviewComment: {
            type: String,
            default: ""
        },
        clientNotes: [String],
        income: {
            type: Number,
            default: 0
        },
        /** Тариф курьера-агрегатора за бутыль на момент доставки (заработок курьера не пересчитывается при смене тарифа) */
        courierPayoutRates: {
            price12: { type: Number },
            price19: { type: Number },
        },
        aquaMarketAddress: {
            type: String,
            default: ""
        },
        reason: {
            type: String,
            default: ""
        },
        /** Кто отменил заказ: клиент (моб. приложение), курьер-агрегатор или оператор CRM */
        cancelledBy: {
            type: String,
            enum: ["client", "courier", "operator"],
            default: null
        },
        /** Курьер-агрегатор, отменивший заказ (courierAggregator при отмене обнуляется) */
        cancelledByCourierAggregator: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "CourierAggregator",
            default: null
        },
        forAggregator: {
            type: Boolean,
            default: false
        },
        priority: {
            type: Number,
            default: 3
        },
        isUrgent: {
            type: Boolean,
            default: false
        },
        clientPhone: {
            type: String,
            default: ""
        },
        emptyBottles: {
            b12: {
                type: Number,
                default: 0
            },
            b19: {
                type: Number,
                default: 0
            }
        },
        needCall: {
            type: Boolean,
            default: false
        },
        paymentMethod: {
            type: String,
            default: "fakt"
        },
        wereCreated: {
            type: String,
            default: "crm",
            enum: ["crm", "app"]
        },
        notificationToken: {
            type: String,
            default: "",
        },
        /**
         * Установка мобильного приложения, с которой создан заказ: звонок курьера по заказу
         * идёт только на неё (под одним аккаунтом клиента может быть несколько телефонов).
         * null — заказ из CRM или из старой версии приложения: звонок на все устройства.
         */
        clientDeviceId: {
            type: String,
            default: null,
        },
        deliveredTime: {
            type: Date,
            default: null
        },
        // Суперадмин просмотрел заказ в списке «Пустых вернули меньше, чем полных» (главная CRM)
        shortfallReviewedAt: {
            type: Date,
            default: null
        },
        /**
         * Источник клиента на момент создания заказа (снимок Client.sourceCompany):
         * OWN_CLIENT_SOURCE — наш клиент, иначе код компании ("vodoley"). Старые заказы Vodoley —
         * migrations/set_order_source_company.js; у остальных старых заказов поля нет (= наш).
         */
        sourceCompany: {
            type: String,
            default: OWN_CLIENT_SOURCE,
            lowercase: true,
            trim: true,
            match: CLIENT_SOURCE_PATTERN,
        },
        chatMessages: [{
            text: {
                type: String,
                required: true,
            },
            sender: {
                type: String,
                enum: ["client", "courier"],
                required: true,
            },
            timestamp: {
                type: String,
                required: true,
            },
            isRead: {
                type: Boolean,
                default: false,
            },
            /** Заполняется только для sender === "courier" */
            courierId: {
                type: mongoose.Schema.Types.ObjectId,
                ref: "CourierAggregator",
                default: null,
            },
            courierFullName: {
                type: String,
                default: "",
            },
        }],
        qrCodeData: {
            apipayInvoiceId: {
                type: Number,
                default: null,
            },
            amount: {
                type: Number,
                default: null,
            },
            status: {
                type: String,
                default: null,
            },
            qrImageUrl: {
                type: String,
                default: null,
            },
            qrTokenUrl: {
                type: String,
                default: null,
            },
            qrExpiresAt: {
                type: Date,
                default: null,
            },
            isSandbox: {
                type: Boolean,
                default: false,
            },
        },
    },
    {
        timestamps: true,
    }
);

// Заказы клиента по дате: ритм заказов клиентов партнёров (utils/partnerClientActivity.js)
OrderSchema.index({ client: 1, "date.d": -1 });
/** Кабинет партнёра по доставке: заказы его курьеров за период (utils/deliveryPartnerOrders.js) */
OrderSchema.index({ courierAggregator: 1, "date.d": -1 });
// Список заказов, где клиент вернул пустых больше полных, за период (CRM суперадмина)
OrderSchema.index({ deliveredTime: -1 });
// Заказы клиентов компании-источника (миграция, фильтр «Источник» в списках заказов)
OrderSchema.index({ sourceCompany: 1 });

export default mongoose.model("Order", OrderSchema);
