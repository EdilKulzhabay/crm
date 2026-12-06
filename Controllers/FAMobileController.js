import User from "../Models/User.js";
import AquaMarket from "../Models/AquaMarket.js";
import AquaMarketHistory from "../Models/AquaMarketHistory.js";
import CourierAggregator from "../Models/CourierAggregator.js";
import ApiPayInvoice from "../Models/ApiPayInvoice.js";
import Order from "../Models/Order.js";
import bcrypt from "bcrypt";
import { ACCOUNTING_HISTORY_ACTIONS } from "../utils/orderEmptyBottles.js";
import { parseReportRange } from "../utils/bottleReport.js";
import { loadBottleReport } from "../utils/bottleReportLoader.js";
import { APP_AUTH_CODES, authenticateAppRequest, signAppToken, toAuthErrorResponse } from "../utils/franchiseeAppAuth.js";
import { FRANCHISEE_ROLE } from "../utils/departmentBottleLedger.js";
import { describeTakeShortage, franchiseeActionFlow, incFor, isInvoicePaid, pairTotal, parseBottlePair, parseOptionalCourierId, parsePaymentType, parsePickupAmount, parseTakeBottles, stockFilter, takeStockFilter } from "../utils/aquaMarketStock.js";
import { createQrInvoice as apipayCreateQrInvoice, getInvoice as apipayGetInvoice } from "../utils/apipay.js";

// ─── Helpers ─────────────────────────────────────────────────────────────────

// Сессии приложения — utils/franchiseeAppAuth.js (401 — выход, 403 ACCOUNT_BLOCKED / WRONG_ROLE — тоже выход)
const findFranchisee = (id) => User.findById(id).select("-password");
const findAquaMarket = (id) => AquaMarket.findById(id).select("-password");

const verifyFranchiseeToken = (req) => authenticateAppRequest(req, {
    findAccount: findFranchisee,
    secret: process.env.SecretKey,
    requireRole: FRANCHISEE_ROLE,
    requireActive: true,
});

const verifyAquaMarketToken = (req) => authenticateAppRequest(req, {
    findAccount: findAquaMarket,
    secret: process.env.SecretKey,
});

const sendAppError = (res, error, context) => {
    const { status, body } = toAuthErrorResponse(error);
    if (status >= 500) console.error(`[${context}]`, error);
    return res.status(status).json(body);
};

const LOGIN_FAILED_MESSAGE = "Неверный логин или пароль";

// ─── Склад аквамаркета (без транзакций: атомарный $inc + откат при сбое) ────────

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const negateInc = (inc) => Object.fromEntries(Object.entries(inc).map(([key, value]) => [key, -value]));
const NO_BOTTLES_MESSAGE = "Укажите количество бутылей";

const findCourierOrFail = async (courierId, fields) => {
    if (!courierId) return null;
    const courier = await CourierAggregator.findById(courierId).select(fields).lean();
    if (!courier) throw httpError(404, "Курьер не найден");
    return courier;
};

/** Атомарно меняет склад; null от findOneAndUpdate = остатка не хватило */
const updateAquaMarketStock = async (filter, inc, insufficientMessage) => {
    const updated = await AquaMarket.findOneAndUpdate(filter, { $inc: inc }, { new: true }).select("-password");
    if (!updated) throw httpError(400, insufficientMessage);
    return updated;
};

const revertAquaMarketStock = (aquaMarketId, inc) =>
    AquaMarket.updateOne({ _id: aquaMarketId }, { $inc: negateInc(inc) })
        .catch((error) => console.error(`[aquaMarketStock] НЕ удалось откатить склад ${aquaMarketId}`, inc, error));

/** Обновляет курьера; при сбое откатывает склад и пробрасывает ошибку */
const updateCourierOrRevert = async (courierId, courierUpdate, aquaMarketId, stockInc) => {
    try {
        await CourierAggregator.updateOne({ _id: courierId }, courierUpdate);
    } catch (error) {
        await revertAquaMarketStock(aquaMarketId, stockInc);
        throw error;
    }
};

/** История — журнал уже проведённой операции: её сбой не отменяет движение бутылей, но пишется в лог */
const recordAquaMarketHistory = (entry) =>
    AquaMarketHistory.create(entry)
        .catch((error) => console.error("[aquaMarketHistory] не удалось записать историю", entry, error));
const readLoginField = (value) => (typeof value === "string" ? value.trim() : "");

