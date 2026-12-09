import { useCallback, useEffect, useState } from "react";
import api from "../../api";
import Div from "../Div";
import Li from "../Li";
import Info from "../Info";
import MyButton from "../MyButton";
import BottleLotsEditor, { makeRow, toCount, useBottleOwners, useStableHandler } from "./BottleLotsEditor";

const JSON_HEADERS = { headers: { "Content-Type": "application/json" } };
const FIELDS = [
    { name: "fullB12", label: "полн. 12,5" },
    { name: "fullB19", label: "полн. 18,9" },
    { name: "emptyB12", label: "пуст. 12,5" },
    { name: "emptyB19", label: "пуст. 18,9" },
];

const text = (value) => (value ? String(value) : "");
const toRows = (foreignStock) => (foreignStock || []).map((entry) => makeRow(entry.aquaMarketId, {
    fullB12: text(entry.full?.b12), fullB19: text(entry.full?.b19),
    emptyB12: text(entry.empty?.b12), emptyB19: text(entry.empty?.b19),
}));
const toForeignStock = (rows) => rows.map((row) => ({
    aquaMarketId: row.aquaMarketId || null,
    full: { b12: toCount(row.fullB12), b19: toCount(row.fullB19) },
    empty: { b12: toCount(row.emptyB12), b19: toCount(row.emptyB19) },
}));

/**
 * Чужие бутыли в аквамаркете по владельцам (суперадмин). Свои = всего на складе − чужие.
 * Правка меняет только разбивку, не остаток склада.
 * @param {{ aquaMarketId: string, onMessage: (status: string, text: string) => void }} props
 */
export default function AquaMarketForeignStock({ aquaMarketId, onMessage }) {
    const [market, setMarket] = useState(null);
    const [rows, setRows] = useState([]);
    const [isSaving, setIsSaving] = useState(false);
    const notify = useStableHandler(onMessage);
    const showError = useCallback((message) => notify("error", message), [notify]);
    const owners = useBottleOwners(showError);

    const apply = useCallback((data) => {
        setMarket(data);
        setRows(toRows(data.foreignStock));
    }, []);

    useEffect(() => {
        api.post("/getAquaMarketForeignStockAdmin", { aquaMarketId }, JSON_HEADERS)
            .then(({ data }) => data.success && apply(data.aquaMarket))
            .catch((e) => showError(e.response?.data?.message || "Не удалось загрузить склад"));
    }, [aquaMarketId, apply, showError]);

    const save = () => {
        if (isSaving || !market) return;
        setIsSaving(true);
        api.post("/setAquaMarketForeignStockAdmin", {
            aquaMarketId,
            foreignStock: toForeignStock(rows),
            foreignStockVersion: market.foreignStockVersion,
        }, JSON_HEADERS)
            .then(({ data }) => {
                if (!data.success) return;
                apply(data.aquaMarket);
                onMessage("success", "Разбивка бутылей сохранена");
            })
            .catch((e) => showError(e.response?.data?.message || "Не удалось сохранить"))
            .finally(() => setIsSaving(false));
    };

    if (!market) return null;

    return (
        <>
            <Div>Чьи бутыли на складе:</Div>
            <Li>
                Всего полных: <Info>{market.full?.b12 ?? 0} / {market.full?.b19 ?? 0}</Info>, пустых: <Info>{market.empty?.b12 ?? 0} / {market.empty?.b19 ?? 0}</Info> (12,5 / 18,9). Всё, что не указано ниже, — бутыли этого аквамаркета.
            </Li>
            <BottleLotsEditor rows={rows} onChange={setRows} owners={owners} fields={FIELDS} excludeOwnerId={String(aquaMarketId)} />
            <Div>
                <MyButton click={save}>Сохранить</MyButton>
            </Div>
        </>
    );
}
