import { useCallback, useEffect, useRef, useState } from "react";
import api from "../../api";
import Container from "../../Components/Container";
import DataInput from "../../Components/DataInput";
import Div from "../../Components/Div";
import Li from "../../Components/Li";
import Li2 from "../../Components/Li2";
import MyButton from "../../Components/MyButton";
import MySnackBar from "../../Components/MySnackBar";
import useFetchUserData from "../../customHooks/useFetchUserData";

const TIME_ZONE = "Asia/Almaty";
/** Vodoley: пришло 100 заказов — запросить ещё раз через 10 секунд */
const MORE_PAGES_DELAY_MS = 10 * 1000;
const SOURCE_LABELS = { phone: "звонок", whatsapp: "WhatsApp", app: "приложение", site: "сайт", operator: "менеджер" };
const KIND_LABELS = { person: "физлицо", company: "организация" };
const MODE_LABELS = { test: "пробный (выдуманные заказы)", live: "настоящие заказы" };

const formatDateTime = (value) =>
    value ? new Date(value).toLocaleString("ru-RU", { timeZone: TIME_ZONE, dateStyle: "short", timeStyle: "short" }) : "—";
const formatDay = (day) => (day ? day.split("-").reverse().join(".") : "—");
const formatMoney = (value) => `${Number(value || 0).toLocaleString("ru-RU")} ₸`;

function addressDetails(address = {}) {
    return [
        address.complex && `ЖК/БЦ ${address.complex}`,
        address.entrance && `подъезд ${address.entrance}`,
        address.floor && `этаж ${address.floor}`,
        address.apartment && `кв./офис ${address.apartment}`,
        address.intercom && `домофон ${address.intercom}`,
        address.gateCode && `калитка/шлагбаум ${address.gateCode}`,
        address.needsPass && `нужен пропуск${address.passHours ? ` (${address.passHours})` : ""}`,
    ]
        .filter(Boolean)
        .join(", ");
}

function VodoleyOrderCard({ order }) {
    const { address = {}, client = {}, payment = {} } = order;
    const hasPoint = address.lat != null && address.lon != null;
    return (
        <div className="mb-4">
            <Li>
                <span className={order.test ? "text-red" : "text-green-400"}>
                    №{order.orderNo}
                    {order.test ? " — ПРОБНЫЙ, НЕ ВОЗИТЬ" : ""}
                </span>
                <span>
                    {order.statusName || order.status} · доставка {formatDay(order.deliveryDate)}
                    {order.window ? ` ${order.window.from}–${order.window.to}` : " (окно не задано)"}
                </span>
            </Li>
            <Li2>
                Клиент: {client.name || "—"} ({KIND_LABELS[client.kind] || client.kind || "—"}, {client.id || "без ID"}) · Телефон:{" "}
                {order.phone || "—"}
            </Li2>
            {order.recipient && (
                <Li2>
                    Получатель: {order.recipient.name || "—"} {order.recipient.phone}
                </Li2>
            )}
            <Li2>
                Адрес: {address.text || "—"}
                {hasPoint && (
                    <a
                        className="text-blue-400 hover:underline"
                        href={`https://2gis.kz/almaty/geo/${address.lon},${address.lat}`}
                        target="_blank"
                        rel="noreferrer"
                    >
                        [карта]
                    </a>
                )}
            </Li2>
            {addressDetails(address) && <Li2>{addressDetails(address)}</Li2>}
            {address.landmark && <Li2>Ориентир: {address.landmark}</Li2>}
            <Li2>
                Товары:{" "}
                {(order.items || []).map((item) => `${item.name} × ${item.qty} = ${formatMoney(item.sum)}`).join("; ") || "—"}
            </Li2>
            <Li2>
                Итого {formatMoney(order.total)} · Оплата: {payment.label || payment.method || "—"} · Взять деньгами:{" "}
                {formatMoney(payment.collectMoney)}
                {payment.collectCoupons ? ` · Талонами: ${payment.collectCoupons} бут.` : ""} · Забрать пустых: {order.empties ?? 0}
            </Li2>
            {order.comment && <Li2>Комментарий: {order.comment}</Li2>}
            <Li2>
                Источник: {SOURCE_LABELS[order.source] || order.source || "—"} · Оформлен {formatDateTime(order.vodoleyCreatedAt)} ·
                Получен/обновлён у нас {formatDateTime(order.updatedAt)}
            </Li2>
        </div>
    );
}

