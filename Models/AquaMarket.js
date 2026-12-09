import mongoose from "mongoose";

const AquaMarketScheme = new mongoose.Schema(
    {
        franchisee: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User"
        },
        empty: {
            b12: {
                type: Number,
                default: 0
            },
            b19: {
                type: Number,
                default: 0
            }
        },
        full: {
            b12: {
                type: Number,
                default: 0
            },
            b19: {
                type: Number,
                default: 0
            }
        },
        booked: {
            b12: {
                type: Number,
                default: 0
            },
            b19: {
                type: Number,
                default: 0
            }
        },
        point: {
            lat: {
                type: Number,
                required: true
            },
            lon: {
                type: Number,
                required: true
            }
        },
        dispensedBottlesKol: {
            type: Number,
            default: 0
        },
        address: {
            type: String,
            default: ""
        },
        link: {
            type: String,
            default: ""
        },
        userName: {
            type: String,
            default: ""
        },
        password: {
            type: String,
            default: ""
        },
        onTheLine: {
            type: Boolean,
            default: false
        },
        realized: {
            b12: {
                type: Number,
                default: 0
            },
            b19: {
                type: Number,
                default: 0
            }
        },
        // Чужие бутыли на складе по владельцам (aquaMarketId = null — цех). Свои = full/empty − чужие.
        // Логика — utils/bottleOwnership.js; пишется только вместе с foreignStockVersion (оптимистичная блокировка).
        foreignStock: {
            type: [{
                _id: false,
                aquaMarketId: { type: mongoose.Schema.Types.ObjectId, ref: "AquaMarket", default: null },
                franchiseeId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
                full: {
                b12: { type: Number, default: 0 },
                b19: { type: Number, default: 0 },
            },
                empty: {
                b12: { type: Number, default: 0 },
                b19: { type: Number, default: 0 },
            },
            }],
            default: []
        },
        foreignStockVersion: {
            type: Number,
            default: 0
        }
    },
    {
        timestamps: true
    }
)

// Где лежат бутыли франчайзи (приложение Franchisee, карточка франчайзи в CRM)
AquaMarketScheme.index({ "foreignStock.franchiseeId": 1 });

export default mongoose.model("AquaMarket", AquaMarketScheme)