import mongoose from "mongoose";
import { hideSecrets } from "../utils/hideSecrets.js";

const CourierAggregatorSchema = new mongoose.Schema(
    {
        franchisee: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },
        /** Партнёр по доставке, чей это курьер (кабинет /deliveryPartner). Не больше одного */
        deliveryPartner: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "DeliveryPartner",
            default: null
        },
        /** Когда курьер привязан к текущему партнёру (для CRM; заказы партнёр видит за всё время) */
        deliveryPartnerLinkedAt: {
            type: Date,
            default: null
        },
        fullName: {
            type: String,
            default: ""
        },
        email: {
            type: String,
            default: ""
        },
        phone: {
            type: String,
            default: ""
        },
        income: {
            type: Number,
            default: 0
        },
        password: {
            type: String,
            default: ""
        },
        /** Версия приложения «Курьер» (пишет само приложение при запуске); "" — старая версия, которая её не присылает */
        appVersion: {
            type: String,
            default: "",
            trim: true,
            maxlength: 20
        },
        onTheLine: {
            type: Boolean,
            default: false
        },
        noOrderSince: {
            type: Date,
            default: null
        },
        notAccesptedKol: {
            type: Number,
            default: 0,
        },
        status: {
            type: String,
            enum: ["awaitingVerfication", "active", "inActive", "deleted"],
            default: "awaitingVerfication"
        },
        carNumber: {
            type: String,
            default: "",
        },
        blockTime: {
            type: Date,
            default: null
        },
        IIN: {
            type: String,
            default: ""
        },
        idCardNumber: {
            type: String,
            default: ""
        },
        balance: {
            type: Number,
            default: 0
        },
        raiting: {
            type: Number,
            default: 0
        },
        carType: {
            type: String,
            enum: ["A", "B", "C"],
            default: "A"
        },
        wholeList: {
            type: Boolean,
            default: false
        },
        phoneVision: {
            type: Boolean,
            default: false
        },
        notificationPushToken: {
            type: String,
            default: ""
        },
        firstName: {
            type: String,
            default: ""
        },
        lastName: {
            type: String,
            default: ""
        },
        languages: {
            type: [String],
            default: []
        },
        birthDate: {
            type: Date,
            default: null
        },
        country: {
            type: String,
            default: ""
        },
        city: {
            type: String,
            default: ""
        },
        transport: {
            type: String,
            enum: ["A", "B", "C"],
            default: "A"
        },
        inviteCode: {
            type: String,
            default: ""
        },
        termsAccepted: {
            type: Boolean,
            default: false
        },
        privacyAccepted: {
            type: Boolean,
            default: false
        },
        point: {
            lat: {
                type: Number,
            },
            lon: {
                type: Number,
            },
            timestamp: {
                type: Date
            }
        },
        order: {
            orderId: {
                type: String
            },
            stopType: {
                type: String,
                enum: ["order", "aquaMarket"],
                default: "order"
            },
            aquaMarketId: {
                type: mongoose.Schema.Types.ObjectId,
                ref: "AquaMarket",
                default: null
            },
            status: {
                type: String
            },
            products: {
                b12: {
                    type: Number
                },
                b19: {
                    type: Number
                }
            },
            sum: {
                type: Number
            },
            opForm: {
                type: String
            },
            comment: {
                type: String
            },
            clientReview: {
                type: String
            },
            date: {
                d: {
                    type: String
                },
                time: {
                    type: String
                }
            },
            clientTitle: {
                type: String
            },
            clientPhone: {
                type: String
            },
            clientPoints: {
                lat: {
                    type: Number
                },
                lon: {
                    type: Number
                }
            },
            clientAddress: {
                type: String
            },
            clientAddressLink: {
                type: String
            },
            aquaMarketPoints: {
                lat: {
                    type: Number
                },
                lon: {
                    type: Number
                }
            },
            aquaMarketAddress: {
                type: String
            },
            aquaMarketAddressLink: {
                type: String
            },
            step: {
                type: String
            },
            income: {
                type: Number
            }
        },
        orders: {
            type: [{
                orderId: {
                    type: String
                },
                stopType: {
                    type: String,
                    enum: ["order", "aquaMarket"],
                    default: "order"
                },
                aquaMarketId: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "AquaMarket",
                    default: null
                },
                status: {
                    type: String
                },
                products: {
                    b12: {
                        type: Number
                    },
                    b19: {
                        type: Number
                    }
                },
                sum: {
                    type: Number
                },
                opForm: {
                    type: String
                },
                comment: {
                    type: String
                },
                clientReview: {
                    type: String
                },
                date: {
                    d: {
                        type: String
                    },
                    time: {
                        type: String
                    }
                },
                clientTitle: {
                    type: String
                },
                clientPhone: {
                    type: String
                },
                clientPoints: {
                    lat: {
                        type: Number
                    },
                    lon: {
                        type: Number
                    }
                },
                clientAddress: {
                    type: String
                },
                clientAddressLink: {
                    type: String
                },
                aquaMarketPoints: {
                    lat: {
                        type: Number
                    },
                    lon: {
                        type: Number
                    }
                },
                aquaMarketAddress: {
                    type: String
                },
                aquaMarketAddressLink: {
                    type: String
                },
                step: {
                    type: String
                },
                income: {
                    type: Number
                }
            }],
            default: []
        },
        bottleQueue: {
            type: [{
                aquaMarketId: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "AquaMarket"
                },
                franchiseeId: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "User"
                },
                b12: {
                    type: Number,
                    default: 0
                },
                b19: {
                    type: Number,
                    default: 0
                }
            }],
            default: []
        },
        // Пустые на руках по владельцам (aquaMarketId = null — цех), см. utils/bottleOwnership.js
        emptyQueue: {
            type: [{
                aquaMarketId: { type: mongoose.Schema.Types.ObjectId, ref: "AquaMarket", default: null },
                franchiseeId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
                b12: { type: Number, default: 0 },
                b19: { type: Number, default: 0 },
            }],
            default: []
        },
        soldBootles: {
            kol: {
                type: Number,
                default: 0,
            },
            date: {
                type: Date,
            }
        },
        capacity12: {
            type: Number,
            default: 0,
        },
        capacity19: {
            type: Number,
            default: 0,
        },
        emptyBottles12: {
            type: Number,
            default: 0,
        },
        emptyBottles19: {
            type: Number,
            default: 0,
        },
        capacity: {
            type: Number,
            default: 0,
        },
        /** Когда курьер завершил последний заказ — для паузы, см. utils/orderCompletionCooldown.js */
        lastOrderCompletedAt: {
            type: Date,
            default: null,
        },
        completeFirstOrder: {
            type: Boolean,
            default: false,
        },
        isExternal: {
            type: Boolean,
            default: false,
        },
        price12: {
            type: Number,
            default: 0,
        },
        price19: {
            type: Number,
            default: 0,
        },
        cardData: {
            accountNumber: {
                type: String,
                default: ""
            },
            IIN: {
                type: String,
                default: ""
            },
            fullName: {
                type: String,
                default: ""
            }
        },
        carData: {
            brand: {
                type: String,
                default: ""
            },
            model: {
                type: String,
                default: ""
            },
            color: {
                type: String,
                default: ""
            },
            plateNumber: {
                type: String,
                default: ""
            }
        }
    },
    {
        timestamps: true,
    }
)

CourierAggregatorSchema.index({ deliveryPartner: 1 });
// Сколько бутылей франчайзи у курьеров
CourierAggregatorSchema.index({ "bottleQueue.franchiseeId": 1 });
CourierAggregatorSchema.index({ "emptyQueue.franchiseeId": 1 });

CourierAggregatorSchema.plugin(hideSecrets);

export default mongoose.model("CourierAggregator", CourierAggregatorSchema)