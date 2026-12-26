import mongoose from "mongoose";
import { hideSecrets } from "../utils/hideSecrets.js";

const DepartmentSchema = new mongoose.Schema(
    {
        fullName: {
            type: String,
            required: true,
        },
        userName: {
            type: String,
            required: true,
        },
        password: {
            type: String,
            required: true,
        },
        status: {
            type: String,
            default: "active",
        },
        receiving: {
            type: Boolean,
        },
    },
    {
        timestamps: true,
    }
);

DepartmentSchema.plugin(hideSecrets);

export default mongoose.model("Department", DepartmentSchema);