// Убирает из FIFO-очереди курьера полные бутыли, ранее выданные ИМЕННО этим аквамаркетом
// (если курьер возвращает их обратно тому же аквамаркету — они не были и не будут реализованы).
const refundBottleQueueForMarket = (queue, aquaMarketId, refundB12, refundB19) => {
    let remainB12 = refundB12;
    let remainB19 = refundB19;

    const workQueue = (queue || []).map(e => ({
        aquaMarketId: e.aquaMarketId,
        franchiseeId: e.franchiseeId,
        b12: Number(e.b12) || 0,
        b19: Number(e.b19) || 0,
    }));

    for (const entry of workQueue) {
        if (remainB12 <= 0 && remainB19 <= 0) break;
        if (String(entry.aquaMarketId) !== String(aquaMarketId)) continue;

        const take12 = Math.min(remainB12, entry.b12);
        const take19 = Math.min(remainB19, entry.b19);
        entry.b12 -= take12;
        entry.b19 -= take19;
        remainB12 -= take12;
        remainB19 -= take19;
    }

    return {
        newQueue: workQueue.filter(e => e.b12 > 0 || e.b19 > 0),
        unmatchedB12: remainB12,
        unmatchedB19: remainB19,
    };
};

// Бутыли отданы/приняты у этого курьера — убирает ВСЕ остановки "поездка в аквамаркет" на этот
// aquaMarketId из его очереди (не только активную), мутируя переданный updateOps добавлением
// $pull и (если удалена активная остановка) order в $set. См. аналогичную логику в
// aquaMarketAction (Controllers/AquaMarketController.js).
const applyAquaMarketStopRemoval = async (courierOrders, aquaMarketId, updateOps) => {
    const isMatchingStop = (o) => o.stopType === "aquaMarket" && String(o.aquaMarketId) === String(aquaMarketId);
    const orders = courierOrders || [];
    if (!orders.some(isMatchingStop)) return;

    const wasActiveStopRemoved = isMatchingStop(orders[0]);
    const remainingOrders = orders.filter((o) => !isMatchingStop(o));
    const nextStop = remainingOrders.length > 0 ? remainingOrders[0] : null;

    updateOps.$pull = { orders: { stopType: "aquaMarket", aquaMarketId } };
    if (wasActiveStopRemoved) {
        updateOps.$set = { ...(updateOps.$set || {}), order: nextStop };
        if (nextStop && nextStop.stopType !== "aquaMarket" && nextStop.orderId) {
            await Order.updateOne({ _id: nextStop.orderId }, { $set: { status: "onTheWay" } });
        }
    }
};

// ─── Franchisee ──────────────────────────────────────────────────────────────

export const franchiseeLogin = async (req, res) => {
    try {
        const mail = readLoginField(req.body?.mail);
        const password = typeof req.body?.password === "string" ? req.body.password : "";
        if (!mail || !password) return res.status(400).json({ success: false, message: LOGIN_FAILED_MESSAGE });

        const candidate = await User.findOne({ mail, role: FRANCHISEE_ROLE });
        const isValidPass = candidate ? await bcrypt.compare(password, candidate.password) : false;
        if (!isValidPass) return res.status(400).json({ success: false, message: LOGIN_FAILED_MESSAGE });
        if (candidate.status !== "active") {
            return res.status(403).json({ success: false, code: APP_AUTH_CODES.blocked, message: "Аккаунт заблокирован" });
        }

        const token = signAppToken(candidate._id, process.env.SecretKey);
        const { password: _, ...userData } = candidate.toObject();
        return res.json({ success: true, token, userData });
    } catch (error) {
        return sendAppError(res, error, "franchiseeLogin");
    }
};

// Вызывается при каждом запуске приложения: проверяет сессию и продлевает её новым токеном
export const getFranchiseeData = async (req, res) => {
    try {
        const user = await verifyFranchiseeToken(req);
        return res.json({ success: true, userData: user, token: signAppToken(user._id, process.env.SecretKey) });
    } catch (error) {
        return sendAppError(res, error, "getFranchiseeData");
    }
};

// ─── AquaMarket Auth ─────────────────────────────────────────────────────────

