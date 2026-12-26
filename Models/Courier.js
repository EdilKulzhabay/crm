import mongoose from "mongoose";
import { hideSecrets } from "../utils/hideSecrets.js";

const CourierSchema = new mongoose.Schema(
    {
        fullName: {
            type: String,
            required: true,
        },
        phone: {
            type: String,
            required: true,
        },
        mail: {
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
        completedOrders: {
            type: Number,
            default: 0,
        },
        franchisee: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
        },
        orders: [
            {
                order: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "Order"
                },
                orderStatus: {
                    type: String,
                    default: "inLine"
                }
            }
        ],
        wholeList: {
            type: Boolean,
            default: false
        },
        phoneVision: {
            type: Boolean,
            default: false
        }
    },
    {
        timestamps: true,
    }
);

CourierSchema.plugin(hideSecrets);

export default mongoose.model("Courier", CourierSchema);
