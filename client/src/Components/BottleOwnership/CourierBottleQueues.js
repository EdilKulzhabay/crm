import { useCallback, useEffect, useState } from "react";
import api from "../../api";
import Div from "../Div";
import Li from "../Li";
import Info from "../Info";
import MyButton from "../MyButton";
import BottleLotsEditor, { makeRow, toCount, useBottleOwners, useStableHandler } from "./BottleLotsEditor";

const JSON_HEADERS = { headers: { "Content-Type": "application/json" } };
const FIELDS = [
    { name: "b12", label: "12,5 л" },
    { name: "b19", label: "18,9 л" },
];

const toRows = (queue) => (queue || []).map((lot) => makeRow(lot.aquaMarketId, { b12: String(lot.b12 || ""), b19: String(lot.b19 || "") }));
const toQueue = (rows) => rows.map((row) => ({ aquaMarketId: row.aquaMarketId || null, b12: toCount(row.b12), b19: toCount(row.b19) }));
const sumRows = (rows) => rows.reduce((sum, row) => ({ b12: sum.b12 + toCount(row.b12), b19: sum.b19 + toCount(row.b19) }), { b12: 0, b19: 0 });

/**
 * Чьи бутыли у курьера (суперадмин): очередь полных (по ней считается «реализовано», сверху — первыми)
 * и пустые по владельцам. Правка меняет только разбивку, не количество на руках.
 * @param {{ courierId: string, onMessage: (status: string, text: string) => void }} props
 */
export default function CourierBottleQueues({ courierId, onMessage }) {
    const [courier, setCourier] = useState(null);
    const [fullRows, setFullRows] = useState([]);
    const [emptyRows, setEmptyRows] = useState([]);
    const [isSaving, setIsSaving] = useState(false);
    const notify = useStableHandler(onMessage);
    const showError = useCallback((text) => notify("error", text), [notify]);
    const owners = useBottleOwners(showError);

    const apply = useCallback((data) => {
        setCourier(data);
        setFullRows(toRows(data.bottleQueue));
        setEmptyRows(toRows(data.emptyQueue));
    }, []);

    useEffect(() => {
        if (!courierId) return;
        api.post("/getCourierBottleQueuesAdmin", { courierId }, JSON_HEADERS)
            .then(({ data }) => data.success && apply(data.courier))
            .catch((e) => showError(e.response?.data?.message || "Не удалось загрузить бутыли курьера"));
    }, [courierId, apply, showError]);

    const save = () => {
        if (isSaving) return;
        setIsSaving(true);
        api.post("/setCourierBottleQueuesAdmin", { courierId, bottleQueue: toQueue(fullRows), emptyQueue: toQueue(emptyRows) }, JSON_HEADERS)
            .then(({ data }) => {
                if (!data.success) return;
                apply(data.courier);
                onMessage("success", "Бутыли курьера сохранены");
            })
            .catch((e) => showError(e.response?.data?.message || "Не удалось сохранить"))
            .finally(() => setIsSaving(false));
    };

    if (!courier) return null;
    const fullSum = sumRows(fullRows);
    const emptySum = sumRows(emptyRows);

    return (
        <>
            <Div />
            <Div>Чьи бутыли у курьера:</Div>
            <Li>
                На руках полных: <Info>{courier.capacity12 ?? 0} / {courier.capacity19 ?? 0}</Info>, пустых: <Info>{courier.emptyBottles12 ?? 0} / {courier.emptyBottles19 ?? 0}</Info> (12,5 / 18,9)
            </Li>
            <Div>Полные по владельцам (очередь реализации, первые — сверху), итого {fullSum.b12} / {fullSum.b19}:</Div>
            <BottleLotsEditor rows={fullRows} onChange={setFullRows} owners={owners} fields={FIELDS} />
            <Div>Пустые по владельцам, итого {emptySum.b12} / {emptySum.b19}:</Div>
            <BottleLotsEditor rows={emptyRows} onChange={setEmptyRows} owners={owners} fields={FIELDS} />
            <Div>
                <MyButton click={save}>Сохранить</MyButton>
            </Div>
        </>
    );
}