export const aquaMarketLogin = async (req, res) => {
    try {
        const userName = readLoginField(req.body?.userName);
        const password = typeof req.body?.password === "string" ? req.body.password : "";
        if (!userName || !password) return res.status(400).json({ success: false, message: LOGIN_FAILED_MESSAGE });

        const candidate = await AquaMarket.findOne({ userName });
        const isValidPass = candidate ? await bcrypt.compare(password, candidate.password) : false;
        if (!isValidPass) return res.status(400).json({ success: false, message: LOGIN_FAILED_MESSAGE });

        const token = signAppToken(candidate._id, process.env.SecretKey);
        const { password: _, ...userData } = candidate.toObject();
        return res.json({ success: true, token, userData });
    } catch (error) {
        return sendAppError(res, error, "aquaMarketLogin");
    }
};

// Вызывается при каждом запуске приложения: проверяет сессию и продлевает её новым токеном
export const getAquaMarketData = async (req, res) => {
    try {
        const aquaMarket = await verifyAquaMarketToken(req);
        return res.json({ success: true, userData: aquaMarket, token: signAppToken(aquaMarket._id, process.env.SecretKey) });
    } catch (error) {
        return sendAppError(res, error, "getAquaMarketData");
    }
};

// ─── AquaMarket — Couriers ────────────────────────────────────────────────────

export const getAquaMarketCouriers = async (req, res) => {
    try {
        const aquaMarket = await verifyAquaMarketToken(req);
        const couriers = await CourierAggregator.find({onTheLine: true})
            .select("_id fullName firstName lastName onTheLine")
            .lean();
        return res.json({ success: true, couriers });
    } catch (error) {
        return sendAppError(res, error, "getAquaMarketCouriers");
    }
};

// ─── AquaMarket — Release (Отпустить) ─────────────────────────────────────────

export const releaseBottles = async (req, res) => {
    try {
        const aquaMarket = await verifyAquaMarketToken(req);
        const courierId = parseOptionalCourierId(req.body?.courierId);
        const giveFull = parseBottlePair(req.body?.giveFull, "Полные");
        const receiveEmpty = parseBottlePair(req.body?.receiveEmpty, "Пустые");
        if (pairTotal(giveFull) + pairTotal(receiveEmpty) === 0) {
            return res.status(400).json({ success: false, message: NO_BOTTLES_MESSAGE });
        }

        const courier = await findCourierOrFail(courierId, "orders");
        const stockInc = {
            ...incFor("full", giveFull, -1),
            ...incFor("empty", receiveEmpty, 1),
            dispensedBottlesKol: pairTotal(giveFull),
        };
        const updated = await updateAquaMarketStock(
            stockFilter(aquaMarket._id, "full", giveFull),
            stockInc,
            "Недостаточно полных бутылей на складе",
        );

        if (courier) {
            const courierUpdate = { $inc: { capacity12: giveFull.b12, capacity19: giveFull.b19 } };
            if (pairTotal(giveFull) > 0) {
                // Выданные полные — в FIFO-очередь курьера, чтобы при доставке засчитать их этому аквамаркету как «реализованные»
                courierUpdate.$push = {
                    bottleQueue: { aquaMarketId: aquaMarket._id, franchiseeId: aquaMarket.franchisee, b12: giveFull.b12, b19: giveFull.b19 },
                };
            }
            await applyAquaMarketStopRemoval(courier.orders, aquaMarket._id, courierUpdate);
            await updateCourierOrRevert(courierId, courierUpdate, aquaMarket._id, stockInc);
        }

        await recordAquaMarketHistory({
            aquaMarket: aquaMarket._id,
            actionType: "giving",
            bottles: giveFull,
            emptyBottles: receiveEmpty,
            courierAggregator: courierId,
        });

        return res.json({ success: true, userData: updated });
    } catch (error) {
        return sendAppError(res, error, "releaseBottles");
    }
};

// ─── AquaMarket — Accept (Приемка) ───────────────────────────────────────────

