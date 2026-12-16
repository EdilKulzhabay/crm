import { useCallback, useEffect, useState } from "react";
import * as XLSX from "xlsx";
import api from "../../api";
import Container from "../../Components/Container";
import Div from "../../Components/Div";
import Li from "../../Components/Li";
import Li2 from "../../Components/Li2";
import MyButton from "../../Components/MyButton";
import MyInput from "../../Components/MyInput";
import MySnackBar from "../../Components/MySnackBar";
import useFetchUserData from "../../customHooks/useFetchUserData";
import VodoleyImportBinding from "../../Components/Vodoley/VodoleyImportBinding";

const TIME_ZONE = "Asia/Almaty";
const KIND_LABELS = { person: "Физ. лицо", company: "Юр. лицо" };
const CLARIFY_LABELS = { phone: "телефон", address: "адрес", bottles: "тару" };

const todayAlmaty = () => new Date().toLocaleDateString("en-CA", { timeZone: TIME_ZONE });
const formatDay = (day) => (day ? day.split("-").reverse().join(".") : "");
const coords = (a) => (a.lat != null && a.lon != null ? `${a.lat},${a.lon}` : "");
const recipientText = (a) => [a.recipientName, a.recipientPhone].filter(Boolean).join(" ");
/** Как при переносе в наших клиентов (utils/vodoleyClientsToCrm.js#planVodoleyPrepaid): остаток / цена 19 л */
const prepaidPlan = (client) => {
    const amount = Math.max(0, Math.round(Number(client.prepaidBalance) || 0));
    const price = Number(client.price19);
    if (!amount || !(price > 0)) return { bottles: 0, rest: amount };
    const bottles = Math.floor(amount / price);
    return { bottles, rest: amount - bottles * price };
};
const clarifyText = (client) => (client.toClarify || []).map((key) => CLARIFY_LABELS[key] || key).join(", ");

/** Excel: лист «Клиенты» (строка на клиента) и «Адреса» (строка на адрес с разобранными полями) */
function downloadClientsExcel(clients) {
    const clientRows = clients.map((c) => ({
        "ID клиента Vodoley": c.vodoleyId,
        "Контактное лицо": c.contactName,
        Наименование: c.name,
        "Тип клиента": KIND_LABELS[c.kind] || c.kind,
        Телефон: c.phone,
        "Доп. телефоны": (c.extraPhones || []).join("; "),
        Email: c.email,
        "Цена 19 л, ₸": c.price19,
        "Форма оплаты": c.paymentForm,
        "БИН/ИИН": c.bin,
        "Юр. наименование и реквизиты": c.legalDetails,
        "Остаток предоплаты, ₸": c.prepaidBalance,
        "Оплаченные бутыли 19 л": prepaidPlan(c).bottles,
        "Остаток на баланс, ₸": prepaidPlan(c).rest,
        "Оплачено талонами, бут.": c.couponBottlesPaid,
        "Тара у клиента 19 л, шт.": c.bottlesAtClient,
        "Дата последнего заказа": formatDay(c.lastOrderDate),
        "У Vodoley вода была бесплатной": c.freeWaterAtVodoley ? "да" : "",
        Уточнить: clarifyText(c),
        "Адресов": (c.addresses || []).length,
        "Прочие примечания": (c.otherNotes || []).join("; "),
        "Исходное примечание": c.rawNote,
    }));
    const addressRows = clients.flatMap((c) =>
        (c.addresses || []).map((a, i) => ({
            "ID клиента Vodoley": c.vodoleyId,
            Наименование: c.name,
            "№ адреса": i + 1,
            Адрес: a.text,
            Координаты: coords(a),
            Ориентир: a.landmark,
            Получатель: a.recipientName,
            "Телефон получателя": a.recipientPhone,
            Домофон: a.intercom,
            "Калитка/ворота": a.gateCode,
            "Нужен пропуск": a.needsPass ? "да" : "",
            "Часы пропуска": a.passHours,
        }))
    );
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(clientRows), "Клиенты");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(addressRows), "Адреса");
    XLSX.writeFile(workbook, `Клиенты Vodoley ${todayAlmaty()}.xlsx`);
}

