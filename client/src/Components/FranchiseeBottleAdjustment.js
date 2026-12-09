import { useState } from "react";
import api from "../api";
import Li from "./Li";
import Div from "./Div";
import Info from "./Info";
import MyButton from "./MyButton";
import FranchiseeRealizationHint from "./FranchiseeRealizationHint";
import FranchiseeCompensation from "./FranchiseeCompensation";
import FranchiseeBottleLocations from "./BottleOwnership/FranchiseeBottleLocations";

const EMPTY_ADJUSTMENT = Object.freeze({ b12kol: "", b19kol: "", comment: "" });

const ROWS = [
    { key: "b12kol", label: "12,5 л:" },
    { key: "b19kol", label: "18,9 л:" },
];

const inputClass = "bg-black outline-none border-b border-white border-dashed text-sm lg:text-base text-center";

/** "-5" / "20" → целое; "" и "-" → null (поле не заполнено) */
const toLimit = (value) => {
    if (value === "" || value === "-") return null;
    const count = Number(value);
    return Number.isInteger(count) ? count : null;
};

/** Только цифры и минус в начале */
const sanitizeSigned = (value) => value.replace(/[^\d-]/g, "").replace(/(?!^)-/g, "");

/**
 * Лимит «доступно к получению» франчайзи: суперадмин вводит итоговое число, сервер пишет
 * корректировку на разницу («было → стало»). Пустое поле — значение этого объёма не меняется.
 * @param {{ franchisee: object, onAdjusted: () => void, onMessage: (status: string, text: string) => void }} props
 */
export default function FranchiseeBottleAdjustment({ franchisee, onAdjusted, onMessage }) {
    const [form, setForm] = useState(EMPTY_ADJUSTMENT);
    const [isSending, setIsSending] = useState(false);
    // После корректировки подсказка перечитывается: новый период начинается с неё
    const [hintRefreshKey, setHintRefreshKey] = useState(0);

    const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
    const current = { b12kol: franchisee?.b12kol ?? 0, b19kol: franchisee?.b19kol ?? 0 };
    // Подсказка «реализовано» даёт прибавку — в поле подставляется итог: текущее + реализовано
    const applyRealized = (counts, comment) => {
        setForm({
            b12kol: String(current.b12kol + counts.b12kol),
            b19kol: String(current.b19kol + counts.b19kol),
            comment,
        });
    };

    const target = Object.fromEntries(ROWS.map(({ key }) => [key, toLimit(form[key]) ?? current[key]]));
    const hasChange = ROWS.some(({ key }) => target[key] !== current[key]);

    const submit = () => {
        if (isSending) return;
        setIsSending(true);
        api.post("/setFranchiseeBottleLimit", {
            franchisee: franchisee._id,
            expected: current,
            target,
            comment: form.comment.trim(),
        }, {
            headers: { "Content-Type": "application/json" },
        }).then(({ data }) => {
            if (data.success) {
                onMessage("success", "Лимит сохранён");
                setForm(EMPTY_ADJUSTMENT);
                setHintRefreshKey((key) => key + 1);
                onAdjusted();
            }
        }).catch((e) => {
            onMessage("error", e.response?.data?.message || "Не удалось сохранить лимит");
        }).finally(() => setIsSending(false));
    };

    return (
        <>
            <FranchiseeRealizationHint
                franchiseeId={franchisee?._id}
                refreshKey={hintRefreshKey}
                onApply={applyRealized}
                onMessage={onMessage}
            />
            <FranchiseeBottleLocations franchiseeId={franchisee?._id} refreshKey={hintRefreshKey} onMessage={onMessage} />
            <FranchiseeCompensation franchisee={franchisee} onCompensated={onAdjusted} onMessage={onMessage} />
            <Div>Доступно к получению (введите новое количество):</Div>
            {ROWS.map(({ key, label }) => (
                <Li key={key}>
                    <div className="flex items-center flex-wrap">
                        <div>{label}</div>
                        <Info>{franchisee?.[key] ?? 0}</Info>
                        <div>
                            {" "}[{" "}
                            <input
                                size={13}
                                style={{ fontSize: "16px" }}
                                className={`${inputClass} w-[60px]`}
                                name={key}
                                value={form[key]}
                                inputMode="numeric"
                                placeholder={String(current[key])}
                                onChange={(event) => setField(key, sanitizeSigned(event.target.value))}
                            />{" "}
                            ] шт
                        </div>
                    </div>
                </Li>
            ))}
            <Li>
                <div className="flex items-center flex-wrap">
                    <div>Причина (необязательно):</div>
                    <div>
                        {" "}[{" "}
                        <input
                            style={{ fontSize: "16px" }}
                            className={`${inputClass} w-[260px]`}
                            name="comment"
                            value={form.comment}
                            maxLength={500}
                            placeholder="например: продажи курьеров за неделю"
                            onChange={(event) => setField("comment", event.target.value)}
                        />{" "}
                        ]
                    </div>
                </div>
            </Li>
            {hasChange && (
                <Div>
                    <MyButton click={submit}>Сохранить</MyButton>
                </Div>
            )}
            <Li>
                Брак всего: 12,5 л — <Info>{franchisee?.defective?.b12 ?? 0}</Info> 18,9 л — <Info>{franchisee?.defective?.b19 ?? 0}</Info>
            </Li>
        </>
    );
}