export const acceptBottles = async (req, res) => {
    try {
        const aquaMarket = await verifyAquaMarketToken(req);
        const courierId = parseOptionalCourierId(req.body?.courierId);
        const receiveFull = parseBottlePair(req.body?.receiveFull, "Полные");
        const receiveEmpty = parseBottlePair(req.body?.receiveEmpty, "Пустые");
        if (pairTotal(receiveFull) + pairTotal(receiveEmpty) === 0) {
            return res.status(400).json({ success: false, message: NO_BOTTLES_MESSAGE });
        }

        const courier = await findCourierOrFail(courierId, "orders bottleQueue");
        const stockInc = { ...incFor("full", receiveFull, 1), ...incFor("empty", receiveEmpty, 1) };
        const updated = await updateAquaMarketStock({ _id: aquaMarket._id }, stockInc, "Аквамаркет не найден");

        if (courier) {
            const courierUpdate = {
                $inc: {
                    capacity12: -receiveFull.b12,
                    capacity19: -receiveFull.b19,
                    emptyBottles12: -receiveEmpty.b12,
                    emptyBottles19: -receiveEmpty.b19,
                },
            };
            if (pairTotal(receiveFull) > 0) {
                // Полные, возвращённые тому же аквамаркету, не реализованы — убираем их из FIFO-очереди курьера
                const refund = refundBottleQueueForMarket(courier.bottleQueue || [], aquaMarket._id, receiveFull.b12, receiveFull.b19);
                courierUpdate.$set = { bottleQueue: refund.newQueue };
            }
            await applyAquaMarketStopRemoval(courier.orders, aquaMarket._id, courierUpdate);
            await updateCourierOrRevert(courierId, courierUpdate, aquaMarket._id, stockInc);
        }

        await recordAquaMarketHistory({
            aquaMarket: aquaMarket._id,
            actionType: "receiving",
            bottles: receiveFull,
            emptyBottles: receiveEmpty,
            courierAggregator: courierId,
        });

        return res.json({ success: true, userData: updated });
    } catch (error) {
        return sendAppError(res, error, "acceptBottles");
    }
};

// ─── AquaMarket — Самовывоз (Pickup) ─────────────────────────────────────────

export const createPickupQr = async (req, res) => {
    try {
        const aquaMarket = await verifyAquaMarketToken(req);
        const amount = parsePickupAmount(req.body?.amount);
        if (amount <= 0) {
            return res.status(400).json({ success: false, message: "Укажите сумму оплаты" });
        }

        const { status, data } = await apipayCreateQrInvoice({ amount });

        if (status < 200 || status >= 300) {
            return res.status(502).json({ success: false, message: data?.message || "Ошибка при создании QR-счёта" });
        }

        await ApiPayInvoice.create({
            apipayInvoiceId: data.id,
            aquaMarket: aquaMarket._id,
            amount: Number(data.amount ?? amount),
            status: data.status || "pending",
            kaspiInvoiceId: data.kaspi_invoice_id || null,
            qrImageUrl: data.qr_image_url || null,
            qrTokenUrl: data.qr_token_url || null,
            qrExpiresAt: data.qr_expires_at ? new Date(data.qr_expires_at) : null,
            isSandbox: !!data.is_sandbox,
            lastResponse: data,
        });

        return res.status(201).json({
            success: true,
            invoiceId: data.id,
            qrImageUrl: data.qr_image_url,
            amount: Number(data.amount ?? amount),
        });
    } catch (error) {
        return sendAppError(res, error, "createPickupQr");
    }
};

export const checkPickupQr = async (req, res) => {
    try {
        await verifyAquaMarketToken(req);
        const { invoiceId } = req.body;
        if (!invoiceId) return res.status(400).json({ success: false, message: "Укажите invoiceId" });

        const { status, data } = await apipayGetInvoice(invoiceId);
        if (status < 200 || status >= 300) {
            return res.status(502).json({ success: false, message: "Ошибка при проверке оплаты" });
        }

        const paid = data?.status === "paid" || data?.status === "completed";
        return res.json({ success: true, paid, status: data?.status });
    } catch (error) {
        return sendAppError(res, error, "checkPickupQr");
    }
};

/**
 * Kaspi: сумма берётся из нашего счёта (не из запроса), счёт должен принадлежать этому аквамаркету,
 * быть оплачен по данным ApiPay и использоваться один раз (pickupApplied).
 * Наличные: сумму вводит сотрудник — проверить её нечем, только формат.
 */
