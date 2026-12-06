import { useCallback, useEffect, useState } from "react";
import api from "../api";
import Div from "./Div";
import Li from "./Li";
import Info from "./Info";
import MyButton from "./MyButton";

const PERIODS = [
    { days: 7, label: "7 дней" },
    { days: 30, label: "30 дней" },
];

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

/** Главная суперадмина: заказы, где клиент вернул пустых больше, чем получил полных */
export default function ExtraEmptiesOrders() {
    const [days, setDays] = useState(PERIODS[0].days);
    const [orders, setOrders] = useState([]);
    const [isTruncated, setIsTruncated] = useState(false);
    const [error, setError] = useState("");

    const load = useCallback((periodDays) => {
        api.post("/getExtraEmptiesOrders", periodFor(periodDays), {
            headers: { "Content-Type": "application/json" },
        }).then(({ data }) => {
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

    return (
        <>
            <Div />
            <Div>Пустых вернули больше, чем полных (12,5 л / 18,9 л):</Div>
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
                    {formatDateTime(order.deliveredTime)} — {order.client || "клиент"}, {order.address || "без адреса"}
                    {order.franchisee && `, франчайзи ${order.franchisee}`}
                    {order.courier && `, курьер ${order.courier}`}:
                    {" "}полных <Info>{formatPair(order.full)}</Info>, пустых <Info>{formatPair(order.empty)}</Info>,
                    {" "}лишних <Info>{formatPair(order.extra)}</Info>
                </Li>
            ))}
            {isTruncated && <Li>Показаны последние {orders.length} заказов</Li>}
        </>
    );
}
