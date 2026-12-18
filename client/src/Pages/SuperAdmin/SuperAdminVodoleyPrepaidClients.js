import { useCallback, useEffect, useState } from "react";
import * as XLSX from "xlsx";
import api from "../../api";
import Container from "../../Components/Container";
import Div from "../../Components/Div";
import Li from "../../Components/Li";
import Li2 from "../../Components/Li2";
import LinkButton from "../../Components/LinkButton";
import MyButton from "../../Components/MyButton";
import MySnackBar from "../../Components/MySnackBar";
import useFetchUserData from "../../customHooks/useFetchUserData";

const TIME_ZONE = "Asia/Almaty";
const OP_FORM_LABELS = { coupon: "Талоны", postpay: "Постоплата", fakt: "Наличные", credit: "Баланс", mixed: "Смешанная" };
const EMPTY_SUMMARY = { clients: 0, bottles19: 0, bottles12: 0 };

const todayAlmaty = () => new Date().toLocaleDateString("en-CA", { timeZone: TIME_ZONE });
const opFormLabel = (code) => OP_FORM_LABELS[code] || code || "";

/** Excel: строка на клиента + итоговая строка */
function downloadPrepaidExcel(rows, summary) {
    const sheetRows = rows.map((r) => ({
        "ID клиента Vodoley": r.vodoleyId,
        "Имя / наименование": r.fullName,
        "Контактное лицо": r.userName,
        Телефон: r.phone,
        "Тип клиента": r.isCompany ? "Юр. лицо" : "Физ. лицо",
        "Талоны 19 л, бут.": r.paidBootlesFor19,
        "Талоны 12,5 л, бут.": r.paidBootlesFor12,
        "Баланс, ₸": r.balance,
        "Цена 19 л, ₸": r.price19,
        "Цена 12,5 л, ₸": r.price12,
        "Форма оплаты": opFormLabel(r.opForm),
        Франчайзи: r.franchisee,
        Адрес: r.address,
        Адресов: r.addressesCount,
        Статус: r.status,
        "ID в CRM": r.id,
    }));
    sheetRows.push({
        "ID клиента Vodoley": "Итого",
        "Имя / наименование": `${summary.clients} клиентов`,
        "Талоны 19 л, бут.": summary.bottles19,
        "Талоны 12,5 л, бут.": summary.bottles12,
    });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sheetRows), "Талоны Vodoley");
    XLSX.writeFile(workbook, `Клиенты Vodoley с талонами ${todayAlmaty()}.xlsx`);
}

/** Суперадмин → «Vodoley: Талоны»: наши клиенты из Vodoley с оставшимися предоплаченными бутылями */
export default function SuperAdminVodoleyPrepaidClients() {
    const userData = useFetchUserData();
    const [rows, setRows] = useState([]);
    const [summary, setSummary] = useState(EMPTY_SUMMARY);
    const [isTruncated, setIsTruncated] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [snack, setSnack] = useState({ open: false, text: "", status: "" });

    const load = useCallback(async () => {
        setIsLoading(true);
        try {
            const { data } = await api.post("/getVodoleyPrepaidClientsAdmin");
            setRows(data.rows || []);
            setSummary(data.summary || EMPTY_SUMMARY);
            setIsTruncated(data.truncated === true);
        } catch (error) {
            setSnack({
                open: true,
                text: error?.response?.data?.message || "Не удалось загрузить клиентов",
                status: "error",
            });
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    const exportExcel = () => {
        if (!rows.length) {
            setSnack({ open: true, text: "Нет клиентов для выгрузки", status: "error" });
            return;
        }
        downloadPrepaidExcel(rows, summary);
    };

    return (
        <Container role={userData?.role}>
            <Div>Клиенты Vodoley с предоплаченными талонами</Div>
            <Div />
            <Li2>Наши клиенты, перенесённые из базы Vodoley, у которых остались оплаченные бутыли. Остаток текущий — с учётом уже доставленных заказов.</Li2>
            <Li>
                <MyButton click={load}>{isLoading ? "Загрузка…" : "Обновить"}</MyButton>
                <MyButton click={exportExcel}>Скачать Excel</MyButton>
            </Li>
            <Li>
                Клиентов: {summary.clients} · талонов 19 л: {summary.bottles19} бут. · 12,5 л: {summary.bottles12} бут.
            </Li>
            {isTruncated && (
                <Li2><span className="text-red">Показаны не все клиенты — список обрезан по лимиту выгрузки.</span></Li2>
            )}
            {!isLoading && rows.length === 0 && <Li>Клиентов с талонами нет</Li>}
            {rows.map((r) => (
                <div key={r.id} className="mb-3">
                    <Li>
                        <span className="text-green-400">{r.vodoleyId || "—"}</span>
                        <span>{r.fullName || r.userName || "Без имени"} · {r.phone || "нет телефона"}</span>
                        <LinkButton href={`/ClientPage/${r.id}`}>Перейти</LinkButton>
                    </Li>
                    <Li2>
                        Талоны: 19 л — {r.paidBootlesFor19} бут. · 12,5 л — {r.paidBootlesFor12} бут. · баланс {r.balance} ₸
                        {r.franchisee ? ` · франчайзи: ${r.franchisee}` : ""}
                    </Li2>
                    {r.address && <Li2>{r.address}</Li2>}
                </div>
            ))}
            <Div />
            <MySnackBar
                open={snack.open}
                text={snack.text}
                status={snack.status}
                close={() => setSnack((prev) => ({ ...prev, open: false }))}
            />
        </Container>
    );
}