function prepaidText(client) {
    const { bottles, rest } = prepaidPlan(client);
    return `предоплата: ${client.prepaidBalance} ₸ = ${bottles} бут. 19 л${rest ? ` + ${rest} ₸ на баланс` : ""}`;
}

function VodoleyClientCard({ client }) {
    const facts = [
        client.paymentForm && `оплата: ${client.paymentForm}`,
        client.price19 != null && `цена 19 л: ${client.price19} ₸`,
        client.bottlesAtClient != null && `тара у клиента: ${client.bottlesAtClient}`,
        client.couponBottlesPaid != null && `оплачено талонами: ${client.couponBottlesPaid} бут.`,
        client.prepaidBalance > 0 && prepaidText(client),
        client.lastOrderDate && `последний заказ: ${formatDay(client.lastOrderDate)}`,
        client.freeWaterAtVodoley && "у Vodoley вода была бесплатной",
    ].filter(Boolean);
    return (
        <div className="mb-4">
            <Li>
                <span className="text-green-400">{client.vodoleyId}</span>
                <span>
                    {client.name} · {KIND_LABELS[client.kind] || client.kind} · контакт: {client.contactName || "—"}
                </span>
            </Li>
            <Li2>
                Телефон: {client.phone || "—"}
                {client.extraPhones?.length ? ` · доп.: ${client.extraPhones.join(", ")}` : ""}
            </Li2>
            {client.bin && <Li2>БИН/ИИН: {client.bin} · {client.legalDetails}</Li2>}
            {facts.length > 0 && <Li2>{facts.join(" · ")}</Li2>}
            {client.toClarify?.length > 0 && (
                <Li2><span className="text-red">Уточнить: {clarifyText(client)}</span></Li2>
            )}
            {(client.addresses || []).map((a, i) => (
                <Li2 key={i}>
                    {i + 1}. {a.text}
                    {[
                        a.landmark && `ориентир: ${a.landmark}`,
                        recipientText(a) && `получатель: ${recipientText(a)}`,
                        a.intercom && `домофон: ${a.intercom}`,
                        a.gateCode && `калитка/ворота: ${a.gateCode}`,
                        a.needsPass && `нужен пропуск${a.passHours ? ` (${a.passHours})` : ""}`,
                    ]
                        .filter(Boolean)
                        .map((part) => ` · ${part}`)
                        .join("")}
                </Li2>
            ))}
            {client.otherNotes?.length > 0 && <Li2>Прочее: {client.otherNotes.join("; ")}</Li2>}
        </div>
    );
}