const claimPaidPickupInvoice = async (aquaMarketId, rawInvoiceId) => {
    const apipayInvoiceId = Number(rawInvoiceId);
    if (!Number.isInteger(apipayInvoiceId) || apipayInvoiceId <= 0) throw httpError(400, "Не указан счёт Kaspi");

    const invoice = await ApiPayInvoice.findOne({ apipayInvoiceId, aquaMarket: aquaMarketId }).lean();
    if (!invoice) throw httpError(404, "Счёт Kaspi не найден");
    if (invoice.pickupApplied) throw httpError(409, "Этот счёт уже использован");

    const { status, data } = await apipayGetInvoice(apipayInvoiceId);
    if (status < 200 || status >= 300) throw httpError(502, "Не удалось проверить оплату");
    if (!isInvoicePaid(data?.status)) throw httpError(400, "Оплата по Kaspi ещё не поступила");

    const claimed = await ApiPayInvoice.findOneAndUpdate(
        { _id: invoice._id, pickupApplied: { $ne: true } },
        { $set: { pickupApplied: true, status: data.status, paidAt: invoice.paidAt || new Date() } },
        { new: true },
    ).lean();
    if (!claimed) throw httpError(409, "Этот счёт уже использован");
    return claimed;
};

const releasePickupInvoice = (invoiceId) =>
    ApiPayInvoice.updateOne({ _id: invoiceId }, { $set: { pickupApplied: false } })
        .catch((error) => console.error(`[completePickup] НЕ удалось освободить счёт ${invoiceId}`, error));

export const completePickup = async (req, res) => {
    try {
        const aquaMarket = await verifyAquaMarketToken(req);
        const giveFull = parseBottlePair(req.body?.giveFull, "Полные");
        const receiveEmpty = parseBottlePair(req.body?.receiveEmpty, "Пустые");
        const paymentType = parsePaymentType(req.body?.paymentType);
        if (pairTotal(giveFull) + pairTotal(receiveEmpty) === 0) {
            return res.status(400).json({ success: false, message: NO_BOTTLES_MESSAGE });
        }

        const invoice = paymentType === "kaspi" ? await claimPaidPickupInvoice(aquaMarket._id, req.body?.invoiceId) : null;
        const amount = invoice ? invoice.amount : parsePickupAmount(req.body?.amount);

        const stockInc = {
            ...incFor("full", giveFull, -1),
            ...incFor("empty", receiveEmpty, 1),
            dispensedBottlesKol: pairTotal(giveFull),
        };
        let updated;
        try {
            updated = await updateAquaMarketStock(stockFilter(aquaMarket._id, "full", giveFull), stockInc, "Недостаточно полных бутылей на складе");
        } catch (error) {
            if (invoice) await releasePickupInvoice(invoice._id);
            throw error;
        }

        await recordAquaMarketHistory({
            aquaMarket: aquaMarket._id,
            actionType: "pickup",
            bottles: giveFull,
            emptyBottles: receiveEmpty,
            amount,
            paymentType,
        });

        return res.json({ success: true, userData: updated, amount });
    } catch (error) {
        return sendAppError(res, error, "completePickup");
    }
};

// ─── AquaMarket — Analytics ──────────────────────────────────────────────────

export const getAquaMarketAnalytics = async (req, res) => {
    try {
        const aquaMarket = await verifyAquaMarketToken(req);

        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);
        const endOfDay = new Date();
        endOfDay.setHours(23, 59, 59, 999);

        const todayHistory = await AquaMarketHistory.find({
            aquaMarket: aquaMarket._id,
            createdAt: { $gte: startOfDay, $lte: endOfDay },
        }).lean();

        const pickups = todayHistory.filter(h => h.actionType === "pickup");
        const todayEarnings = pickups.reduce((sum, h) => sum + (h.amount || 0), 0);
        const todayCash = pickups.filter(h => h.paymentType === "cash").reduce((sum, h) => sum + (h.amount || 0), 0);

        const givingToday = todayHistory.filter(h => h.actionType === "giving");
        const bottlesDispensedToday = givingToday.reduce((sum, h) => sum + (h.bottles?.b12 || 0) + (h.bottles?.b19 || 0), 0);

        return res.json({
            success: true,
            todayEarnings,
            todayCash,
            bottlesDispensedToday,
        });
    } catch (error) {
        return sendAppError(res, error, "getAquaMarketAnalytics");
    }
};