/** Суперадмин → «Заказы Vodoley»: кнопка получения заказов из выдачи Vodoley и их список */
export default function SuperAdminVodoleyOrders() {
    const userData = useFetchUserData();
    const [filters, setFilters] = useState({ deliveryDate: "", includeTest: true });
    const [page, setPage] = useState(1);
    const [result, setResult] = useState({ orders: [], total: 0, totalPages: 1, state: null });
    const [isLoading, setIsLoading] = useState(false);
    const [isSyncing, setIsSyncing] = useState(false);
    const [snack, setSnack] = useState({ open: false, text: "", status: "" });
    const moreTimer = useRef(null);

    const showSnack = (text, status = "success") => setSnack({ open: true, text, status });

    const load = useCallback(async (pageNumber = 1, nextFilters = filters) => {
        setIsLoading(true);
        try {
            const { data } = await api.post("/getVodoleyOrdersAdmin", { ...nextFilters, page: pageNumber });
            setResult({
                orders: Array.isArray(data.orders) ? data.orders : [],
                total: data.total || 0,
                totalPages: data.totalPages || 1,
                state: data.state || null,
            });
            setPage(pageNumber);
        } catch (error) {
            showSnack(error?.response?.data?.message || "Не удалось загрузить заказы", "error");
        } finally {
            setIsLoading(false);
        }
    }, [filters]);

    useEffect(() => {
        load(1);
        return () => clearTimeout(moreTimer.current);
        // Первая загрузка; дальше — по кнопкам
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const sync = async () => {
        if (isSyncing) return;
        clearTimeout(moreTimer.current);
        setIsSyncing(true);
        try {
            const { data } = await api.post("/syncVodoleyOrdersAdmin");
            const summary = `Получено заказов: ${data.received} (новых ${data.created}, обновлено ${data.updated})`;
            if (data.hasMore) {
                showSnack(`${summary}. Есть ещё — запросим через 10 секунд`);
                moreTimer.current = setTimeout(sync, MORE_PAGES_DELAY_MS);
            } else {
                showSnack(summary);
            }
        } catch (error) {
            showSnack(error?.response?.data?.message || "Не удалось получить заказы", "error");
        } finally {
            setIsSyncing(false);
            load(1);
        }
    };

    const deleteTestOrders = async () => {
        if (!window.confirm("Удалить все пробные заказы Vodoley?")) return;
        try {
            const { data } = await api.post("/deleteVodoleyTestOrdersAdmin");
            showSnack(`Удалено пробных заказов: ${data.deleted}`);
            load(1);
        } catch (error) {
            showSnack(error?.response?.data?.message || "Не удалось удалить", "error");
        }
    };

    const applyFilters = (patch) => {
        const next = { ...filters, ...patch };
        setFilters(next);
        load(1, next);
    };

    const { orders, total, totalPages, state } = result;

    return (
        <Container role={userData?.role}>
            <Div>Заказы Vodoley (Алматы)</Div>
            <Div />
            {state && !state.configured && <Li><span className="text-red">Не задан ключ Vodoley (VODOLEY_API_KEY в .env сервера)</span></Li>}
            <Li>Режим выдачи: {MODE_LABELS[state?.mode] || "ещё не получали"}</Li>
            <Li>Последнее получение: {formatDateTime(state?.lastSyncAt)} · номер выдачи (after): {state?.nextAfter ?? 0}</Li>
            {state?.lastError && <Li><span className="text-red">Последняя ошибка: {state.lastError}</span></Li>}
            <Li>
                <MyButton click={sync}>{isSyncing ? "Получаем…" : "Получить заказы"}</MyButton>
                <MyButton click={deleteTestOrders}>Удалить пробные заказы</MyButton>
            </Li>
            <Div />
            <Div>Фильтр:</Div>
            <Li>
                <div>День доставки:</div>
                <div className="text-red">
                    [<DataInput color="red" value={filters.deliveryDate} name="deliveryDate"
                        change={(e) => applyFilters({ deliveryDate: e.target.value })} />]
                </div>
                <MyButton click={() => applyFilters({ deliveryDate: "" })}>Все дни</MyButton>
                <MyButton click={() => applyFilters({ includeTest: !filters.includeTest })}>
                    {filters.includeTest ? "Скрыть пробные" : "Показать пробные"}
                </MyButton>
            </Li>
            <Div />
            <Li>Всего заказов: {total}</Li>
            {isLoading && <Li>Загрузка…</Li>}
            {!isLoading && orders.length === 0 && <Li>Заказов нет</Li>}
            {orders.map((order) => (
                <VodoleyOrderCard key={order.orderNo} order={order} />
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
