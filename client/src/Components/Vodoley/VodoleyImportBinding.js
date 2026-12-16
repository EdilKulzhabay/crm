import { useEffect, useState } from "react";
import api from "../../api";
import Li from "../Li";
import MyButton from "../MyButton";
import MyInput from "../MyInput";

const SEARCH_MIN_LENGTH = 2;
const SEARCH_DEBOUNCE_MS = 400;

const franchiseeLabel = (f) => f.fullName || f.userName || f._id;
const partnerLabel = (p) => `${p.userName} · ${p.phone} · ${p.referralCode}`;

/**
 * Загрузка базы Vodoley: к кому привязать клиентов.
 * Франчайзи обязателен, реферальный партнёр — по желанию (бонусы за привязку не начисляются).
 * @param {{ franchiseeId: string, partner: object | null, onChange: (patch: object) => void, onError: (text: string) => void }} props
 */
export default function VodoleyImportBinding({ franchiseeId, partner, onChange, onError }) {
    const [franchisees, setFranchisees] = useState([]);
    const [query, setQuery] = useState("");
    const [results, setResults] = useState([]);

    useEffect(() => {
        api.get("/getAllFranchisee")
            .then(({ data }) => setFranchisees(Array.isArray(data?.franchisees) ? data.franchisees : []))
            .catch(() => onError("Не удалось загрузить список франчайзи"));
    }, [onError]);

    useEffect(() => {
        const trimmed = query.trim();
        if (trimmed.length < SEARCH_MIN_LENGTH) {
            setResults([]);
            return undefined;
        }
        let cancelled = false;
        const timer = setTimeout(() => {
            api.post("/searchPartnersAdmin", { query: trimmed })
                .then(({ data }) => !cancelled && setResults(data.partners || []))
                .catch(() => !cancelled && onError("Не удалось найти партнёров"));
        }, SEARCH_DEBOUNCE_MS);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [query, onError]);

    const choosePartner = (item) => {
        onChange({ partner: item });
        setQuery("");
        setResults([]);
    };

    return (
        <>
            <Li>
                <div>Франчайзи:</div>
                <select
                    className="bg-black text-white border border-white px-1"
                    value={franchiseeId}
                    onChange={(e) => onChange({ franchiseeId: e.target.value })}
                >
                    <option value="">— выберите —</option>
                    {franchisees.map((f) => (
                        <option key={f._id} value={f._id}>{franchiseeLabel(f)}</option>
                    ))}
                </select>
            </Li>
            <Li>
                <div>Партнёр:</div>
                {partner ? (
                    <>
                        <span className="text-yellow-400">{partnerLabel(partner)}</span>
                        <MyButton click={() => onChange({ partner: null })}>Убрать</MyButton>
                    </>
                ) : (
                    <>
                        <MyInput color="white" value={query} change={(e) => setQuery(e.target.value)} />
                        <span className="text-sm">имя, телефон или код; можно без партнёра</span>
                    </>
                )}
            </Li>
            {results.map((item) => (
                <Li key={item.id}>
                    <div>{partnerLabel(item)}</div>
                    <MyButton click={() => choosePartner(item)}>Выбрать</MyButton>
                </Li>
            ))}
        </>
    );
}
