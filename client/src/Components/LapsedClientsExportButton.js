import { useState } from "react";
import * as XLSX from "xlsx";
import api from "../api";
import MyButton from "./MyButton";
import MySnackBar from "./MySnackBar";

const TIME_ZONE = "Asia/Almaty";
const todayAlmaty = () => new Date().toLocaleDateString("en-CA", { timeZone: TIME_ZONE });

/** "2026-12-01" → "01.12.2026" */
const formatDay = (day) => (day ? day.split("-").reverse().join(".") : "");

function downloadLapsedClientsExcel(clients) {
    const rows = clients.map((client) => ({
        userName: client.userName,
        fullName: client.fullName,
        Телефон: client.phone,
        "Период заказов, дней": client.intervalDays,
        "Последние заказы": (client.rhythmDays || []).map(formatDay).join(", "),
        "Дата последнего заказа": formatDay(client.lastOrderDay),
        "Дней без заказа": client.daysSinceLast,
    }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "Клиенты");
    XLSX.writeFile(workbook, `Клиенты, переставшие заказывать ${todayAlmaty()}.xlsx`);
}

/**
 * «Клиенты, переставшие заказывать воду»: с последнего заказа прошло больше обычного
 * интервала между заказами (по трём последним доставкам) и нет заказа в работе.
 */
export default function LapsedClientsExportButton() {
    const [isLoading, setIsLoading] = useState(false);
    const [snack, setSnack] = useState({ open: false, text: "", status: "" });

    const showError = (text) => setSnack({ open: true, text, status: "error" });

    const handleClick = async () => {
        if (isLoading) return;
        setIsLoading(true);
        try {
            const { data } = await api.get("/getLapsedClientsAdmin");
            const clients = Array.isArray(data?.clients) ? data.clients : [];
            if (clients.length === 0) {
                showError("Нет клиентов, переставших заказывать");
                return;
            }
            downloadLapsedClientsExcel(clients);
        } catch (error) {
            showError(error?.response?.data?.message || "Не удалось сформировать файл");
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <>
            <MyButton click={handleClick}>
                {isLoading ? "Формируем файл…" : "Клиенты, переставшие заказывать воду"}
            </MyButton>
            <MySnackBar
                open={snack.open}
                text={snack.text}
                status={snack.status}
                close={() => setSnack((prev) => ({ ...prev, open: false }))}
            />
        </>
    );
}
