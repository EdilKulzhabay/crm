import Client from "../Models/Client.js";
import Notification from "../Models/Notification.js";
import Order from "../Models/Order.js";
import User from "../Models/User.js";
import ClientOperationLog from "../Models/ClientOperationLog.js";
import axios from "axios"
import bcrypt from "bcrypt";
import mongoose from "mongoose";
import {
    ClientPhonesError,
    findClientByAnyPhone,
    normalizeAdditionalPhones,
} from "../utils/clientPhones.js";
import { ClientAccessError, loadAccessibleClient } from "../utils/crmClientAccess.js";
import {
    CLIENT_SOURCE_FIELDS,
    ClientSourceError,
    clientSourceCondition,
    listClientSources,
} from "../utils/clientSource.js";
import { clientsCreatedAtRange } from "../utils/almatyDateRange.js";

/** Поля, изменение которых через CRM требует указания "кто" и "зачем" и пишется в журнал операций */
const MANUAL_LOGGED_FIELDS = ["balance", "paidBootlesFor12", "paidBootlesFor19"];

export const addClient = async (req, res) => {
    try {
        const {
            fullName,
            userName,
            phone,
            mail,
            addresses,
            price19,
            price12,
            franchisee,
            opForm,
            basis,
            contractNumber
        } = req.body;

        const normalizedBasis = basis === "договор" ? "договор" : "оферта";
        const trimmedContractNumber = typeof contractNumber === "string" ? contractNumber.trim() : "";
        if (normalizedBasis === "договор" && !trimmedContractNumber) {
            return res.status(400).json({
                success: false,
                message: "Укажите номер договора",
            });
        }

        const client = new Client({
            fullName,
            userName,
            phone,
            mail: mail?.toLowerCase(),
            addresses,
            price19,
            price12,
            franchisee,
            opForm,
            basis: normalizedBasis,
            contractNumber: normalizedBasis === "договор" ? trimmedContractNumber : "",
            verify: {status: "waitingVerification", message: ""}
        });

        await client.save();

        let orConditions = [];

        if (phone) {
            orConditions.push({ phone: phone, franchisee: { $ne: franchisee } });
        }

        if (addresses && addresses.length > 0) {
            addresses.forEach((address) => {
                orConditions.push({
                    addresses: {
                        $elemMatch: {
                            street: address.street,
                            link: address.link
                        },
                    },
                    franchisee: { $ne: franchisee },
                });
            });
        }

        let existingClients = null
        if (orConditions.length > 0) {
            existingClients = await Client.findOne({ $or: orConditions });
        }

        if (existingClients) {
            let matchedField = "";
            if (existingClients.phone === phone) matchedField += "phone ";
            if (
                existingClients.addresses &&
                addresses &&
                existingClients.addresses.some((addr) =>
                    addresses.some(
                        (newAddr) => addr.link === newAddr.link || addr.street === newAddr.street
                    )
                )
            ) {
                matchedField += "addresses ";
            }

            const notDoc = new Notification({
                first: existingClients.franchisee,
                second: franchisee,
                matchesType: "client",
                matchedField,
                firstObject: existingClients._id,
                secondObject: client._doc._id
            });

            await notDoc.save();

            const notification = {
                message: "Есть совпадение клиентов",
                first: existingClients.franchisee,
                second: franchisee
            };

            global.io.emit("clientMatch", notification);
        }

        res.json({
            success: true,
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

export const getClients = async (req, res) => {
    try {
        const id = req.userId;
        const { page, startDate, endDate, searchF, source } = req.body;
        const sourceCondition = clientSourceCondition(source);

        
        const limit = 5;
        const skip = (page - 1) * limit;

        const user = await User.findById(id);

        // Строим базовый фильтр
        const filter = {
            createdAt: clientsCreatedAtRange(startDate, endDate),
        };

        if (searchF && searchF.trim() !== "") {
            const franchisees = await User.find({
                $or: [
                    { fullName: { $regex: searchF, $options: "i" } },
                    { userName: { $regex: searchF, $options: "i" } }
                ]
            })
            if (franchisees.length > 0) {
                const franchiseeIds = franchisees.map((franchisee) => franchisee._id);
                filter.franchisee = { $in: franchiseeIds };
            }
        }

        // Добавляем фильтр по франчайзи для админа
        if (user.role === "admin") {
            filter.franchisee = id;
        }
        if (sourceCondition) filter.sourceCompany = sourceCondition;

        // Выполняем запрос с фильтрацией, сортировкой, пропуском и лимитом
        const clients = await Client.find(filter)
            .populate("franchisee")
            .sort({ createdAt: 1 })
            .skip(skip)
            .limit(limit);

        res.json({ clients });
    } catch (error) {
        if (error instanceof ClientSourceError) return res.status(400).json({ message: error.message });
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

export const getFreeInfo = async (req, res) => {
    try {
        const id = req.userId;

        const user = await User.findById(id);

        const filter = {};

        if (user.role === "admin") {
            filter.franchisee = id;
        }

        const activeTotal = await Client.countDocuments({
            ...filter,
            status: "active",
        });
        const inActiveTotal = await Client.countDocuments({
            ...filter,
            status: "inActive",
        });
        const total = activeTotal + inActiveTotal;

        res.json({
            activeTotal,
            inActiveTotal,
            total,
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

const escapeRegExp = (str) =>
    String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const searchClient = async (req, res) => {
    try {
        const id = req.userId;

        const user = await User.findById(id);

        const { search } = req.body;

        if (!search?.trim()) {
            return res.json([]);
        }

        const regex = new RegExp(escapeRegExp(search.trim()), "i");

        const filter = [
            { fullName: { $regex: regex } },
            { userName: { $regex: regex } },
            { phone: { $regex: regex } },
            { additionalPhones: { $regex: regex } },
            { mail: { $regex: regex } },
            { invoiceLegalData: { $regex: regex } },
            {
                addresses: {
                    $elemMatch: {
                        $or: [
                            { street: { $regex: regex } },
                            { house: { $regex: regex } },
                            { phone: { $regex: regex } },
                        ]
                    }
                }
            },
        ];

        const franch = {};

        if (user.role === "admin") {
            franch.franchisee = id;
        }

        let clients = await Client.find({
            ...franch,
            $or: filter,
        }).populate("franchisee");

        if (clients?.length === 0) {
            // Если поиск по общему фильтру не дал результатов, пробуем искать по номеру телефона "очищенному" от всех символов кроме цифр
            const numbersOnly = search?.replace(/\D/g, "");
            if (numbersOnly.length > 0) {
                // phoneRaw хранится у клиентов как только цифры или с +7 и т.п.
                clients = await Client.find({
                    ...franch,
                    $or: [
                        { phone: { $regex: numbersOnly } },
                        { additionalPhones: { $regex: numbersOnly } },
                    ],
                }).populate("franchisee");

                if (clients?.length > 0) {
                    return res.json(clients);
                }
            }
        }

        res.json(clients);
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

export const deleteClient = async (req, res) => {
    try {
        const { id } = req.body;

        const client = await Client.findById(id);

        client.status = "deleted"

        await client.save()
        res.json({
            success: true,
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

export const deleteClientAdmin = async (req, res) => {
    try {
        const { id } = req.body;

        const delRes = await Client.findByIdAndDelete(id)

        if (!delRes) {
            return res.json({
                message: "Не удалось удалить",
                success: false,
            });
        }

        res.json({
            success: true,
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

export const getClientDataForId = async (req, res) => {
    try {
        const { id } = req.body;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "Некорректный id клиента",
            });
        }

        const client = await Client.findById(id).populate("franchisee", "fullName");

        if (!client) {
            return res.status(404).json({
                message: "Не удалось найти клиента",
            });
        }

        return res.json(client);
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

export const deleteClientAdress = async (req, res) => {
    try {
        const { clientId, adressId } = req.body;

        const client = await Client.findById(clientId);

        if (!client) {
            return res.status(404).json({ message: "Проблема с сетью" });
        }

        client.addresses = client.addresses.filter(
            (address) => address._id.toString() !== adressId
        );
        await client.save();

        res.json({
            success: true,
            message: "Удаение адреса прошло успешно",
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

export const updateClientData = async (req, res) => {
    try {
        const { clientId, field, value, changedBy, reason, contractNumber } = req.body;

        // Находим текущего клиента
        const client = await Client.findById(clientId);
        if (!client) {
            return res
            .status(404)
            .json({ success: false, message: "Client not found" });
        }

        if (field === "invoiceSequentialNumber") {
            return res.status(400).json({
                success: false,
                message:
                    "Порядковый номер счёта задаётся глобально: Суперадмин → «Номер следующего счёта».",
            });
        }

        if (field === "basis") {
            if (value !== "оферта" && value !== "договор") {
                return res.status(400).json({
                    success: false,
                    message: "Основание может быть только «оферта» или «договор»",
                });
            }
            const trimmedContractNumber = typeof contractNumber === "string" ? contractNumber.trim() : "";
            if (value === "договор" && !trimmedContractNumber) {
                return res.status(400).json({
                    success: false,
                    message: "Укажите номер договора",
                });
            }
            client.contractNumber = value === "договор" ? trimmedContractNumber : "";
        }

        if (CLIENT_SOURCE_FIELDS.includes(field)) {
            return res.status(400).json({
                success: false,
                message: "Источник клиента задаётся при загрузке базы компании и вручную не меняется",
            });
        }

        if (field === "bin" && value && !/^\d{12}$/.test(String(value))) {
            return res.status(400).json({ success: false, message: "БИН/ИИН — 12 цифр без пробелов" });
        }

        if (field === "phone" && value) {
            // Номер входа должен однозначно указывать на один аккаунт (основные и дополнительные номера)
            const owner = await findClientByAnyPhone(Client, value, { excludeClientId: client._id });
            if (owner) {
                return res.status(409).json({
                    success: false,
                    message: "Этот номер уже привязан к другому клиенту",
                });
            }
        }

        const trimmedChangedBy = typeof changedBy === "string" ? changedBy.trim() : "";
        const trimmedReason = typeof reason === "string" ? reason.trim() : "";
        if (MANUAL_LOGGED_FIELDS.includes(field) && (!trimmedChangedBy || !trimmedReason)) {
            return res.status(400).json({
                success: false,
                message: "Укажите, кто вносит изменение и по какой причине.",
            });
        }
        const oldValue = client[field];

        // Обновляем поле клиента
        // Служебные флаги (АВР, только онлайн-оплата) не должны сбрасывать верификацию клиента
        if (field !== "status" && field !== "avrBlocked" && field !== "onlinePaymentOnly") {
            client.verify.status = "waitingVerification"
            client.verify.message = ""
        }
        if (field === "mail") {
            client[field] = value?.toLowerCase()
        } else if (field === "avrBlocked" || field === "onlinePaymentOnly") {
            client[field] = value === true
        } else {
            client[field] = value;
        }

        if (field === "showRepairMasterInApp") {
            client.showRepairMasterInApp = value
        }

        if (field === "verify" && value.status === "verified") {
            const clientAddresses = client.addresses;

            // Сохраняем обновленный документ клиента
            client.addresses = clientAddresses; // Перезаписываем массив addresses
            await client.save();

            // Проверяем совпадения с другими клиентами
            let orConditions = [];
            if (client.phone !== "") {
                orConditions.push({ phone: client.phone, franchisee: { $ne: client.franchisee } });
            }
            if (client.mail !== "") {
                orConditions.push({ mail: client.mail, franchisee: { $ne: client.franchisee } });
            }
            client.addresses.forEach((address) => {
                orConditions.push({
                    addresses: {
                    $elemMatch: {
                        id2Gis: address.id2Gis,
                    },
                    },
                    franchisee: { $ne: client.franchisee },
                });
            });

            let existingClients = null;
            existingClients = await Client.findOne({
                $or: orConditions,
                "verify.status": "verified",
                status: "active",
                _id: { $ne: clientId }, // исключаем текущего клиента из поиска
            });

            // Если найдены совпадения, создаем уведомление
            if (existingClients) {
                let matchedField = "";
                if (existingClients.phone === client.phone && client.phone !== "") {
                    matchedField += "phone ";
                }
                if (existingClients.mail === client.mail && client.mail !== "") {
                    matchedField += "mail ";
                }
                if (existingClients.addresses.some((addr) => addr.id2Gis && client.addresses.some((newAddr) => addr.id2Gis === newAddr.id2Gis))) {
                    matchedField += "addresses ";
                }
        
                const notDoc = new Notification({
                    first: existingClients.franchisee,
                    second: client.franchisee,
                    matchesType: "client",
                    matchedField,
                    firstObject: existingClients._id,
                    secondObject: client._id
                });
        
                await notDoc.save();
        
                const notification = {
                    message: "Есть совпадение клиентов",
                    first: existingClients.franchisee,
                    second: client.franchisee
                };
        
                global.io.emit("clientMatch", notification);
            }
        } else {
            await client.save();
            if (MANUAL_LOGGED_FIELDS.includes(field)) {
                await ClientOperationLog.create({
                    client: client._id,
                    field,
                    oldValue,
                    newValue: client[field],
                    changedBy: trimmedChangedBy,
                    reason: trimmedReason,
                });
            }
        }

        res.json({ success: true, message: "Данные успешно изменены" });
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

export const getClientOperationLog = async (req, res) => {
    try {
        const { clientId } = req.body;

        const logs = await ClientOperationLog.find({ client: clientId }).sort({ createdAt: -1 });

        res.json({ success: true, logs });
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

export const updateClientOperationLog = async (req, res) => {
    try {
        const { logId, changedBy, reason } = req.body;

        const trimmedChangedBy = typeof changedBy === "string" ? changedBy.trim() : "";
        const trimmedReason = typeof reason === "string" ? reason.trim() : "";
        if (!trimmedChangedBy || !trimmedReason) {
            return res.status(400).json({
                success: false,
                message: "Укажите, кто вносит изменение и по какой причине.",
            });
        }

        const log = await ClientOperationLog.findByIdAndUpdate(
            logId,
            { changedBy: trimmedChangedBy, reason: trimmedReason },
            { new: true }
        );

        if (!log) {
            return res.status(404).json({ success: false, message: "Запись журнала не найдена" });
        }

        res.json({ success: true, message: "Запись журнала обновлена", log });
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

export const updateClientFranchisee = async (req, res) => {
    try {
        const { clientId, franchiseeId } = req.body;

        const client = await Client.findById(clientId);

        if (!client) {
            res.json({
                success: false,
                message: "Не удалось найти клиента",
            });
        }

        client.franchisee = franchiseeId;

        await client.save();

        res.json({
            success: true,
            message: "Клиент успешно перенесен",
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

export const getClientsForExcel = async (req, res) => {
    try {
        const id = req.userId;
        const { startDate, endDate, status, searchF, source } = req.body;
        const sourceCondition = clientSourceCondition(source);


        const user = await User.findById(id);

        // Строим базовый фильтр
        const filter = {
            createdAt: clientsCreatedAtRange(startDate, endDate),
        };

        if (searchF && searchF.trim() !== "") {
            const franchisees = await User.find({
                $or: [
                    { fullName: { $regex: searchF, $options: "i" } },
                    { userName: { $regex: searchF, $options: "i" } }
                ]
            })
            if (franchisees.length > 0) {
                const franchiseeIds = franchisees.map((franchisee) => franchisee._id);
                filter.franchisee = { $in: franchiseeIds };
            }
        }

        // Добавляем фильтр по статусу, если он не "all"
        if (status !== "all") {
            filter.status = status;
        }

        // Добавляем фильтр по франчайзи для админа
        if (user.role === "admin") {
            filter.franchisee = id;
        }
        if (sourceCondition) filter.sourceCompany = sourceCondition;

        // Выполняем запрос с фильтрацией, сортировкой, пропуском и лимитом
        const clients = await Client.find(filter)
            .populate("franchisee", "fullName")
            .sort({ createdAt: 1 });

        res.json({ clients });
    } catch (error) {
        if (error instanceof ClientSourceError) return res.status(400).json({ message: error.message });
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

/** Компании-источники клиентов для фильтра списка (франчайзи — только по своим клиентам) */
export const getClientSources = async (req, res) => {
    try {
        const user = await User.findById(req.userId).select("role").lean();
        const filter = user?.role === "admin" ? { franchisee: req.userId } : {};
        const codes = await Client.distinct("sourceCompany", filter);
        res.json({ sources: listClientSources(codes) });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: "Не удалось получить список источников" });
    }
};

/** Выгрузка клиентов франчайзи, у которых был хотя бы один заказ за последние N месяцев (по умолчанию 6) */
export const getFranchiseeClientsWithRecentOrders = async (req, res) => {
    try {
        const { franchiseeId, monthsBack = 6 } = req.body;

        if (!franchiseeId) {
            return res.status(400).json({
                message: "Не передан franchiseeId",
            });
        }

        const franchisee = await User.findById(franchiseeId);
        if (!franchisee) {
            return res.status(404).json({
                message: "Франчайзи не найден",
            });
        }

        const sinceDate = new Date();
        sinceDate.setMonth(sinceDate.getMonth() - monthsBack);

        const clientIds = await Order.distinct("client", {
            franchisee: franchiseeId,
            createdAt: { $gte: sinceDate },
            client: { $ne: null },
        });

        const clients = await Client.find({ _id: { $in: clientIds } })
            .populate("franchisee", "fullName userName")
            .sort({ createdAt: -1 });

        res.json({ clients, total: clients.length });
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

export const getNotVerifyClients = async (req, res) => {
    try {
        const {page, searchF, sa} = req.body

        const limit = 20;
        const skip = (page - 1) * limit;
        const filter = {}

        if (searchF !== "") {
            const franchisees = await User.find({
                $or: [
                    { fullName: { $regex: searchF, $options: "i" } },
                    { userName: { $regex: searchF, $options: "i" } }
                ]
            }).select('_id');
    
            const franchiseeIds = franchisees.map(franchisee => franchisee._id);
            filter.$or = [
                { franchisee: { $in: franchiseeIds } }, // Применяем $in к полю franchisee
                { transferredFranchise: { $regex: searchF, $options: "i" } } // Фильтр по transferredFranchise
            ];
        } else if (sa) {
            const franchisees = await User.find({
                $or: [
                    { fullName: { $regex: "admin", $options: "i" } },
                    { userName: { $regex: "admin", $options: "i" } }
                ]
            }).select('_id');
    
            const franchiseeIds = franchisees.map(franchisee => franchisee._id);
            filter.$or = [
                { franchisee: { $in: franchiseeIds } }, // Применяем $in к полю franchisee
                { transferredFranchise: { $regex: "admin", $options: "i" } } // Фильтр по transferredFranchise
            ];
        }

        const totalClients = await Client.countDocuments({...filter, "verify.status": "waitingVerification"})

        const clients = await Client.find({...filter, "verify.status": "waitingVerification"})
            .populate("franchisee", "fullName")
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit);

        res.json({ clients, totalClients })
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
}

export const getDenyVerfifcation = async (req, res) => {
    try {
        const id = req.userId;
        const {searchF} = req.body

        const franchisee = await User.findById(id)
        const filter = {"verify.status": "denyVerification"}

        if (searchF !== "") {
            const regex = new RegExp(searchF, "i"); 
            const filterF = {
                $or: [
                  { fullName: { $regex: regex } },
                  { userName: { $regex: regex } },
                ]
              };
            const searchFranchisee = await User.findOne(filterF)
            filter.franchisee = searchFranchisee._id
        }
        
        if (franchisee.role === "admin") {
            filter.franchisee = id
        }
        
        const clients = await Client.find(filter).populate("franchisee", "fullName")

        res.json({ clients })
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
}

export const checkClientsCoincidences = async (req, res) => {
    try {
        const clients = await Client.find({ "verify.status": "verified" }).sort({ createdAt: 1 });

        for (let i = 0; i < clients.length - 1; i++) {
            const client1 = clients[i];

            for (let j = i + 1; j < clients.length; j++) {
                const client2 = clients[j];

                // Проверяем, что franchisee разные
                if (client1.franchisee.toString() === client2.franchisee.toString()) {
                    continue; // Пропускаем эту пару клиентов
                }

                // Условия совпадения
                let matchedField = "";

                // Сравнение телефона
                if (client1.phone && client1.phone === client2.phone) {
                    matchedField += "phone ";
                }

                // Сравнение почты
                if (client1.mail && client1.mail === client2.mail) {
                    matchedField += "mail ";
                }

                // Сравнение адресов
                if (
                    client1.addresses.some((addr1) =>
                        client2.addresses.some((addr2) => addr1.id2Gis && addr1.id2Gis === addr2.id2Gis)
                    )
                ) {
                    matchedField += "addresses ";
                }

                // Если есть совпадения
                if (matchedField) {
                    const existingNotification = await Notification.findOne({
                        first: client1.franchisee,
                        second: client2.franchisee,
                        matchesType: "client",
                        firstObject: client1._id,
                        secondObject: client2._id,
                    });

                    if (!existingNotification) {
                        const notDoc = new Notification({
                            first: client1.franchisee,
                            second: client2.franchisee,
                            matchesType: "client",
                            matchedField,
                            firstObject: client1._id,
                            secondObject: client2._id,
                        });

                        await notDoc.save();
                        global.io.emit("clientMatch", { message: "Есть совпадение клиентов" });
                    }
                }
            }
        }

        res.status(200).json({ message: "Проверка клиентов завершена успешно." });
    } catch (error) {
        console.error("Ошибка при проверке совпадений клиентов:", error.message);
        res.status(500).json({ message: "Что-то пошло не так" });
    }
};

export const clientAddPassword = async (req, res) => {
    try {
        const { clientId } = req.body;
    
        // Находим текущего клиента
        const client = await Client.findById(clientId);
        if (!client) {
            return res
            .status(404)
            .json({ success: false, message: "Client not found" });
        }
        const salt = await bcrypt.genSalt(10);
        const hash = await bcrypt.hash(req.body.password, salt);

        client.bonus = 0
        client.haveCompletedOrder = false
        client.password = hash
        await client.save()

        const clientIdOrder = client?._id

        await Order.updateMany(
            { client: clientIdOrder }, // Условие поиска
            {
                $set: { clientReview: 5, clientNotes: ["Быстрая доставка"] } // Обновление полей
            }
        );

        res.json({ success: true, message: "Данные успешно изменены" });
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
};

export const addPhoneForAddress = async (req, res) => {
    try {
        const clients = await Client.find()

        await Promise.all(clients.map(async (client) => {
            const phone = client.phone;
            const point = {lat: null, lon: null}
            client.addresses = client.addresses
                ? client.addresses.map((item) => ({...item, phone, point}))
                : [];
            await client.save();
        }));

        res.json({
            success: true
        })
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
        });
    }
}

export const transferOrders = async (req, res) => {
    try {
        const {firstClientId, secondClientId} = req.body

        const firstClient = await Client.findById(firstClientId)

        const secondClient = await Client.findById(secondClientId)

        if (!firstClient || !secondClient) {
            return res.status(500).json({
                message: "Не смогли найти клиента",
                success: false
            });
        }

        const result = await Order.updateMany(
            {client: secondClient?._id}, 
            { 
                $set : {client: firstClient?._id}
            }
        )

        if (result.modifiedCount === 0) {
            return res.status(400).json({
                success: false,
                message: "Нет заказов для переноса"
            });
        }

        secondClient.status = "inActive"
        await secondClient.save()

        res.json({
            success: true,
            message: "Все заказы были перенесены"
        })
    } catch (error) {
        console.log(error);
        res.status(500).json({
            message: "Что-то пошло не так",
            success: false
        });
    }
}

/**
 * POST /updateClientAdditionalPhones { clientId, phones: string[] }
 * Заменяет список дополнительных номеров клиента. Номер не может принадлежать другому клиенту,
 * иначе вход по коду не сможет однозначно определить аккаунт.
 */
export const updateClientAdditionalPhones = async (req, res) => {
    try {
        const { clientId, phones } = req.body || {};
        const client = await loadAccessibleClient(req, clientId, "phone additionalPhones");
        const additionalPhones = normalizeAdditionalPhones(phones, client.phone);

        for (const phone of additionalPhones) {
            const owner = await findClientByAnyPhone(Client, phone, { excludeClientId: client._id });
            if (owner) {
                return res.status(409).json({
                    success: false,
                    message: `Номер ${phone} уже привязан к другому клиенту`,
                });
            }
        }

        client.additionalPhones = additionalPhones;
        await client.save();

        return res.json({ success: true, additionalPhones, message: "Номера сохранены" });
    } catch (error) {
        if (error instanceof ClientAccessError) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        if (error instanceof ClientPhonesError) {
            return res.status(400).json({ success: false, message: error.message });
        }
        console.error("[updateClientAdditionalPhones]", error?.message || error);
        return res.status(500).json({ success: false, message: "Что-то пошло не так" });
    }
};
