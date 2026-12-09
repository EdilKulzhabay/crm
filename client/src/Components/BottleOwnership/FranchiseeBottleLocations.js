import { useEffect, useState } from "react";
import api from "../../api";
import Div from "../Div";
import Li from "../Li";
import Info from "../Info";
import { useStableHandler } from "./BottleLotsEditor";

const formatPair = (pair) => `12,5 л — ${pair?.b12 ?? 0}, 18,9 л — ${pair?.b19 ?? 0}`;

/**
 * Где сейчас бутыли франчайзи: всего у курьеров (полные и пустые) и в чужих аквамаркетах.
 * @param {{ franchiseeId: string, refreshKey: unknown, onMessage: (status: string, text: string) => void }} props
 */
export default function FranchiseeBottleLocations({ franchiseeId, refreshKey, onMessage }) {
    const [locations, setLocations] = useState(null);
    const notify = useStableHandler(onMessage);

    useEffect(() => {
        if (!franchiseeId) return;
        api.post("/getFranchiseeBottleLocations", { franchisee: franchiseeId }, { headers: { "Content-Type": "application/json" } })
            .then(({ data }) => data.success && setLocations(data))
            .catch((e) => notify("error", e.response?.data?.message || "Не удалось загрузить, где бутыли франчайзи"));
    }, [franchiseeId, refreshKey, notify]);

    if (!locations) return null;
    const { couriers, aquaMarkets } = locations;

    return (
        <>
            <Div>Бутыли франчайзи у курьеров сейчас:</Div>
            <Li>Полные: <Info>{formatPair(couriers.total.full)}</Info></Li>
            <Li>Пустые: <Info>{formatPair(couriers.total.empty)}</Info></Li>
            {couriers.list.map((courier) => (
                <Li key={courier._id}>
                    {courier.name || "Курьер"}: полные {formatPair(courier.full)}; пустые {formatPair(courier.empty)}
                </Li>
            ))}
            {aquaMarkets.length > 0 && <Div>Бутыли франчайзи в чужих аквамаркетах:</Div>}
            {aquaMarkets.map((market) => (
                <Li key={market._id}>
                    {market.name}{market.holder && ` (${market.holder})`}: полные {formatPair(market.full)}; пустые {formatPair(market.empty)}
                </Li>
            ))}
        </>
    );
}
