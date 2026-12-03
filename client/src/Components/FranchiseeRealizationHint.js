import { useCallback, useEffect, useRef, useState } from "react";
import api from "../api";
import Li from "./Li";
import Div from "./Div";
import Info from "./Info";
import MyButton from "./MyButton";
import DataInput from "./DataInput";

const EMPTY_DATES = Object.freeze({ startDate: "", endDate: "" });

const PERIOD_LABELS = {
    lastAdjustment: "С последней корректировки",
    all: "За всё время (корректировок ещё не было)",
    custom: "За выбранный период",
};

const formatDate = (value) => (value ? new Date(value).toLocaleDateString("ru-RU") : "");

const formatPair = (pair) => `12,5 л — ${pair?.b12 ?? 0}, 18,9 л — ${pair?.b19 ?? 0}`;

const periodText = (period) => `${period.start ? `${formatDate(period.start)} – ` : "по "}${formatDate(period.end)}`;

/**
 * Подсказка суперадмину: сколько бутылей курьеры реализовали из аквамаркетов франчайзи.
 * «Подставить» переносит реализованные в форму корректировки лимита.
 * @param {{ franchiseeId: string, refreshKey: unknown, onApply: (counts: {b12kol: number, b19kol: number}, comment: string) => void, onMessage: (status: string, text: string) => void }} props
 */
export default function FranchiseeRealizationHint({ franchiseeId, refreshKey, onApply, onMessage }) {
    const [dates, setDates] = useState(EMPTY_DATES);
    const [hint, setHint] = useState(null);
    const [isLoading, setIsLoading] = useState(false);
    // Родитель передаёт новую функцию на каждом рендере — держим её в ref, чтобы не перезапускать загрузку
    const onMessageRef = useRef(onMessage);
    onMessageRef.current = onMessage;

    const loadHint = useCallback((period) => {
        if (!franchiseeId) return;
        setIsLoading(true);
        api.post("/getFranchiseeRealizationHint", { franchisee: franchiseeId, ...period }, {
            headers: { "Content-Type": "application/json" },
        }).then(({ data }) => {
            if (data.success) setHint(data);
        }).catch((e) => {
            onMessageRef.current("error", e.response?.data?.message || "Не удалось загрузить реализованные");
        }).finally(() => setIsLoading(false));
    }, [franchiseeId]);

    const resetToLastAdjustment = useCallback(() => {
        setDates(EMPTY_DATES);
        loadHint(EMPTY_DATES);
    }, [loadHint]);

    useEffect(resetToLastAdjustment, [resetToLastAdjustment, refreshKey]);

    const handleDateChange = (event) => {
        const { name, value } = event.target;
        setDates((prev) => ({ ...prev, [name]: value }));
    };

    const hasRealized = (hint?.realized?.b12 ?? 0) + (hint?.realized?.b19 ?? 0) > 0;

    const handleApply = () => {
        onApply(
            { b12kol: hint.realized.b12, b19kol: hint.realized.b19 },
            `Реализовано курьерами ${periodText(hint.period)}`,
        );
    };

    const lastAdjustment = hint?.lastAdjustment;

    return (
        <>
            <Div>Реализовано курьерами (подсказка для корректировки):</Div>
            <Li>
                <div className="flex items-center gap-x-3 flex-wrap">
                    <div>Период:</div>
                    <div>[<DataInput color="white" value={dates.startDate} name="startDate" change={handleDateChange} />]</div>
                    <div> - </div>
                    <div>[<DataInput color="white" value={dates.endDate} name="endDate" change={handleDateChange} />]</div>
                    <MyButton click={() => loadHint(dates)}>Показать</MyButton>
                    <MyButton click={resetToLastAdjustment}>С последней корректировки</MyButton>
                </div>
            </Li>
            {isLoading && <Li>Загрузка...</Li>}
            {!isLoading && hint && (
                <>
                    <Li>{PERIOD_LABELS[hint.period.source]}: <Info>{periodText(hint.period)}</Info></Li>
                    {hint.aquaMarketCount === 0 && <Li>У франчайзи нет аквамаркетов</Li>}
                    <Li>Реализовано: <Info>{formatPair(hint.realized)}</Info></Li>
                    <Li>Курьеры взяли полных: <Info>{formatPair(hint.givenToCouriers)}</Info></Li>
                    <Li>Курьеры вернули полных: <Info>{formatPair(hint.returnedFullByCouriers)}</Info></Li>
                    <Li>Курьеры сдали пустых: <Info>{formatPair(hint.emptiesFromCouriers)}</Info></Li>
                    {lastAdjustment && (
                        <Li>
                            Последняя корректировка {formatDate(lastAdjustment.createdAt)}:{" "}
                            <Info>12,5 л {lastAdjustment.data?.b12kol ?? 0}, 18,9 л {lastAdjustment.data?.b19kol ?? 0}</Info>
                            {lastAdjustment.comment && ` — ${lastAdjustment.comment}`}
                        </Li>
                    )}
                    {hasRealized && (
                        <Div>
                            <MyButton click={handleApply}>Подставить реализованные в корректировку</MyButton>
                        </Div>
                    )}
                </>
            )}
        </>
    );
}