export const getAquaMarketBottleHistory = async (req, res) => {
    try {
        const aquaMarket = await verifyAquaMarketToken(req);
        const { from, to } = req.query;

        const query = { aquaMarket: aquaMarket._id, actionType: { $nin: ACCOUNTING_HISTORY_ACTIONS } };
        if (from || to) {
            query.createdAt = {};
            if (from) query.createdAt.$gte = new Date(from);
            if (to) {
                const toDate = new Date(to);
                toDate.setHours(23, 59, 59, 999);
                query.createdAt.$lte = toDate;
            }
        }

        const history = await AquaMarketHistory.find(query)
            .sort({ createdAt: -1 })
            .lean();

        const byDay = {};
        history.forEach(h => {
            const day = new Date(h.createdAt).toISOString().slice(0, 10);
            if (!byDay[day]) byDay[day] = 0;
            byDay[day] += (h.bottles?.b12 || 0) + (h.bottles?.b19 || 0);
        });

        const total = Object.values(byDay).reduce((s, v) => s + v, 0);
        const chartData = Object.entries(byDay).map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date));

        return res.json({ success: true, total, chartData, history });
    } catch (error) {
        return sendAppError(res, error, "getAquaMarketBottleHistory");
    }
};

// ─── Franchisee — Main Data ──────────────────────────────────────────────────

export const getFranchiseeMainData = async (req, res) => {
    try {
        const user = await verifyFranchiseeToken(req);

        const aquaMarkets = await AquaMarket.find({ franchisee: user._id }).select("-password").lean();

        const totals = aquaMarkets.reduce((acc, am) => ({
            fullB12: acc.fullB12 + (am.full?.b12 || 0),
            fullB19: acc.fullB19 + (am.full?.b19 || 0),
            emptyB12: acc.emptyB12 + (am.empty?.b12 || 0),
            emptyB19: acc.emptyB19 + (am.empty?.b19 || 0),
        }), { fullB12: 0, fullB19: 0, emptyB12: 0, emptyB19: 0 });

        const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
        const endOfDay = new Date(); endOfDay.setHours(23, 59, 59, 999);

        const todayHistory = await AquaMarketHistory.find({
            aquaMarket: { $in: aquaMarkets.map(am => am._id) },
            createdAt: { $gte: startOfDay, $lte: endOfDay },
        }).lean();

        const todayEarnings = todayHistory
            .filter(h => h.actionType === "pickup")
            .reduce((s, h) => s + (h.amount || 0), 0);

        const bottlesDispensedToday = todayHistory
            .filter(h => h.actionType === "giving" || h.actionType === "pickup")
            .reduce((s, h) => s + (h.bottles?.b12 || 0) + (h.bottles?.b19 || 0), 0);

        const realizedBottles = aquaMarkets.reduce((acc, am) => ({
            b12: acc.b12 + (am.realized?.b12 || 0),
            b19: acc.b19 + (am.realized?.b19 || 0),
        }), { b12: 0, b19: 0 });

        console.log(`[getFranchiseeMainData] franchisee=${user._id}: summed realized bottles across ${aquaMarkets.length} aquaMarket(s) [${aquaMarkets.map(am => `${am._id}: b12=${am.realized?.b12 || 0}/b19=${am.realized?.b19 || 0}`).join(', ')}] -> total b12=${realizedBottles.b12} b19=${realizedBottles.b19}`);

        return res.json({
            success: true,
            aquaMarkets,
            totals,
            todayEarnings,
            bottlesDispensedToday,
            realizedBottles,
            franchiseeBottles: {
                fullB12: user.fullBottles?.b12 || 0,
                fullB19: user.fullBottles?.b19 || 0,
                emptyB12: user.emptyBottles?.b12 || 0,
                emptyB19: user.emptyBottles?.b19 || 0,
            },
        });
    } catch (error) {
        return sendAppError(res, error, "getFranchiseeMainData");
    }
};

