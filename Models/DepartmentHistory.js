import mongoose from "mongoose";
import { OPERATION_VALUES } from "../utils/departmentBottles.js";

const bottleCounts = {
    b12kol: { type: Number, default: 0 },
    b19kol: { type: Number, default: 0 },
};

/** Операция с бутылями франчайзи: выдача, приём, брак (цех) или корректировка лимита (суперадмин). См. utils/departmentBottles.js */
const DepartmentHistorySchema = new mongoose.Schema(
    {
        // Сотрудник цеха; null — операцию провёл суперадмин (корректировка, брак из CRM)
        department: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Department",
            default: null,
        },
        // Суперадмин, проводивший операцию (для операций цеха — null)
        author: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        franchisee: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        operation: {
            type: String,
            enum: OPERATION_VALUES,
            required: true,
        },
        // Для корректировки — со знаком
        data: bottleCounts,
        // Выдача ушла за лимит «доступно к получению»
        overLimit: {
            type: Boolean,
            default: false,
        },
        // Лимит франчайзи сразу после операции (снимок, при удалении более ранних операций не пересчитывается)
        limitAfter: bottleCounts,
        comment: {
            type: String,
            default: "",
        },
    },
    {
        timestamps: true,
    }
);

// История и отчёты по франчайзи за период; общие отчёты по периоду и операции
DepartmentHistorySchema.index({ franchisee: 1, createdAt: -1 });
DepartmentHistorySchema.index({ createdAt: 1, operation: 1 });

export default mongoose.model("DepartmentHistory", DepartmentHistorySchema);
