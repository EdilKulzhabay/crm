import { useCallback, useEffect, useState } from "react";
import api from "../api";
import Div from "./Div";
import Li from "./Li";
import Info from "./Info";
import MyButton from "./MyButton";
import LinkButton from "./LinkButton";

const PERIODS = [
    { days: 7, label: "7 дней" },
    { days: 30, label: "30 дней" },
];

const JSON_HEADERS = { headers: { "Content-Type": "application/json" } };

const toDay = (date) => {
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
};

/** Последние days дней, включая сегодня */
const periodFor = (days) => {
    const end = new Date();
    const start = new Date(end);
    start.setDate(end.getDate() - (days - 1));
    return { startDate: toDay(start), endDate: toDay(end) };
};

const formatDateTime = (value) => (value ? new Date(value).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" }) : "—");
const formatPair = (pair) => `${pair?.b12 ?? 0} / ${pair?.b19 ?? 0}`;

/** Главная суперадмина: заказы, где клиент вернул пустых меньше, чем получил полных; «Просмотрено» убирает из списка */
export default function EmptyShortfallOrders() {
    const [days, setDays] = useState(PERIODS[0].days);
    const [orders, setOrders] = useState([]);
    const [isTruncated, setIsTruncated] = useState(false);
    const [error, setError] = useState("");
    const [reviewingId, setReviewingId] = useState(null);

    const load = useCallback((periodDays) => {
        api.post("/getEmptyShortfallOrders", periodFor(periodDays), JSON_HEADERS).then(({ data }) => {
            if (!data.success) return;
            setOrders(data.orders);
            setIsTruncated(data.isTruncated);
            setError("");
        }).catch((e) => {
            setError(e.response?.data?.message || "Не удалось загрузить заказы");
        });
    }, []);

    useEffect(() => {
        load(days);
    }, [load, days]);

    const markReviewed = (orderId) => {
        if (reviewingId) return;
        setReviewingId(orderId);
        api.post("/markShortfallOrderReviewed", { orderId }, JSON_HEADERS).then(({ data }) => {
            if (data.success) setOrders((prev) => prev.filter((order) => order._id !== orderId));
        }).catch((e) => {
            setError(e.response?.data?.message || "Не удалось отметить заказ");
        }).finally(() => setReviewingId(null));
    };

    return (
        <>
            <Div />
            <Div>Пустых вернули меньше, чем полных (12,5 л / 18,9 л):</Div>
            <Li>
                <div className="flex items-center gap-x-2 flex-wrap">
                    {PERIODS.map((period) => (
                        <MyButton key={period.days} click={() => setDays(period.days)}>
                            <span className={days === period.days ? "text-green-400" : ""}>{period.label}</span>
                        </MyButton>
                    ))}
                </div>
            </Li>
            {error && <Li><span className="text-red">{error}</span></Li>}
            {!error && orders.length === 0 && <Li>Таких заказов нет</Li>}
            {orders.map((order) => (
                <Li key={order._id}>
                    <div className="flex items-center gap-x-2 flex-wrap">
                        <LinkButton href={`/orderPage/${order._id}`}>{formatDateTime(order.deliveredTime)}</LinkButton>
                        <div>
                            {order.client || "клиент"}, {order.address || "без адреса"}
                            {order.franchisee && `, франчайзи ${order.franchisee}`}
                            {order.courier && `, курьер ${order.courier}`}:
                            {" "}полных <Info>{formatPair(order.full)}</Info>, пустых <Info>{formatPair(order.empty)}</Info>,
                            {" "}не вернули <Info>{formatPair(order.missing)}</Info>
                        </div>
                        <MyButton click={() => markReviewed(order._id)}>Просмотрено</MyButton>
                    </div>
                </Li>
            ))}
            {isTruncated && <Li>Показаны последние {orders.length} заказов</Li>}
        </>
    );
}
