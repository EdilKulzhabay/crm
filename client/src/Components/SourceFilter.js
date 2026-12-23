import { useEffect, useState } from "react";
import api from "../api";
import Li from "./Li";
import MyButton from "./MyButton";
import { ALL_SOURCES, clientSourceLabel } from "../utils/clientSource";

/**
 * Кнопки «Источник: Все / Тибетская / …» для списков заказов. Видны, когда компаний больше одной.
 * @param {{ source: string, onSelect: (code: string) => void }} props
 */
export default function SourceFilter({ source, onSelect }) {
    const [sources, setSources] = useState([]);

    useEffect(() => {
        api.get("/getClientSources")
            .then(({ data }) => setSources(Array.isArray(data?.sources) ? data.sources : []))
            .catch((e) => console.error("Не удалось загрузить источники:", e));
    }, []);

    if (sources.length < 2) return null;

    return (
        <Li>
            <div className="flex items-center gap-x-3 flex-wrap">
                <div>Источник:</div>
                {[ALL_SOURCES, ...sources].map((code) => (
                    <MyButton key={code} click={() => onSelect(code)}>
                        <span className={source === code ? "text-yellow-400" : "text-green-400"}>
                            {code === ALL_SOURCES ? "Все" : clientSourceLabel(code)}
                        </span>
                    </MyButton>
                ))}
            </div>
        </Li>
    );
}