export const getFranchiseeAnalytics = async (req, res) => {
    try {
        const user = await verifyFranchiseeToken(req);
        const aquaMarkets = await AquaMarket.find({ franchisee: user._id }).select("_id").lean();
        const ids = aquaMarkets.map(am => am._id);

        const { from, to } = req.query;
        const query = { aquaMarket: { $in: ids }, actionType: { $nin: ACCOUNTING_HISTORY_ACTIONS } };
        if (from || to) {
            query.createdAt = {};
            if (from) query.createdAt.$gte = new Date(from);
            if (to) { const d = new Date(to); d.setHours(23,59,59,999); query.createdAt.$lte = d; }
        } else {
            const s = new Date(); s.setHours(0,0,0,0);
            const e = new Date(); e.setHours(23,59,59,999);
            query.createdAt = { $gte: s, $lte: e };
        }

        const history = await AquaMarketHistory.find(query).lean();

        const pickups = history.filter(h => h.actionType === "pickup");
        const todayEarnings = pickups.reduce((s, h) => s + (h.amount || 0), 0);
        const todayCash = pickups.filter(h => h.paymentType === "cash").reduce((s, h) => s + (h.amount || 0), 0);
        const bottlesDispensed = history
            .filter(h => h.actionType === "giving" || h.actionType === "pickup")
            .reduce((s, h) => s + (h.bottles?.b12 || 0) + (h.bottles?.b19 || 0), 0);

        const byDay = {};
        history.forEach(h => {
            const day = new Date(h.createdAt).toISOString().slice(0, 10);
            if (!byDay[day]) byDay[day] = 0;
            byDay[day] += (h.bottles?.b12 || 0) + (h.bottles?.b19 || 0);
        });
        const chartData = Object.entries(byDay).map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date));

        return res.json({ success: true, todayEarnings, todayCash, bottlesDispensed, chartData });
    } catch (error) {
        return sendAppError(res, error, "getFranchiseeAnalytics");
    }
};

// ─── Franchisee — AquaMarket Action ─────────────────────────────────────────

/** Списание со склада франчайзи → в аквамаркет; при сбое у аквамаркета склад франчайзи возвращается */
async function moveFromFranchisee(userId, aquaMarketId, ownedMarket, flow, bottles) {
    const userInc = incFor(flow.userField, bottles, -1);
    const user = await User.findOneAndUpdate(stockFilter(userId, flow.userField, bottles), { $inc: userInc }, { new: true }).select("-password");
    if (!user) throw httpError(400, flow.shortageMessage);
    try {
        const aquaMarket = await AquaMarket.findOneAndUpdate({ _id: aquaMarketId, ...ownedMarket }, { $inc: incFor(flow.marketField, bottles, 1) }, { new: true }).select("-password");
        if (!aquaMarket) throw httpError(404, "Аквамаркет не найден или не принадлежит вам");
        return { user, aquaMarket };
    } catch (error) {
        await User.updateOne({ _id: userId }, { $inc: negateInc(userInc) });
        throw error;
    }
}

/** Списание из аквамаркета → франчайзи; при сбое у франчайзи аквамаркет возвращается */
async function moveFromAquaMarket(userId, aquaMarketId, ownedMarket, flow, bottles) {
    const marketInc = incFor(flow.marketField, bottles, -1);
    const aquaMarket = await updateAquaMarketStock(stockFilter(aquaMarketId, flow.marketField, bottles, ownedMarket), marketInc, flow.shortageMessage);
    try {
        const user = await User.findOneAndUpdate({ _id: userId }, { $inc: incFor(flow.userField, bottles, 1) }, { new: true }).select("-password");
        return { user, aquaMarket };
    } catch (error) {
        await revertAquaMarketStock(aquaMarketId, marketInc);
        throw error;
    }
}

/**
 * «Забрать»: полные и пустые списываются из аквамаркета одним атомарным запросом (всё или ничего),
 * затем добавляются франчайзи; при сбое у франчайзи аквамаркет возвращается.
 */
async function takeFromAquaMarket(userId, aquaMarketId, ownedMarket, take) {
    const marketInc = { ...incFor("full", take.full, -1), ...incFor("empty", take.empty, -1) };
    const aquaMarket = await AquaMarket.findOneAndUpdate(takeStockFilter(aquaMarketId, take, ownedMarket), { $inc: marketInc }, { new: true }).select("-password");
    if (!aquaMarket) {
        const current = await AquaMarket.findById(aquaMarketId).select("full empty").lean();
        throw httpError(400, describeTakeShortage(current, take));
    }
    try {
        const userInc = { ...incFor("fullBottles", take.full, 1), ...incFor("emptyBottles", take.empty, 1) };
        const user = await User.findOneAndUpdate({ _id: userId }, { $inc: userInc }, { new: true }).select("-password");
        return { user, aquaMarket };
    } catch (error) {
        await revertAquaMarketStock(aquaMarketId, marketInc);
        throw error;
    }
}

const TAKE_ACTION = "take";

