import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import http from "http";
import crypto from "crypto";
import { Server } from "socket.io";

import "dotenv/config";

import {
    UserController,
    SubscriptionController,
    ClientController,
    CourierController,
    OtherController,
    PromoCodeController,
    OrderController,
    MobileController,
    NotificationController,
    DepartmentController,
    BottleOwnershipController,
    AnalyticsController,
    CourierAggregatorController,
    AquaMarketController,
    FaqController,
    PaymentController,
    InvoiceCounterController,
    MobileAppSettingsController,
    BussinessCenterController,
    ApiPayController,
    FAMobileController,
    OrderChatController,
    AdsAnalyticsController,
    TrackingController,
    PartnerController,
    PartnerProgramController,
    PartnerAdminController,
    PartnerManagementController,
    InvoiceController,
    CarWashController,
    CarWashAdminController,
    DeliveryPartnerController,
    DeliveryPartnerAdminController,
    ClientActivityController,
    VodoleyController,
} from "./Controllers/index.js";
import checkAuth from "./utils/checkAuth.js";
import checkAdsApiKey from "./utils/checkAdsApiKey.js";
import multer from "multer";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const addressImagesDir = path.join(__dirname, "addressImages");
if (!fs.existsSync(addressImagesDir)) {
    fs.mkdirSync(addressImagesDir, { recursive: true });
}
import paymentRoutes from "./paymentRoutes.js";
import { processExcelFile } from "./excelProcessor.js";
import checkRole from "./utils/checkRole.js";
import checkAuthAggregator from "./utils/checkAuthAggregator.js";
import checkAuthPartner from "./utils/checkAuthPartner.js";
import requireVerifiedPartner from "./utils/requireVerifiedPartner.js";
import requireSuperAdmin from "./utils/requireSuperAdmin.js";
import { requireDepartment, requireDepartmentOrSuperAdmin } from "./utils/requireDepartmentAccess.js";
import checkAuthCarWash from "./utils/checkAuthCarWash.js";
import checkAuthDeliveryPartner from "./utils/checkAuthDeliveryPartner.js";
import { startPartnerLapseCheck } from "./utils/partnerLapseCheck.js";
import {
    startWhatsAppWebClient,
    shutdownWhatsAppWeb,
} from "./whatsApp/waWebClient.js";
import { startCourierIdleOfflineCheck } from "./utils/courierIdleOfflineCheck.js";
import { startBankStatementSync } from "./utils/bankStatementSync.js";
import { startForteSessionsWatcher } from "./utils/forteSessionsWatcher.js";
import { initCalls } from "./calls/index.js";

// Импортируем функцию оптимизации маршрутов
// import { optimizedZoneBasedDistribution } from "./optimizeRoutesWithTSP.js";
// import queueOrTools, { getQueueStatus, clearQueue } from "./orToolsQueue.js";
// import testOrTools from "./testOrTools.js";

mongoose
    .connect(process.env.MONGOURL)
    .then(() => {
        console.log("Mongodb OK");
    })
    .catch((err) => {
        console.log("Mongodb Error", err);
    });

const app = express();

// CORS должен быть первым middleware, чтобы Access-Control-Allow-Origin
// присутствовал и в ответах об ошибках (например 413 от парсеров body ниже) —
// иначе браузер показывает такие ошибки как "CORS blocked" вместо реального статуса.
app.use(
    cors({
        origin: "*",
    })
);

// ВАЖНО: ApiPay webhook должен принять СЫРОЙ body, чтобы HMAC-SHA256 верно посчитался.
// Регистрируем до глобального express.json().
app.post(
    "/api/apipay/webhook",
    express.raw({ type: "*/*", limit: "1mb" }),
    ApiPayController.apipayWebhook
);

// limit увеличен с дефолтных 100kb: массовая рассылка push-уведомлений передаёт
// в теле запроса массив из тысяч FCM/Expo токенов (каждый ~150-200 символов).
app.use(express.json({ limit: "5mb" }));
app.use(express.text());
app.use(express.urlencoded({ extended: true, limit: "5mb" })); // Для поддержки URL-encoded данных
app.use("/static", express.static("/home/ubuntu/crm"));


