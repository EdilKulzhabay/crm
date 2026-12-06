import { useState } from "react";
import api from "../api";
import Li from "./Li";
import Div from "./Div";
import Info from "./Info";
import MyButton from "./MyButton";
import FranchiseeRealizationHint from "./FranchiseeRealizationHint";
import FranchiseeCompensation from "./FranchiseeCompensation";

const EMPTY_ADJUSTMENT = Object.freeze({ b12kol: "", b19kol: "", comment: "" });

const ROWS = [
    { key: "b12kol", label: "12,5 л:" },
    { key: "b19kol", label: "18,9 л:" },
];

const inputClass = "bg-black outline-none border-b border-white border-dashed text-sm lg:text-base text-center";

/** "-5" / "20" → целое; "" и "-" → 0 */
const toSignedCount = (value) => {
    const count = Number(value);
    return Number.isInteger(count) ? count : 0;
};

/** Только цифры и минус в начале */
const sanitizeSigned = (value) => value.replace(/[^\d-]/g, "").replace(/(?!^)-/g, "");

/**
 * Лимит «доступно к получению» франчайзи и его ручная корректировка (±N с причиной, суперадмин).
 * @param {{ franchisee: object, onAdjusted: () => void, onMessage: (status: string, text: string) => void }} props
 */
export default function FranchiseeBottleAdjustment({ franchisee, onAdjusted, onMessage }) {
    const [form, setForm] = useState(EMPTY_ADJUSTMENT);
    const [isSending, setIsSending] = useState(false);
    // После корректировки подсказка перечитывается: новый период начинается с неё
    const [hintRefreshKey, setHintRefreshKey] = useState(0);

    const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
    const applyRealized = (counts, comment) => {
        setForm({ b12kol: String(counts.b12kol), b19kol: String(counts.b19kol), comment });
    };

    const hasChange = ROWS.some(({ key }) => toSignedCount(form[key]) !== 0);

    const submit = () => {
        if (isSending) return;
        if (!form.comment.trim()) {
            onMessage("error", "Укажите причину корректировки");
            return;
        }
        setIsSending(true);
        api.post("/adjustFranchiseeBottleLimit", {
            franchisee: franchisee._id,
            data: { b12kol: toSignedCount(form.b12kol), b19kol: toSignedCount(form.b19kol) },
            comment: form.comment,
        }, {
            headers: { "Content-Type": "application/json" },
        }).then(({ data }) => {
            if (data.success) {
                onMessage("success", "Лимит скорректирован");
                setForm(EMPTY_ADJUSTMENT);
                setHintRefreshKey((key) => key + 1);
                onAdjusted();
            }
        }).catch((e) => {
            onMessage("error", e.response?.data?.message || "Не удалось скорректировать лимит");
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
            <FranchiseeCompensation franchisee={franchisee} onCompensated={onAdjusted} onMessage={onMessage} />
            <Div>Доступно к получению (корректировка +/−):</Div>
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
                                placeholder="±"
                                onChange={(event) => setField(key, sanitizeSigned(event.target.value))}
                            />{" "}
                            ] шт
                        </div>
                    </div>
                </Li>
            ))}
            <Li>
                <div className="flex items-center flex-wrap">
                    <div>Причина:</div>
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
                    <MyButton click={submit}>Применить</MyButton>
                </Div>
            )}
            <Li>
                Брак всего: 12,5 л — <Info>{franchisee?.defective?.b12 ?? 0}</Info> 18,9 л — <Info>{franchisee?.defective?.b19 ?? 0}</Info>
            </Li>
        </>
    );
}