/** Выполняет действие и возвращает записи для истории аквамаркета */
async function runFranchiseeAction(userId, aquaMarketId, ownedMarket, body) {
    if (body.actionType === TAKE_ACTION) {
        const take = parseTakeBottles(body);
        const result = await takeFromAquaMarket(userId, aquaMarketId, ownedMarket, take);
        const history = [["franchiseeFullPickup", take.full], ["franchiseeEmptyPickup", take.empty]]
            .filter(([, bottles]) => pairTotal(bottles) > 0)
            .map(([actionType, bottles]) => ({ actionType, bottles }));
        return { ...result, history };
    }
    const flow = franchiseeActionFlow(body.actionType);
    const bottles = parseBottlePair(body.bottles, "Бутыли");
    if (pairTotal(bottles) === 0) throw httpError(400, NO_BOTTLES_MESSAGE);
    const move = flow.source === "user" ? moveFromFranchisee : moveFromAquaMarket;
    const result = await move(userId, aquaMarketId, ownedMarket, flow, bottles);
    return { ...result, history: [{ actionType: flow.historyAction, bottles }] };
}

/**
 * fill — пополнить аквамаркет полными ({bottles});
 * take — забрать полные и пустые разом ({full, empty});
 * takeEmpty — забрать пустые ({bottles}), оставлен для старых сборок приложения.
 */
export const franchiseeAquaMarketAction = async (req, res) => {
    try {
        const user = await verifyFranchiseeToken(req);
        const body = req.body || {};
        if (typeof body.aquaMarketId !== "string" || !/^[a-f\d]{24}$/i.test(body.aquaMarketId)) {
            return res.status(400).json({ success: false, message: "Неверный аквамаркет" });
        }
        const ownedMarket = { franchisee: user._id };
        if (!(await AquaMarket.exists({ _id: body.aquaMarketId, ...ownedMarket }))) {
            return res.status(404).json({ success: false, message: "Аквамаркет не найден или не принадлежит вам" });
        }

        const { user: updatedUser, aquaMarket, history } = await runFranchiseeAction(user._id, body.aquaMarketId, ownedMarket, body);
        for (const entry of history) {
            await recordAquaMarketHistory({ aquaMarket: body.aquaMarketId, franchisee: user._id, ...entry });
        }

        return res.json({ success: true, userData: updatedUser, aquaMarket });
    } catch (error) {
        return sendAppError(res, error, "franchiseeAquaMarketAction");
    }
};

// ─── Franchisee — AquaMarket History ─────────────────────────────────────────

/** Отчёт по бутылям за период для самого франчайзи (тот же, что в CRM, но только его строка) */
export const getFranchiseeBottleReportMobile = async (req, res) => {
    try {
        const user = await verifyFranchiseeToken(req);
        const range = parseReportRange(req.query.from, req.query.to);
        const report = await loadBottleReport({ range, franchiseeId: user._id });
        return res.json({ success: true, report: report.franchisees[0] ?? null });
    } catch (error) {
        return sendAppError(res, error, "getFranchiseeBottleReportMobile");
    }
};

export const getFranchiseeAquaMarketHistory = async (req, res) => {
    try {
        const user = await verifyFranchiseeToken(req);
        const { from, to } = req.query;

        const aquaMarkets = await AquaMarket.find({ franchisee: user._id }).select("_id").lean();
        const ids = aquaMarkets.map(am => am._id);

        const query = {
            aquaMarket: { $in: ids },
            actionType: { $in: ["franchiseeFill", "franchiseeEmptyPickup", "franchiseeFullPickup"] },
        };
        if (from || to) {
            query.createdAt = {};
            if (from) query.createdAt.$gte = new Date(from);
            if (to) { const d = new Date(to); d.setHours(23, 59, 59, 999); query.createdAt.$lte = d; }
        }

        const history = await AquaMarketHistory.find(query)
            .populate("aquaMarket", "address userName")
            .sort({ createdAt: -1 })
            .lean();

        return res.json({ success: true, history });
    } catch (error) {
        return sendAppError(res, error, "getFranchiseeAquaMarketHistory");
    }
};

// ─── AquaMarket — Toggle Online ──────────────────────────────────────────────

export const toggleAquaMarketOnline = async (req, res) => {
    try {
        const aquaMarket = await verifyAquaMarketToken(req);
        const updated = await AquaMarket.findByIdAndUpdate(
            aquaMarket._id,
            { $set: { onTheLine: !aquaMarket.onTheLine } },
            { new: true }
        ).select("-password");
        return res.json({ success: true, userData: updated });
    } catch (error) {
        return sendAppError(res, error, "toggleAquaMarketOnline");
    }
};
