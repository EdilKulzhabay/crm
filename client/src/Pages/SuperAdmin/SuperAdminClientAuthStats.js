import { useCallback, useEffect, useState } from "react";
import api from "../../api";
import Container from "../../Components/Container";
import DataInput from "../../Components/DataInput";
import Div from "../../Components/Div";
import Li from "../../Components/Li";
import Li2 from "../../Components/Li2";
import LinkButton from "../../Components/LinkButton";
import MyButton from "../../Components/MyButton";
import MySnackBar from "../../Components/MySnackBar";
import useFetchUserData from "../../customHooks/useFetchUserData";

const TIME_ZONE = "Asia/Almaty";
const todayAlmaty = () => new Date().toLocaleDateString("en-CA", { timeZone: TIME_ZONE });

const TYPE_FILTERS = [
    { value: "all", label: "Все" },
    { value: "register", label: "Регистрации" },
    { value: "login", label: "Авторизации" },
];
const TYPE_LABELS = { register: "Регистрация", login: "Авторизация" };
const METHOD_LABELS = { otp: "код", password: "пароль" };
const EMPTY_SUMMARY = { registrations: 0, logins: 0, uniqueLoginClients: 0 };

const formatDateTime = (value) =>
    value ? new Date(value).toLocaleString("ru-RU", { timeZone: TIME_ZONE, dateStyle: "short", timeStyle: "short" }) : "—";

/** Регистрации и авторизации клиентов в приложении за период (журнал ClientAuthEvent) */
export default function SuperAdminClientAuthStats() {
    const userData = useFetchUserData();
    const [dates, setDates] = useState({ startDate: todayAlmaty(), endDate: todayAlmaty() });
    const [typeFilter, setTypeFilter] = useState("all");
    const [page, setPage] = useState(1);
    const [result, setResult] = useState({ summary: EMPTY_SUMMARY, events: [], totalPages: 1, total: 0 });
    const [isLoading, setIsLoading] = useState(false);
    const [snack, setSnack] = useState({ open: false, text: "", status: "" });

    const load = useCallback(async ({ type, pageNumber }) => {
        setIsLoading(true);
        try {
            const { data } = await api.post("/getClientAuthEventsAdmin", { ...dates, type, page: pageNumber });
            setResult({
                summary: data.summary || EMPTY_SUMMARY,
                events: Array.isArray(data.events) ? data.events : [],
                totalPages: data.totalPages || 1,
                total: data.total || 0,
            });
            setTypeFilter(type);
            setPage(pageNumber);
        } catch (error) {
            setSnack({ open: true, status: "error", text: error?.response?.data?.message || "Не удалось загрузить статистику" });
        } finally {
            setIsLoading(false);
        }
    }, [dates]);

    useEffect(() => {
        load({ type: "all", pageNumber: 1 });
        // Первая загрузка — за сегодня; дальше период применяется кнопкой
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleDateChange = (e) => {
        const { name, value } = e.target;
        setDates((prev) => ({ ...prev, [name]: value }));
    };

    const { summary, events, totalPages, total } = result;

    return (
        <Container role={userData?.role}>
            <Div>Регистрации и авторизации клиентов</Div>
            <Div />
            <Div>Период:</Div>
            <Li>
                <div className="text-red">
                    [<DataInput color="red" value={dates.startDate} name="startDate" change={handleDateChange} />]
                </div>
                <div> - </div>
                <div className="text-red">
                    [<DataInput color="red" value={dates.endDate} name="endDate" change={handleDateChange} />]
                </div>
                <MyButton click={() => load({ type: typeFilter, pageNumber: 1 })}>
                    <span className="text-green-400">Применить период</span>
                </MyButton>
            </Li>
            <Div />
            <Div>Сводная информация:</Div>
            <Li>Регистраций: {summary.registrations}</Li>
            <Li>
                Авторизаций: {summary.logins} (клиентов: {summary.uniqueLoginClients})
            </Li>
            <Div />
            <Li>
                {TYPE_FILTERS.map(({ value, label }) => (
                    <MyButton key={value} click={() => load({ type: value, pageNumber: 1 })}>
                        <span className={typeFilter === value ? "text-green-400" : "text-white"}>{label}</span>
                    </MyButton>
                ))}
            </Li>
            <Div />
            {isLoading && <Li>Загрузка…</Li>}
            {!isLoading && events.length === 0 && <Li>Нет событий за выбранный период</Li>}
            {events.map((event) => (
                <div key={event._id} className="mb-3">
                    <Li>
                        {formatDateTime(event.createdAt)} — {TYPE_LABELS[event.type] || event.type} (
                        {METHOD_LABELS[event.method] || event.method})
                    </Li>
                    <Li2>
                        userName: {event.userName || "—"} · fullName: {event.fullName || "—"} · Телефон:{" "}
                        {event.phone || event.mail || "—"}
                    </Li2>
                    <Li2>
                        {event.clientId ? (
                            <LinkButton href={`/ClientPage/${event.clientId}`}>Перейти</LinkButton>
                        ) : (
                            <span>Клиент удалён</span>
                        )}
                    </Li2>
                </div>
            ))}
            {totalPages > 1 && (
                <Li>
                    {page > 1 && <MyButton click={() => load({ type: typeFilter, pageNumber: page - 1 })}>Назад</MyButton>}
                    <span>
                        Страница {page} из {totalPages} (всего {total})
                    </span>
                    {page < totalPages && (
                        <MyButton click={() => load({ type: typeFilter, pageNumber: page + 1 })}>Вперёд</MyButton>
                    )}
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