/** Суперадмин → «Клиенты Vodoley»: загрузка их базы (xlsx), просмотр и выгрузка в Excel */
export default function SuperAdminVodoleyClients() {
    const userData = useFetchUserData();
    const [file, setFile] = useState(null);
    const [importResult, setImportResult] = useState(null);
    const [search, setSearch] = useState("");
    const [page, setPage] = useState(1);
    const [result, setResult] = useState({ clients: [], total: 0, totalPages: 1 });
    const [busy, setBusy] = useState("");
    const [snack, setSnack] = useState({ open: false, text: "", status: "" });

    const [binding, setBinding] = useState({ franchiseeId: "", partner: null });

    const showSnack = (text, status = "success") => setSnack({ open: true, text, status });
    const showError = useCallback((text) => setSnack({ open: true, text, status: "error" }), []);
    const errorText = (error, fallback) => error?.response?.data?.message || fallback;

    const load = useCallback(async (pageNumber = 1, query = search) => {
        setBusy("list");
        try {
            const { data } = await api.post("/getVodoleyClientsAdmin", { search: query, page: pageNumber });
            setResult({ clients: data.clients || [], total: data.total || 0, totalPages: data.totalPages || 1 });
            setPage(pageNumber);
        } catch (error) {
            showSnack(errorText(error, "Не удалось загрузить клиентов"), "error");
        } finally {
            setBusy("");
        }
    }, [search]);

    useEffect(() => {
        load(1, "");
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const upload = async () => {
        if (!file) return showSnack("Выберите файл .xlsx", "error");
        if (!binding.franchiseeId) return showSnack("Выберите франчайзи", "error");
        if (busy) return;
        const partnerText = binding.partner ? ` и партнёру ${binding.partner.userName}` : " без партнёра";
        if (!window.confirm(`Создать наших клиентов из файла и привязать к выбранному франчайзи${partnerText}? Предоплата будет зачислена бутылями.`)) return;
        setBusy("import");
        try {
            const form = new FormData();
            form.append("file", file);
            form.append("franchiseeId", binding.franchiseeId);
            if (binding.partner) form.append("partnerId", binding.partner.id);
            const { data } = await api.post("/importVodoleyClientsAdmin", form);
            setImportResult(data);
            showSnack(`Создано наших клиентов: ${data.crm?.created ?? 0}, уже были: ${data.crm?.alreadyImported ?? 0}`);
            load(1, "");
        } catch (error) {
            showSnack(errorText(error, "Не удалось загрузить файл"), "error");
        } finally {
            setBusy("");
        }
    };

    const exportExcel = async () => {
        if (busy) return;
        setBusy("export");
        try {
            const { data } = await api.post("/getVodoleyClientsAdmin", { search, export: true });
            if (!data.clients?.length) return showSnack("Нет клиентов для выгрузки", "error");
            downloadClientsExcel(data.clients);
        } catch (error) {
            showSnack(errorText(error, "Не удалось сформировать файл"), "error");
        } finally {
            setBusy("");
        }
    };

    const { clients, total, totalPages } = result;

    return (
        <Container role={userData?.role}>
            <Div>Клиенты Vodoley (Алматы)</Div>
            <Div />
            <Div>Загрузка базы «формат Каната, с ID» (.xlsx):</Div>
            <VodoleyImportBinding
                franchiseeId={binding.franchiseeId}
                partner={binding.partner}
                onChange={(patch) => setBinding((prev) => ({ ...prev, ...patch }))}
                onError={showError}
            />
            <Li>
                <input
                    type="file"
                    accept=".xlsx"
                    className="text-sm"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                />
                <MyButton click={upload}>{busy === "import" ? "Загружаем…" : "Загрузить"}</MyButton>
            </Li>
            {importResult && (
                <>
                    <Li2>
                        Клиентов в файле: {importResult.total} · новых: {importResult.created} · обновлено: {importResult.updated} ·
                        пропущено строк: {importResult.skipped}
                    </Li2>
                    {importResult.crm && (
                        <Li2>
                            Наши клиенты: создано {importResult.crm.created} · уже были перенесены {importResult.crm.alreadyImported} ·
                            зачислено {importResult.crm.paidBottles} бут. 19 л и {importResult.crm.balance} ₸ на баланс
                        </Li2>
                    )}
                    {(importResult.crm?.errors || []).map((e) => (
                        <Li2 key={e.vodoleyId}><span className="text-red">{e.vodoleyId}: {e.message}</span></Li2>
                    ))}
                    {(importResult.errors || []).map((e) => (
                        <Li2 key={e.row}><span className="text-red">Строка {e.row}: {e.message}</span></Li2>
                    ))}
                </>
            )}
            <Div />
            <Li>
                <div>Поиск:</div>
                <MyInput color="white" value={search} change={(e) => setSearch(e.target.value)} />
                <MyButton click={() => load(1)}>Найти</MyButton>
                <MyButton click={exportExcel}>{busy === "export" ? "Формируем файл…" : "Выгрузить в Excel"}</MyButton>
            </Li>
            <Li>Всего клиентов: {total}</Li>
            {busy === "list" && <Li>Загрузка…</Li>}
            {busy !== "list" && clients.length === 0 && <Li>Клиентов нет — загрузите файл</Li>}
            {clients.map((client) => (
                <VodoleyClientCard key={client.vodoleyId} client={client} />
            ))}
            {totalPages > 1 && (
                <Li>
                    {page > 1 && <MyButton click={() => load(page - 1)}>Назад</MyButton>}
                    <span>Страница {page} из {totalPages}</span>
                    {page < totalPages && <MyButton click={() => load(page + 1)}>Вперёд</MyButton>}
                </Li>
            )}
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
