import { useCallback, useEffect, useState } from "react";
import api from "../api";
import Container from "../Components/Container";
import Div from "../Components/Div";
import Li from "../Components/Li";
import Info from "../Components/Info";
import MyButton from "../Components/MyButton";
import DataInput from "../Components/DataInput";
import MySnackBar from "../Components/MySnackBar";
import BottleReportFranchisee, { formatPair } from "../Components/BottleReportFranchisee";
import useFetchUserData from "../customHooks/useFetchUserData";

const DATE_LENGTH = 10;

const toDay = (date) => {
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
};

/** С начала текущего месяца по сегодня */
const initialDates = () => {
    const today = new Date();
    return { startDate: toDay(new Date(today.getFullYear(), today.getMonth(), 1)), endDate: toDay(today) };
};

/** Ввод даты цифрами: 20261101 → 2026-11-01 */
const formatDateInput = (value) => {
    const digits = value.replace(/\D/g, "").slice(0, 8);
    return [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6, 8)].filter(Boolean).join("-");
};

/** Отчёт по бутылям за период: франчайзи (цех) и их аквамаркеты (курьеры, самовывоз, реализовано) */
export default function BottleReport() {
    const userData = useFetchUserData();
    const [dates, setDates] = useState(initialDates);
    const [report, setReport] = useState(null);
    const [isLoading, setIsLoading] = useState(false);
    const [snack, setSnack] = useState({ open: false, status: "", message: "" });

    const showError = (message) => setSnack({ open: true, status: "error", message });

    const loadReport = useCallback((period) => {
        setIsLoading(true);
        api.post("/getBottleReport", period, {
            headers: { "Content-Type": "application/json" },
        }).then(({ data }) => {
            if (data.success) setReport(data);
        }).catch((e) => {
            setSnack({ open: true, status: "error", message: e.response?.data?.message || "Не удалось загрузить отчёт" });
        }).finally(() => setIsLoading(false));
    }, []);

    useEffect(() => {
        loadReport(initialDates());
    }, [loadReport]);

    const handleDateChange = (event) => {
        const { name, value } = event.target;
        setDates((prev) => ({ ...prev, [name]: formatDateInput(value) }));
    };

    const handleApply = () => {
        if (dates.startDate.length !== DATE_LENGTH || dates.endDate.length !== DATE_LENGTH) {
            showError("Введите даты в формате ГГГГ-ММ-ДД");
            return;
        }
        loadReport(dates);
    };

    const totals = report?.totals;

    return (
        <Container role={userData?.role}>
            <Div>Отчёт по бутылям</Div>
            <Li>Все количества — 12,5 л / 18,9 л</Li>
            <Div />
            <Li>
                <div className="flex items-center gap-x-3 flex-wrap">
                    <div>Период:</div>
                    <div className="text-red">[<DataInput color="red" value={dates.startDate} name="startDate" change={handleDateChange} />]</div>
                    <div> - </div>
                    <div className="text-red">[<DataInput color="red" value={dates.endDate} name="endDate" change={handleDateChange} />]</div>
                    <MyButton click={handleApply}><span className="text-green-400">Применить</span></MyButton>
                </div>
            </Li>
            <Div />
            {isLoading && <Li>Загрузка...</Li>}
            {!isLoading && totals && (
                <>
                    <Div>Итого:</Div>
                    <Li>Отпущено цехом: <Info>{formatPair(totals.given)}</Info></Li>
                    <Li>Принято цехом: <Info>{formatPair(totals.received)}</Info></Li>
                    <Li>Брак: <Info>{formatPair(totals.defect)}</Info></Li>
                    <Li>Корректировки: <Info>{formatPair(totals.adjustment)}</Info></Li>
                    <Li>Возмещено: <Info>{formatPair(totals.compensation)}</Info></Li>
                    <Li>Клиенты не вернули пустых: <Info>{formatPair(totals.emptyShortfall)}</Info></Li>
                    <Li>К возмещению сейчас: <Info>{formatPair(totals.toCompensate)}</Info></Li>
                    <Li>Выдач сверх лимита: <Info>{totals.overLimitCount}</Info></Li>
                    <Li>Курьерам отдано из аквамаркетов: <Info>{formatPair(totals.givenToCouriers)}</Info></Li>
                    <Li>Реализовано курьерами: <Info>{formatPair(totals.realized)}</Info></Li>
                    <Li>Самовывоз: <Info>{totals.pickupAmount.toLocaleString("ru-RU")} ₸</Info></Li>
                    <Div />
                    <Div>По франчайзи:</Div>
                    {report.franchisees.map((franchisee) => (
                        <BottleReportFranchisee key={franchisee._id} franchisee={franchisee} />
                    ))}
                </>
            )}
            <MySnackBar
                open={snack.open}
                text={snack.message}
                status={snack.status}
                close={() => setSnack((prev) => ({ ...prev, open: false }))}
            />
        </Container>
    );
}