const upload = multer({ dest: "uploads/" });
const uploadAccessoriseImages = multer({ dest: "accessoriesImages/" });
const uploadAddressImage = multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => cb(null, addressImagesDir),
        filename: (req, file, cb) => {
            const ext = path.extname(file.originalname) || ".jpg";
            cb(null, `addr-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
        },
    }),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (file.mimetype?.startsWith("image/")) {
            cb(null, true);
        } else {
            cb(new Error("Допустимы только изображения"));
        }
    },
});

app.post("/api/upload-address-image", checkAuth, uploadAddressImage.single("file"), (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Файл не передан",
            });
        }

        const url = `/static/addressImages/${req.file.filename}`;
        return res.json({
            success: true,
            url,
            message: "Изображение загружено",
        });
    } catch (error) {
        console.log(error);
        return res.status(500).json({
            success: false,
            message: "Ошибка при загрузке изображения",
        });
    }
});

app.post("/api/upload-excel", upload.single("file"), checkAuth, async (req, res) => {
    try {
        const id = req.userId;
        const filePath = req.file.path;
        await processExcelFile(filePath, id);
        res.json({ success: true, message: "File processed successfully" });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: "Error processing file",
        });
    }
});

app.post("/api/upload-accessoriesImages", uploadAccessoriseImages.single("file"), checkAuth, async (req, res) => {
    try {
        const filePath = req.file.path;
        await processExcelFile(filePath, id);
        res.json({ success: true, message: "File processed successfully" });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: "Error processing file",
        });
    }
});

// const allowedOrigins = ["http://example.com", "http://anotherexample.com"];

// app.use(
//     cors({
//         origin: function (origin, callback) {
//             if (!origin || allowedOrigins.indexOf(origin) !== -1) {
//                 callback(null, true);
//             } else {
//                 callback(new Error("Not allowed by CORS"));
//             }
//         },
//     })
// );

// Создайте сервер на основе вашего приложения Express
const server = http.createServer(app);
// Передайте созданный сервер в Socket.IO
global.io = new Server(server, {
    cors: {
        origin: "*", // или укажите конкретные домены
    },
});

// VoIP-звонки клиент ↔ курьер: namespace /calls + REST /calls/*
const { router: callRouter } = initCalls(io);
app.use("/calls", callRouter);

io.on("connection", (socket) => {
    console.log("New WebSocket connection");

    // Пример отправки сообщения клиенту
    socket.emit("message", "Welcome to the WebSocket server!");

    socket.on("join", (id, userName) => {
        socket.join(id);
        console.log("user ", userName, " joined room ");
    });

    socket.on("leave", (userId) => {
        console.log(`User ${userId} left.`);
        socket.leave(userId); // Убираем клиента из комнаты
    });

    // Пример приёма сообщения от клиента
    socket.on("sendMessage", (message) => {
        console.log(message);
    });

    socket.on("disconnect", () => {
        console.log("User has disconnected");
    });
});

//////OTHER

app.get("/getAllUsersNCouriers", OtherController.getAllUsersNCouriers);
app.get("/getMainPageInfo", checkAuth, OtherController.getMainPageInfo);
app.get("/getMainPageInfoSA", checkAuth, OtherController.getMainPageInfoSA);
app.post("/deleteUser", checkAuth, OtherController.deleteUser);
app.post("/addPickup", OtherController.addPickup);
app.post("/getPickupInfo", OtherController.getPickupInfo)
app.post("/sendNotificationToClients", OtherController.sendNotificationToClients)
app.post("/sendNotification", OtherController.sendNotification)
app.post("/getClientsWithPushToken", OtherController.getClientsWithPushToken)
app.get("/getSupportContacts", OtherController.getSupportContacts)
app.post("/deleteSupportContact", OtherController.deleteSupportContact)
app.post("/getSupportMessagesAdmin", OtherController.getSupportMessagesAdmin)

/////USER
app.get("/getMe", checkAuth, UserController.getMe);
app.get("/getAllFranchisee", checkAuth, UserController.getAllFranchisee);
app.get("/getAllFranchiseeforChangeClientFranchisee", checkAuth, requireSuperAdmin, UserController.getAllFranchiseeforChangeClientFranchisee);
app.post("/register", UserController.register);
app.post("/login", UserController.login);
app.post("/getFranchiseeById", UserController.getFranchiseeById);
app.post("/updateFranchisee", UserController.updateFranchisee);
app.post("/deleteFranchisee", UserController.deleteFranchisee);
app.post("/searchFrinchisee", UserController.searchFrinchisee);
app.post("/changePassword", checkAuth, UserController.changePassword);
app.post(
    "/updateNotificationStatus",
    checkAuth,
    UserController.updateNotificationStatus
);
app.post(
    "/updateNotificationTypes",
    checkAuth,
    UserController.updateNotificationTypes
);
app.post("/getFranchiseeClients", UserController.getFranchiseeClients);
app.post("/updateFranchiseeDataB", checkAuth, requireSuperAdmin, UserController.updateFranchiseeDataB);

//////Subscriptions
app.get("/getAllSubscriptions", SubscriptionController.getAllSubscriptions);
app.post("/addSubscription", SubscriptionController.addSubscription);
app.post("/getSubscriptionById", SubscriptionController.getSubscriptionById);
app.post("/deleteSubscription", SubscriptionController.deleteSubscription);

///////CLIENT
app.get("/getFreeInfo", checkAuth, ClientController.getFreeInfo);
app.post("/getDenyVerfifcation", checkAuth, ClientController.getDenyVerfifcation);
app.post("/addClient", ClientController.addClient);
app.post("/getClients", checkAuth, ClientController.getClients);
app.get("/getClientSources", checkAuth, ClientController.getClientSources);
app.post("/searchClient", checkAuth, ClientController.searchClient);
app.post("/deleteClient", ClientController.deleteClient);
app.post("/deleteClientAdmin", ClientController.deleteClientAdmin);
app.post("/getClientDataForId", ClientController.getClientDataForId);
app.post("/deleteClientAdress", ClientController.deleteClientAdress);
app.post("/updateClientData", ClientController.updateClientData);
app.post("/updateClientAdditionalPhones", checkAuth, ClientController.updateClientAdditionalPhones);
app.post("/getClientOperationLog", ClientController.getClientOperationLog);
app.post("/updateClientOperationLog", ClientController.updateClientOperationLog);
app.post("/updateClientFranchisee", ClientController.updateClientFranchisee);
app.post("/getClientsForExcel", checkAuth, ClientController.getClientsForExcel);
app.post("/getFranchiseeClientsWithRecentOrders", checkAuth, ClientController.getFranchiseeClientsWithRecentOrders);
app.post("/getNotVerifyClients", ClientController.getNotVerifyClients);
app.post("/clientAddPassword", ClientController.clientAddPassword);
app.get("/checkClientsCoincidences", ClientController.checkClientsCoincidences)
app.get("/addPhoneForAddress", ClientController.addPhoneForAddress)
app.post("/transferOrders", ClientController.transferOrders)
app.get("/getInvoiceGlobalCounter", checkAuth, InvoiceCounterController.getInvoiceGlobalCounter);
app.post("/setInvoiceGlobalCounter", checkAuth, InvoiceCounterController.setInvoiceGlobalCounter);
app.get("/getMobileOrderCutoffSettings", checkAuth, MobileAppSettingsController.getMobileOrderCutoffSettings);
app.post("/setMobileOrderCutoffSettings", checkAuth, MobileAppSettingsController.setMobileOrderCutoffSettings);
app.get("/getAppVersionSettings", checkAuth, MobileAppSettingsController.getAppVersionSettings);
app.post("/setAppVersionSettings", checkAuth, MobileAppSettingsController.setAppVersionSettings);
app.get("/getMaintenanceStatusMobile", MobileAppSettingsController.getMaintenanceStatusMobile);
app.post("/setMaintenanceSettings", checkAuth, MobileAppSettingsController.setMaintenanceSettings);

///////COURIER
app.get("/getFreeInfoCourier", checkAuth, CourierController.getFreeInfoCourier);
app.get("/getFirstOrderForToday", checkAuth, CourierController.getFirstOrderForToday);
app.get("/getCourierRating", checkAuth, CourierController.getCourierRating);
app.post("/updateOrderList", checkAuth, CourierController.updateOrderList);
app.post("/addCourier", CourierController.addCourier);
app.post("/getCouriers", checkAuth, CourierController.getCouriers);
app.post("/searchCourier", checkAuth, CourierController.searchCourier);
app.post(
    "/getCourierDataForId",
    checkAuth,
    CourierController.getCourierDataForId
);
app.post("/updateCourierData", CourierController.updateCourierData);
app.post("/deleteCourier", CourierController.deleteCourier);
app.post("/getActiveOrdersCourier", CourierController.getActiveOrdersCourier)
app.post("/getDeliveredOrdersCourier", CourierController.getDeliveredOrdersCourier)
app.post("/getDeliveredOrdersCourierTagCounts", CourierController.getDeliveredOrdersCourierTagCounts)
app.post("/updateCourierOrderStatus", checkAuth, CourierController.updateCourierOrderStatus)

///////PROMOCODE
app.post("/addPromoCode", PromoCodeController.addPromoCode);
app.post("/getPromoCodes", PromoCodeController.getPromoCodes);
app.post("/searchPromoCode", PromoCodeController.searchPromoCode);
app.post("/deletePromoCode", PromoCodeController.deletePromoCode);

///////ORDER
app.get("/getFreeInfoOrder", checkAuth, OrderController.getFreeInfoOrder);
app.get("/clearOrdersForAggregator", OrderController.clearOrdersForAggregator)
app.post("/getAdditionalOrders", checkAuth, OrderController.getAdditionalOrders);
app.get("/getActiveOrdersKol", checkAuth, OrderController.getActiveOrdersKol)
app.post("/addOrder", checkAuth, OrderController.addOrder);
app.post("/addOrder2", checkAuth, checkRole(["user"]), OrderController.addOrder2);
app.post("/getOrders", checkAuth, OrderController.getOrders);
app.post("/getClientOrders", OrderController.getClientOrders);
app.post("/getOrdersForExcel", checkAuth, OrderController.getOrdersForExcel);
app.post("/getClientOrdersForExcel", checkAuth, OrderController.getClientOrdersForExcel);
app.post("/getOrderDataForId", OrderController.getOrderDataForId);
app.post("/updateOrder", checkAuth, OrderController.updateOrder);
app.post("/updateOrderAddress", checkAuth, OrderController.updateOrderAddress);
app.post("/updateOrderTransfer", OrderController.updateOrderTransfer);
app.post("/getCompletedOrders", checkAuth, OrderController.getCompletedOrders)
app.post("/deleteOrder", checkAuth, OrderController.deleteOrder)
app.post("/getOrdersForAggregator", OrderController.getOrdersForAggregator)
app.get("/fixRinat", OrderController.fixRinat)
app.post("/sendOrderChatMessage", OrderChatController.sendMessageAsClient);
app.post("/getOrderChatMessages", OrderChatController.getMessagesAsClient);
app.post("/getCancelledOrders", OrderController.getCancelledOrders)
app.get("/getCancelledOrdersCount", OrderController.getCancelledOrdersCount)
app.get("/getResultForToday", OrderController.getResultForToday)
app.post("/toTomorrow", OrderController.toTomorrow)
app.post("/addOrderToAggregator", OrderController.addOrderToAggregator)
app.get("/getAllOrderForToday", OrderController.getAllOrderForToday)
app.get("/fixOrdersSum", OrderController.fixOrdersSum)
//////DEPARTMENT
app.get("/getDepartments", checkAuth, requireSuperAdmin, DepartmentController.getDepartments)
app.get("/getFirstQueue", checkAuth, requireDepartment, DepartmentController.getFirstQueue)
app.get("/departmentSkip", checkAuth, requireDepartment, DepartmentController.departmentSkip)
app.post("/addDepartment", checkAuth, requireSuperAdmin, DepartmentController.addDepartment)
app.post("/getDepartmentData", checkAuth, requireSuperAdmin, DepartmentController.getDepartmentData)
app.post("/updateDepartmentData", checkAuth, requireSuperAdmin, DepartmentController.updateDepartmentData)
app.post("/deleteDepartment", checkAuth, requireSuperAdmin, DepartmentController.deleteDepartment)
app.post("/departmentAction", checkAuth, requireDepartment, DepartmentController.departmentAction)
app.post("/departmentDefect", checkAuth, requireDepartmentOrSuperAdmin, DepartmentController.departmentDefect)
app.post("/adjustFranchiseeBottleLimit", checkAuth, requireSuperAdmin, DepartmentController.adjustFranchiseeBottleLimit)
app.post("/setFranchiseeBottleLimit", checkAuth, requireSuperAdmin, DepartmentController.setFranchiseeBottleLimit)
app.post("/getFranchiseeRealizationHint", checkAuth, requireSuperAdmin, DepartmentController.getFranchiseeRealizationHint)
app.post("/getBottleReport", checkAuth, requireSuperAdmin, DepartmentController.getBottleReport)
app.post("/compensateFranchiseeBottles", checkAuth, requireSuperAdmin, DepartmentController.compensateFranchiseeBottles)
app.post("/getEmptyShortfallOrders", checkAuth, requireSuperAdmin, DepartmentController.getEmptyShortfallOrders)
app.post("/markShortfallOrderReviewed", checkAuth, requireSuperAdmin, DepartmentController.markShortfallOrderReviewed)
app.get("/getLapsedClientsAdmin", checkAuth, requireSuperAdmin, ClientActivityController.getLapsedClientsAdmin)
app.post("/getClientAuthEventsAdmin", checkAuth, requireSuperAdmin, ClientActivityController.getClientAuthEventsAdmin)
// Vodoley: заказы из их выдачи и их база клиентов (utils/vodoleyOrdersSync.js, utils/vodoleyClientsImport.js)
const uploadVodoleyClients = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
app.post("/syncVodoleyOrdersAdmin", checkAuth, requireSuperAdmin, VodoleyController.syncVodoleyOrdersAdmin)
app.post("/getVodoleyOrdersAdmin", checkAuth, requireSuperAdmin, VodoleyController.getVodoleyOrdersAdmin)
app.post("/deleteVodoleyTestOrdersAdmin", checkAuth, requireSuperAdmin, VodoleyController.deleteVodoleyTestOrdersAdmin)
app.post("/importVodoleyClientsAdmin", checkAuth, requireSuperAdmin, uploadVodoleyClients.single("file"), VodoleyController.importVodoleyClientsAdmin)
app.post("/getVodoleyClientsAdmin", checkAuth, requireSuperAdmin, VodoleyController.getVodoleyClientsAdmin)
app.post("/getVodoleyPrepaidClientsAdmin", checkAuth, requireSuperAdmin, VodoleyController.getVodoleyPrepaidClientsAdmin)
// Чьи бутыли где: курьеры и аквамаркеты (utils/bottleOwnership.js)
app.post("/getBottleOwnersAdmin", checkAuth, requireSuperAdmin, BottleOwnershipController.getBottleOwnersAdmin)
app.post("/getFranchiseeBottleLocations", checkAuth, requireSuperAdmin, BottleOwnershipController.getFranchiseeBottleLocations)
app.post("/getCourierBottleQueuesAdmin", checkAuth, requireSuperAdmin, BottleOwnershipController.getCourierBottleQueuesAdmin)
app.post("/setCourierBottleQueuesAdmin", checkAuth, requireSuperAdmin, BottleOwnershipController.setCourierBottleQueuesAdmin)
app.post("/getAquaMarketForeignStockAdmin", checkAuth, requireSuperAdmin, BottleOwnershipController.getAquaMarketForeignStockAdmin)
app.post("/setAquaMarketForeignStockAdmin", checkAuth, requireSuperAdmin, BottleOwnershipController.setAquaMarketForeignStockAdmin)
app.post("/getDepartmentHistory", checkAuth, requireSuperAdmin, DepartmentController.getDepartmentHistory)
app.post("/getDepartmentInfo", checkAuth, requireSuperAdmin, DepartmentController.getDepartmentInfo)
app.post("/getDepartmentInfoFranchisee", checkAuth, requireSuperAdmin, DepartmentController.getDepartmentInfoFranchisee)
app.post("/deleteDepartmentHistory", checkAuth, requireDepartmentOrSuperAdmin, DepartmentController.deleteDepartmentHistory)
app.post("/getReceivHistory", checkAuth, requireDepartment, DepartmentController.getReceivHistory)
app.post("/syncFranchiseeCourierData", checkAuth, requireSuperAdmin, DepartmentController.syncFranchiseeCourierData)

////////NOTIFICATION
app.post("/getNotifications", NotificationController.getNotifications);
app.post("/getNotificationDataForId", NotificationController.getNotificationDataForId);
app.post("/deleteNotification", NotificationController.deleteNotification);


//////MOBILE
app.post("/sendMail", MobileController.sendMail);
app.post("/sendMailRecovery", MobileController.sendMailRecovery);
app.post("/codeConfirm", MobileController.codeConfirm);
app.post("/clientRegister", MobileController.clientRegister);
app.post("/clientLogin", MobileController.clientLogin);
app.post("/sendLoginOtp", MobileController.sendLoginOtp);
app.post("/clientLoginOtp", MobileController.clientLoginOtp);
app.post("/updateForgottenPassword", MobileController.updateForgottenPassword);
app.post("/addClientAddress", checkAuth, MobileController.addClientAddress);
app.post("/updateClientAddress", checkAuth, MobileController.updateClientAddress);
app.post("/getClientAddresses", checkAuth, MobileController.getClientAddresses);
app.post("/getClientDataMobile", MobileController.getClientDataMobile);
app.post("/generateInvoicePdfMobile", checkAuth, MobileController.generateInvoicePdfMobile);
// Счета юрлиц и сверка с выпиской ForteBusiness
app.post("/checkInvoicePaymentMobile", checkAuth, InvoiceController.checkInvoicePaymentMobile);
app.post("/getInvoices", checkAuth, InvoiceController.getInvoices);
app.post("/confirmInvoicePayment", checkAuth, InvoiceController.confirmInvoicePayment);
app.post("/cancelInvoice", checkAuth, InvoiceController.cancelInvoice);
app.post("/getBankTransactionsAdmin", checkAuth, requireSuperAdmin, InvoiceController.getBankTransactionsAdmin);
app.post("/resolveBankTransactionAdmin", checkAuth, requireSuperAdmin, InvoiceController.resolveBankTransactionAdmin);
app.post("/syncBankStatementAdmin", checkAuth, requireSuperAdmin, InvoiceController.syncBankStatementAdmin);
app.post("/updateClientDataMobile", MobileController.updateClientDataMobile);
app.post("/sendSupportMessage", MobileController.sendSupportMessage);
app.post("/getSupportMessages", MobileController.getSupportMessages);
app.post("/replyToSupportMessage", MobileController.replyToSupportMessage);
app.post("/deleteClientMobile", MobileController.deleteClientMobile);
app.post("/createTestAccount", MobileController.createTestAccount);
app.post("/refreshToken", MobileController.refreshToken);
app.post("/logOutClient", MobileController.logOutClient);
app.post("/addOrderClientMobile", MobileController.addOrderClientMobile);
app.post("/getActiveOrdersMobile", MobileController.getActiveOrdersMobile);
app.post("/getClientOrdersMobile", MobileController.getClientOrdersMobile);
app.post("/getCourierLocation", MobileController.getCourierLocation)
app.post("/saveFcmToken", MobileController.saveFcmToken)
app.post("/removeFcmToken", MobileController.removeFcmToken)
app.post("/getOrderDataMobile", MobileController.getOrderDataMobile)
app.post("/cancelOrderMobile", MobileController.cancelOrderMobile)
app.post("/updateOrderDataMobile", MobileController.updateOrderDataMobile)
app.post("/updateOrderCommentMobile", MobileController.updateOrderCommentMobile)
app.post("/submitOrderReviewMobile", MobileController.submitOrderReviewMobile)
app.post("/getLastOrderMobile", MobileController.getLastOrderMobile)
app.post("/requestMasterCallMobile", checkAuth, checkRole(["client"]), MobileController.requestMasterCallMobile)
app.post("/codeConfirmForgotPassword", MobileController.codeConfirmForgotPassword)
app.post("/sendMailForgotPassword", MobileController.sendMailForgotPassword)

//////PARTNER (приложение tibetskaya_partner, см. Controllers/PartnerController.js)
app.post("/sendPartnerRegisterOtp", PartnerController.sendPartnerRegisterOtp);
app.post("/partnerCodeConfirm", PartnerController.partnerCodeConfirm);
app.post("/partnerRegister", PartnerController.partnerRegister);
app.post("/sendPartnerLoginOtp", PartnerController.sendPartnerLoginOtp);
app.post("/partnerLoginOtp", PartnerController.partnerLoginOtp);
app.post("/getPartnerDataMobile", checkAuthPartner, PartnerController.getPartnerDataMobile);
app.post("/deletePartnerAccount", checkAuthPartner, PartnerController.deletePartnerAccount);
app.post("/getPartnerClients", checkAuthPartner, requireVerifiedPartner, PartnerProgramController.getPartnerClients);
app.post("/hidePartnerClient", checkAuthPartner, requireVerifiedPartner, PartnerProgramController.hidePartnerClient);
app.post("/getPartnerTransactions", checkAuthPartner, requireVerifiedPartner, PartnerProgramController.getPartnerTransactions);
app.post("/updatePartnerCardData", checkAuthPartner, requireVerifiedPartner, PartnerProgramController.updatePartnerCardData);
app.post("/requestPartnerWithdrawal", checkAuthPartner, requireVerifiedPartner, PartnerProgramController.requestPartnerWithdrawal);
app.post("/savePartnerPushToken", checkAuthPartner, PartnerProgramController.savePartnerPushToken);
app.post("/removePartnerPushToken", checkAuthPartner, PartnerProgramController.removePartnerPushToken);
// CRM: привязка клиента к партнёру (страница клиента, суперадмин)
app.post("/searchPartnersAdmin", checkAuth, requireSuperAdmin, PartnerAdminController.searchPartnersAdmin);
app.post("/getClientPartnerAdmin", checkAuth, requireSuperAdmin, PartnerAdminController.getClientPartnerAdmin);
app.post("/setClientPartner", checkAuth, requireSuperAdmin, PartnerAdminController.setClientPartner);
app.post("/getPartnersAdmin", checkAuth, requireSuperAdmin, PartnerManagementController.getPartnersAdmin);
app.post("/getPartnerDetailsAdmin", checkAuth, requireSuperAdmin, PartnerManagementController.getPartnerDetailsAdmin);
app.post("/setPartnerStatusAdmin", checkAuth, requireSuperAdmin, PartnerManagementController.setPartnerStatusAdmin);
app.post("/setPartnerRatesAdmin", checkAuth, requireSuperAdmin, PartnerManagementController.setPartnerRatesAdmin);
app.post("/setPartnerReferralCodeAdmin", checkAuth, requireSuperAdmin, PartnerManagementController.setPartnerReferralCodeAdmin);
app.post("/resolvePartnerWithdrawalAdmin", checkAuth, requireSuperAdmin, PartnerManagementController.resolvePartnerWithdrawalAdmin);
app.post("/setPartnerVerificationAdmin", checkAuth, requireSuperAdmin, PartnerManagementController.setPartnerVerificationAdmin);
app.post("/runPartnerLapseCheckAdmin", checkAuth, requireSuperAdmin, PartnerManagementController.runPartnerLapseCheckAdmin);
app.post("/sendPartnerNotificationAdmin", checkAuth, requireSuperAdmin, PartnerManagementController.sendPartnerNotificationAdmin);

//////CAR WASH (купон на мойку за доставленный заказ; кабинет мойки в CRM, см. Controllers/CarWashController.js)
app.post("/carWashLogin", CarWashController.carWashLogin);
app.post("/getCarWashMe", checkAuthCarWash, CarWashController.getCarWashMe);
app.post("/redeemCarWashCoupon", checkAuthCarWash, CarWashController.redeemCarWashCoupon);
app.post("/getCarWashRedemptions", checkAuthCarWash, CarWashController.getCarWashRedemptions);
app.post("/getCarWashCouponsMobile", checkAuth, checkRole(["client"]), CarWashController.getCarWashCouponsMobile);
app.post("/trackCarWashCouponEvent", checkAuth, checkRole(["client"]), CarWashController.trackCarWashCouponEvent);
app.post("/getCarWashCouponStatsAdmin", checkAuth, requireSuperAdmin, CarWashAdminController.getCarWashCouponStatsAdmin);
app.post("/getCarWashesAdmin", checkAuth, requireSuperAdmin, CarWashAdminController.getCarWashesAdmin);
app.post("/saveCarWashAdmin", checkAuth, requireSuperAdmin, CarWashAdminController.saveCarWashAdmin);
app.post("/setCarWashStatusAdmin", checkAuth, requireSuperAdmin, CarWashAdminController.setCarWashStatusAdmin);
app.post("/saveCarWashUserAdmin", checkAuth, requireSuperAdmin, CarWashAdminController.saveCarWashUserAdmin);
app.post("/setCarWashUserStatusAdmin", checkAuth, requireSuperAdmin, CarWashAdminController.setCarWashUserStatusAdmin);
app.post("/getCarWashCouponsAdmin", checkAuth, requireSuperAdmin, CarWashAdminController.getCarWashCouponsAdmin);

//////DELIVERY PARTNER (партнёры по доставке: кабинет в CRM с заказами своих курьеров, см. Controllers/DeliveryPartnerController.js)
app.post("/deliveryPartnerLogin", DeliveryPartnerController.deliveryPartnerLogin);
app.post("/getDeliveryPartnerMe", checkAuthDeliveryPartner, DeliveryPartnerController.getDeliveryPartnerMe);
app.post("/getDeliveryPartnerOrders", checkAuthDeliveryPartner, DeliveryPartnerController.getDeliveryPartnerOrders);
app.post("/getDeliveryPartnersAdmin", checkAuth, requireSuperAdmin, DeliveryPartnerAdminController.getDeliveryPartnersAdmin);
app.post("/saveDeliveryPartnerAdmin", checkAuth, requireSuperAdmin, DeliveryPartnerAdminController.saveDeliveryPartnerAdmin);
app.post("/setDeliveryPartnerStatusAdmin", checkAuth, requireSuperAdmin, DeliveryPartnerAdminController.setDeliveryPartnerStatusAdmin);
app.post("/searchCouriersForDeliveryPartnerAdmin", checkAuth, requireSuperAdmin, DeliveryPartnerAdminController.searchCouriersForDeliveryPartnerAdmin);
app.post("/setCourierDeliveryPartnerAdmin", checkAuth, requireSuperAdmin, DeliveryPartnerAdminController.setCourierDeliveryPartnerAdmin);
////////ANALYTICS
app.post("/getAnalyticsData", AnalyticsController.getAnalyticsData)
app.post("/getChartByOp", AnalyticsController.getChartByOp)
app.post("/getClientsByOpForm", AnalyticsController.getClientsByOpForm)
app.post("/getAdditionalRevenue", AnalyticsController.getAdditionalRevenue)
app.post("/getFranchiseeAnalytics", AnalyticsController.getFranchiseeAnalytics)
app.post("/getSAGeneralInfo", AnalyticsController.getSAGeneralInfo)

////////ADS PARTNER API (отдельный ключ для рекламного агентства, см. utils/checkAdsApiKey.js)
app.get("/ads/registrations", checkAdsApiKey, AdsAnalyticsController.getRegistrations)
app.get("/ads/orders", checkAdsApiKey, AdsAnalyticsController.getOrders)
app.get("/ads/repeat-orders", checkAdsApiKey, AdsAnalyticsController.getRepeatOrders)

////////TRACKING (зеркало клиентского Meta Pixel с App-лендинга в CAPI, см. utils/metaConversionsApi.js)
app.post("/api/track-download", TrackingController.trackDownload)

/////////////COURIERAGGREGATOR
app.post("/courierAggregatorTestLog", CourierAggregatorController.courierAggregatorTestLog)
app.get("/getCourierAggregatorData", checkAuthAggregator, CourierAggregatorController.getCourierAggregatorData)
app.get("/appointmentFranchisee", CourierAggregatorController.appointmentFranchisee)
app.get("/getCourierAggregatorIncome", checkAuthAggregator, CourierAggregatorController.getCourierAggregatorIncome)
app.get("/getCourierAggregatorAvailableIncome", checkAuthAggregator, CourierAggregatorController.getCourierAggregatorAvailableIncome)
app.get("/getCourierAggregatorDeliveredBottlesToday", checkAuthAggregator, CourierAggregatorController.getCourierAggregatorDeliveredBottlesToday)
app.get("/getCourierAggregatorCashIncome", checkAuthAggregator, CourierAggregatorController.getCourierAggregatorCashIncome)
app.get("/getCourierAggregatorRating", checkAuthAggregator, CourierAggregatorController.getCourierAggregatorRating)
app.post("/getCourierAggregatorIncomeLogs", CourierAggregatorController.getCourierAggregatorIncomeLogs)
app.post("/deleteCourierAggregatorIncomeLog", CourierAggregatorController.deleteCourierAggregatorIncomeLog)
app.post("/updateCourierAggregatorIncomeLogOpForm", CourierAggregatorController.updateCourierAggregatorIncomeLogOpForm)
app.post("/createCourierAggregator", CourierAggregatorController.createCourierAggregator)
app.post("/courierAggregatorSendCode", CourierAggregatorController.courierAggregatorSendCode)
app.post("/getCourierAggregatorDataForAdmin", CourierAggregatorController.getCourierAggregatorDataForAdmin)
app.post("/courierAggregatorCodeConfirm", CourierAggregatorController.courierAggregatorCodeConfirm)
app.post("/courierAggregatorLogin", CourierAggregatorController.courierAggregatorLogin)
app.post("/courierAggregatorRegister", CourierAggregatorController.courierAggregatorRegister)
app.post("/updateCourierAggregatorData", CourierAggregatorController.updateCourierAggregatorData)
app.post("/updateCourierAggregatorDataFull", CourierAggregatorController.updateCourierAggregatorDataFull)
app.post("/completeOrderCourierAggregator", checkAuthAggregator, CourierAggregatorController.completeOrderCourierAggregator)
app.post("/getCourierAggregatorOrdersHistory", checkAuthAggregator, CourierAggregatorController.getCourierAggregatorOrdersHistory)
app.post("/cancelOrderCourierAggregator", checkAuthAggregator, CourierAggregatorController.cancelOrderCourierAggregator)
app.post("/createOrderKaspiQrCourierAggregator", checkAuthAggregator, CourierAggregatorController.createOrderKaspiQrCourierAggregator)
app.post("/checkOrderKaspiQrCourierAggregator", checkAuthAggregator, CourierAggregatorController.checkOrderKaspiQrCourierAggregator)
app.post("/requestWithdrawalCourierAggregator", checkAuthAggregator, CourierAggregatorController.requestWithdrawalCourierAggregator)
app.post("/getCourierAggregators", CourierAggregatorController.getCourierAggregators)
app.post("/getOrdersWithCourierAggregator", CourierAggregatorController.getOrdersWithCourierAggregator)
app.post("/courier/sendOrderChatMessage", checkAuthAggregator, OrderChatController.sendMessageAsCourier);
app.post("/courier/getOrderChatMessages", checkAuthAggregator, OrderChatController.getMessagesAsCourier);
app.post("/getCompletedOrCancelledOrdersFromCourierAggregator", CourierAggregatorController.getCompletedOrCancelledOrdersFromCourierAggregator)
app.post("/clearCourierAggregatorOrders", CourierAggregatorController.clearCourierAggregatorOrders)
app.get("/getActiveCourierAggregators", CourierAggregatorController.getActiveCourierAggregators)
app.get("/getAllCouriersWithOrderCount", CourierAggregatorController.getAllCouriersWithOrderCount)
app.post("/assignOrderToCourier", CourierAggregatorController.assignOrderToCourier)
app.post("/removeOrderFromCourier", CourierAggregatorController.removeOrderFromCourier)
app.post("/assignAquaMarketToCourier", CourierAggregatorController.assignAquaMarketToCourier)
app.post("/resendNotificationToCourier", CourierAggregatorController.resendNotificationToCourier)
app.post("/updateCourierOrdersSequence", CourierAggregatorController.updateCourierOrdersSequence)
app.post("/resetCourierOrders", CourierAggregatorController.resetCourierOrders)
app.post("/needToGiveTheOrderToCourier", CourierAggregatorController.needToGiveTheOrderToCourier)
app.post("/testPushNotificationClient", CourierAggregatorController.testPushNotificationClient)
app.post("/changePasswordCourierAggregator", CourierAggregatorController.changePasswordCourierAggregator)
app.post("/deleteCourierAggregator", CourierAggregatorController.deleteCourierAggregator)

/////////////AQUAMARKET
app.post("/addAquaMarket", AquaMarketController.addAquaMarket)
app.post("/getAquaMarkets", AquaMarketController.getAquaMarkets)
app.post("/getAquaMarketData", AquaMarketController.getAquaMarketData)
app.post("/updateAquaMarketData", AquaMarketController.updateAquaMarketData)
app.post("/deleteAquaMarket", AquaMarketController.deleteAquaMarket)
app.post("/getAquaMarketHistory", AquaMarketController.getAquaMarketHistory)
app.post("/aquaMarketAction", AquaMarketController.aquaMarketAction)
app.post("/aquaMarketFill", AquaMarketController.aquaMarketFill)
app.post("/aquaMarketLogin", AquaMarketController.aquaMarketLogin)
app.post("/getAquaMarketPickupPayments", AquaMarketController.getAquaMarketPickupPayments)
app.post("/getAquaMarketGivingAnalytics", checkAuth, requireSuperAdmin, AquaMarketController.getAquaMarketGivingAnalytics)

///////FA MOBILE
app.post("/franchiseeLogin", FAMobileController.franchiseeLogin)
app.get("/getFranchiseeData", FAMobileController.getFranchiseeData)
app.post("/mobileAquaMarketLogin", FAMobileController.aquaMarketLogin)
app.get("/getAquaMarketDataMobile", FAMobileController.getAquaMarketData)
app.get("/getAquaMarketCouriers", FAMobileController.getAquaMarketCouriers)
app.post("/releaseBottlesAquaMarket", FAMobileController.releaseBottles)
app.post("/acceptBottlesAquaMarket", FAMobileController.acceptBottles)
app.post("/createAquaMarketPickupQr", FAMobileController.createPickupQr)
app.post("/checkAquaMarketPickupQr", FAMobileController.checkPickupQr)
app.post("/completeAquaMarketPickup", FAMobileController.completePickup)
app.get("/getAquaMarketAnalytics", FAMobileController.getAquaMarketAnalytics)
app.get("/getAquaMarketBottleHistory", FAMobileController.getAquaMarketBottleHistory)
app.get("/getFranchiseeMainData", FAMobileController.getFranchiseeMainData)
app.get("/getFranchiseeAnalytics", FAMobileController.getFranchiseeAnalytics)
app.post("/toggleAquaMarketOnline", FAMobileController.toggleAquaMarketOnline)
app.post("/franchiseeAquaMarketAction", FAMobileController.franchiseeAquaMarketAction)
app.get("/getFranchiseeAquaMarketHistory", FAMobileController.getFranchiseeAquaMarketHistory)
app.get("/getFranchiseeBottleReportMobile", FAMobileController.getFranchiseeBottleReportMobile)
app.get("/getFranchiseeBottleLocationsMobile", FAMobileController.getFranchiseeBottleLocationsMobile)

///////FAQ
app.post("/addFaq", FaqController.addFaq);
app.get("/getFaq", FaqController.getFaq);
app.post("/updateFaq", FaqController.updateFaq);
app.post("/deleteFaq", FaqController.deleteFaq);

///////PAYMENT (Pay Plus → API ventrapay.net)
app.use("/api/payment", paymentRoutes);
app.post(
    "/getClientPaymentsForSuperAdmin",
    checkAuth,
    PaymentController.getClientPaymentsForSuperAdmin
);
app.post("/getClientPaymentHistory", checkAuth, PaymentController.getClientPaymentHistory);


///////APIPAY (Kaspi Pay через QR — https://apipay.kz/docs)
// Счета пополнения — только сам клиент (клиент из токена, чужой счёт — 404); пакетная проверка — суперадмин
app.post("/api/apipay/qr/create", checkAuth, checkRole(["client"]), ApiPayController.createQrInvoice);
app.post("/api/apipay/qr/check", checkAuth, requireSuperAdmin, ApiPayController.checkQrInvoicesStatus);
app.get("/api/apipay/qr/:id", checkAuth, checkRole(["client"]), ApiPayController.getQrInvoice);
app.post("/api/apipay/qr/:id/cancel", checkAuth, checkRole(["client"]), ApiPayController.cancelQrInvoice);
app.post(
    "/getCourierQrInvoicesForSuperAdmin",
    checkAuth,
    ApiPayController.getCourierQrInvoicesForSuperAdmin
);
// /api/apipay/webhook зарегистрирован выше с express.raw()

///////BUSSINESSCENTER
app.post("/getActiveCourierAggregatorsForBussinessCenter", BussinessCenterController.getActiveCourierAggregatorsForBussinessCenter)
app.post("/getActiveOrdersForBussinessCenter", BussinessCenterController.getActiveOrdersForBussinessCenter)
app.post("/getCompletedOrdersForBussinessCenter", BussinessCenterController.getCompletedOrdersForBussinessCenter)
app.post("/getCancelledOrdersForBussinessCenter", BussinessCenterController.getCancelledOrdersForBussinessCenter)

app.post("/riseAgency", (req, res) => {
    const expectedToken = process.env.RISE_AGENCY_API_TOKEN;

    if (!expectedToken) {
        console.log("RISE_AGENCY_API_TOKEN не задан в .env");
        return res.status(500).json({ message: "Сервис временно недоступен" });
    }

    const providedToken = req.headers["x-api-token"];

    if (!providedToken || typeof providedToken !== "string") {
        console.log("Нет доступа по токену");
        return res.status(401).json({ message: "Нет доступа" });
    }
    const isValid = providedToken === expectedToken;

    if (!isValid) {
        console.log("Нет доступа по токену isValid");
        return res.status(401).json({ message: "Нет доступа" });
    }

    console.log(req.body);
    res.status(200).json({ message: "Agency risen successfully" });
})

server.listen(process.env.PORT, () => {
    console.log(`Server is running on port ${process.env.PORT}`);

    startCourierIdleOfflineCheck();
    startPartnerLapseCheck();
    startBankStatementSync();
    startForteSessionsWatcher();

    // if (process.env.WHATSAPP_WEB_AUTOSTART !== "false") {
    //     console.log(
    //         "[WhatsApp OTP] Автозапуск WhatsApp Web-клиента (QR в консоли при первом входе)"
    //     );
    //     startWhatsAppWebClient().catch((e) =>
    //         console.error("[WhatsApp Web] Ошибка старта:", e?.message || e)
    //     );
    // }
});

const gracefulShutdown = async () => {
    await shutdownWhatsAppWeb();
    process.exit(0);
};
process.once("SIGINT", gracefulShutdown);
process.once("SIGTERM", gracefulShutdown);