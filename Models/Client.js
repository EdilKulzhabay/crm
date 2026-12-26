import mongoose from "mongoose";
import { hideSecrets } from "../utils/hideSecrets.js";

/** Клиенты Тибетской (приложение, CRM) — значение Client.sourceCompany по умолчанию */
export const OWN_CLIENT_SOURCE = "tibetskaya";
export const CLIENT_SOURCE_PATTERN = /^[a-z0-9_-]{1,40}$/;

const ClientSchema = new mongoose.Schema(
    {
        fullName: {
            type: String,
        },
        userName: {
            type: String,
        },
        phone: {
            type: String,
        },
        /** Дополнительные номера (7XXXXXXXXXX): по любому из них клиент входит в приложение кодом из WhatsApp */
        additionalPhones: {
            type: [String],
            default: [],
        },
        mail: {
            type: String,
        },
        password: {
            type: String,
        },
        region: {
            type: String,
        },
        addresses: [
            {
                // _id: {
                //     type: String,  // Позволяем строковые ID
                // },
                name: {
                    type: String,
                },
                city: {
                    type: String,
                },
                street: {
                    type: String,
                },
                floor: {
                    type: String,
                },
                apartment: {
                    type: String,
                },
                link: {
                    type: String,
                },
                house: {
                    type: String,
                },
                id2Gis: {
                    type: String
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
                },
                /** Дата последнего доставленного заказа по этому адресу (пересчёт скриптом / cron) */
                lastOrderDate: {
                    type: Date,
                    default: null,
                },
                /** Средний интервал между заказами в днях (по последним до 5 доставленным заказам); null если данных мало */
                orderPeriodicityDays: {
                    type: Number,
                    default: null,
                },
                /** true, если календарный день (Алматы) уже наступил день «пора снова заказать»: lastOrderDate + orderPeriodicityDays */
                shouldOrderBySchedule: {
                    type: Boolean,
                    default: false,
                },
                images: [{
                    type: String,
                }],
            },
        ],
        price19: {
            type: Number,
        },
        price12: {
            type: Number,
        },
        status: {
            type: String,
            default: "active",
        },
        franchisee: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
        },
        bonus: {
            type: Number,
            default: 0,
        },
        balance: {
            type: Number,
            default: 0,
        },
        paidBootles: {
            type: Number,
            default: 0,
        },
        paidBootlesFor19: {
            type: Number,
            default: 0,
        },
        paidBootlesFor12: {
            type: Number,
            default: 0,
        },
        paymentMethod: {
            type: String,
            default: "balance",
            enum: ["balance", "coupon", "fakt"],
        },
        cart: {
            b12: {
                type: Number,
                default: 0,
            },
            b19: {
                type: Number,
                default: 0,
            },
        },
        subscription: {
            type: Boolean,
            default: false
        },
        chooseTime: {
            type: Boolean,
            default: false
        },
        /** Устаревший одиночный refresh-токен (до сессий по устройствам), принимается один раз */
        refreshToken: {
            type: String,
        },
        /** Сессии приложения по устройствам — utils/clientSessions.js (только хэши токенов) */
        refreshSessions: {
            type: [
                {
                    _id: false,
                    hash: { type: String, required: true },
                    previousHash: String,
                    rotatedAt: Date,
                    /** Хэш токена старого формата (без jti), из которого создана сессия, — он принимается один раз */
                    legacyHash: String,
                    createdAt: Date,
                    lastUsedAt: Date,
                },
            ],
            default: undefined,
        },
        /** Версия refreshSessions для оптимистичной блокировки параллельных обновлений */
        refreshSessionsVersion: {
            type: Number,
        },
        opForm: {
            type: String
        },
        dailyWater: {
            type: Number
        },
        type: {
            type: Boolean,
            default: true
        },
        verify: {
            status: {
                type: String,
                default: "waitingVerification"
            },
            message: {
                type: String,
            }
        },
        haveCompletedOrder: {
            type: Boolean,
            default: false
        },
        expoPushToken: [],
        clientType: {
            type: Boolean,
            default: true
        },
        clientBottleType: {
            type: Number,
            default: 1,
        },
        clientBottleCount: {
            type: Number,
            default: 0,
        },
        clientBottleCredit: {
            type: Number,
            default: false
        },
        notificationPushToken: {
            type: String,
            default: "",
        },
        notificationPushTokens: {
            type: [String],
            default: [],
        },
        /** Последняя отправка push «Курьер рядом»; не чаще одного раза за календарный день (см. getDateAlmaty) */
        lastCourierNearbyPushAt: {
            type: Date,
            default: null,
        },
        isStartedHydration: {
            type: Boolean,
            default: false
        },
        supportMessages: [{
            text: {
                type: String
            },
            isUser: {
                type: Boolean
            },
            timestamp: {
                type: String
            },
            isRead: {
                type: Boolean
            }
        }],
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
        doesItTake19Bottles: {
            type: Boolean,
            default: true
        },
        doesItTake12Bottles: {
            type: Boolean,
            default: false
        },
        platform: {
            type: String,
            default: null
        },
        appVersion: {
            type: String,
            default: null
        },
        /** Блок «Ремонт техники / Вызвать мастера» в мобильном приложении */
        showRepairMasterInApp: {
            type: Boolean,
            default: false,
        },
        /** Блокировка из-за неподтверждённого АВР (ИС ЭСФ): в приложении нельзя создать/повторить заказ */
        avrBlocked: {
            type: Boolean,
            default: false,
        },
        /** Только онлайн-оплата: в приложении не предлагаем «наличными курьеру» (opForm "fakt") */
        onlinePaymentOnly: {
            type: Boolean,
            default: false,
        },
        savedCard: {
            cardToken: {
                type: String,
                default: null
            },
            cardId: {
                type: String,
                default: null
            },
            cardPan: {
                type: String,   // последние 4 цифры карты, например "1111"
                default: null
            }
        },
        /** Уникальный код вида XXXX-XXXX-XXXX для приглашения друзей */
        referralCode: {
            type: String,
            sparse: true,
            unique: true,
        },
        referredBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Client",
            default: null,
        },
        /** Партнёр, по коду которого клиент зарегистрировался (приложение tibetskaya_partner) */
        referredByPartner: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Partner",
            default: null,
            index: true,
        },
        /** Клиент уже получил PARTNER_REFERRAL_CLIENT_BONUS (регистрация по коду или привязка в CRM) — даётся один раз */
        partnerSignupBonusPaid: {
            type: Boolean,
            default: false,
        },
        /** День последнего заказа, за перерыв после которого партнёр уже уведомлён (utils/partnerLapseCheck.js) */
        partnerLapseNotifiedDay: {
            type: String,
            default: null,
        },
        /**
         * Партнёр убрал «ушедшего» клиента из списка: день последнего заказа на момент удаления.
         * Новый заказ возвращает клиента в список (utils/partnerClientActivity.js#isHiddenFromPartner).
         */
        partnerHiddenOrderDay: {
            type: String,
            default: null,
        },
        /**
         * У ПРИГЛАШЁННОГО клиента: пригласившему уже начислили бонус за первую доставку этого человека.
         * Каждый приглашённый друг — отдельный документ Client со своим полем → число друзей не ограничено.
         */
        firstOrderReferrerBonusPaid: {
            type: Boolean,
            default: false,
        },
        /** @deprecated прежнее имя; читается в referralRewards.js, затем снимается через $unset */
        referralReferrerBonusPaid: {
            type: Boolean,
        },
        /** Meta Conversions API: CompleteRegistration уже отправлен (антидубль), см. utils/metaConversionsApi.js */
        metaRegistrationSent: {
            type: Boolean,
            default: false,
        },
        metaRegistrationEventId: {
            type: String,
            default: null,
        },
        /** Meta Conversions API: Purchase за первую доставленную сделку уже отправлен (антидубль) */
        metaFirstPurchaseSent: {
            type: Boolean,
            default: false,
        },
        metaFirstPurchaseEventId: {
            type: String,
            default: null,
        },
        /** Meta Conversions API: сформированный fbc (клик по рекламе Facebook/Instagram),
         * захваченный при регистрации через deferred app link — переиспользуется для
         * Purchase-события той же сделки, см. utils/metaConversionsApi.js */
        metaFbc: {
            type: String,
            default: null,
        },
        /** Счётчик успешно оформленных заказов через приложение (для показа реф. модалки каждые 3) */
        appOrdersPlacedCount: {
            type: Number,
            default: 0,
        },
        /** Юр. данные покупателя для счёта (заполняет CRM) */
        /** Произвольный текст юр. реквизитов покупателя для счёта (заполняет админ) */
        invoiceLegalData: {
            type: String,
            default: "",
        },
        /**
         * БИН/ИИН покупателя для счёта (12 цифр). Попадает в счёт и сверяется с БИН плательщика из выписки.
         * Пусто — берём из invoiceLegalData (utils/invoiceMatching.js#extractBin).
         */
        bin: {
            type: String,
            default: "",
            match: /^(\d{12})?$/,
        },
        /** Основание для счёта/договора: публичная оферта или отдельный договор */
        basis: {
            type: String,
            enum: ["оферта", "договор"],
            default: "оферта",
        },
        /** Номер договора; обязателен только когда basis === "договор" */
        contractNumber: {
            type: String,
            default: "",
        },
        /** Произвольные заметки менеджера по клиенту */
        notes: {
            type: String,
            default: "",
        },
        /**
         * Откуда клиент: OWN_CLIENT_SOURCE — наш (приложение, CRM), иначе код компании,
         * чью базу мы загрузили (например "vodoley"). Код — латиница/цифры/«_»/«-», в нижнем регистре.
         */
        sourceCompany: {
            type: String,
            default: OWN_CLIENT_SOURCE,
            lowercase: true,
            trim: true,
            match: CLIENT_SOURCE_PATTERN,
        },
        /** ID клиента в системе этой компании (у Vodoley — «CRM-123» / «AQUA-45»); у наших клиентов — null */
        sourceExternalId: {
            type: String,
            default: null,
            trim: true,
        },
    },
    {
        timestamps: true,
    }
);

ClientSchema.index({ sourceCompany: 1 });
/** Один клиент компании-источника = один наш клиент: повторная загрузка базы обновляет, а не дублирует */
ClientSchema.index(
    { sourceCompany: 1, sourceExternalId: 1 },
    { unique: true, partialFilterExpression: { sourceExternalId: { $type: "string" } } }
);

ClientSchema.plugin(hideSecrets);

export default mongoose.model("Client", ClientSchema);
