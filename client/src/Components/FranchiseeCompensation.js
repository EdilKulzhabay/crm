import { useState } from "react";
import api from "../api";
import Li from "./Li";
import Div from "./Div";
import Info from "./Info";
import MyButton from "./MyButton";

const EMPTY_FORM = Object.freeze({ b12kol: "", b19kol: "" });

const ROWS = [
    { key: "b12kol", size: "b12", label: "12,5 л:" },
    { key: "b19kol", size: "b19", label: "18,9 л:" },
];

const inputClass = "bg-black outline-none border-b border-white border-dashed text-sm lg:text-base text-center w-[60px]";

const toCount = (value) => {
    const count = Number(value);
    return Number.isInteger(count) && count > 0 ? count : 0;
};

/**
 * «К возмещению»: бутыли, которые клиенты не вернули курьерам (пустых меньше полных).
 * Возмещение (суперадмин) уменьшает счётчик и увеличивает лимит «доступно к получению».
 * @param {{ franchisee: object, onCompensated: () => void, onMessage: (status: string, text: string) => void }} props
 */
export default function FranchiseeCompensation({ franchisee, onCompensated, onMessage }) {
    const [form, setForm] = useState(EMPTY_FORM);
    const [isSending, setIsSending] = useState(false);

    const accumulated = { b12: franchisee?.bottlesToCompensate?.b12 ?? 0, b19: franchisee?.bottlesToCompensate?.b19 ?? 0 };
    const hasAccumulated = accumulated.b12 > 0 || accumulated.b19 > 0;
    const hasInput = ROWS.some(({ key }) => toCount(form[key]) > 0);

    const send = (data) => {
        if (isSending) return;
        setIsSending(true);
        api.post("/compensateFranchiseeBottles", { franchisee: franchisee._id, data }, {
            headers: { "Content-Type": "application/json" },
        }).then(({ data: response }) => {
            if (response.success) {
                onMessage("success", "Бутыли возмещены, лимит увеличен");
                setForm(EMPTY_FORM);
                onCompensated();
            }
        }).catch((e) => {
            onMessage("error", e.response?.data?.message || "Не удалось возместить");
        }).finally(() => setIsSending(false));
    };

    const compensateAll = () => send({ b12kol: accumulated.b12, b19kol: accumulated.b19 });
    const compensateEntered = () => send({ b12kol: toCount(form.b12kol), b19kol: toCount(form.b19kol) });

    return (
        <>
            <Div>К возмещению (клиенты не вернули пустые):</Div>
            {ROWS.map(({ key, size, label }) => (
                <Li key={key}>
                    <div className="flex items-center flex-wrap">
                        <div>{label}</div>
                        <Info>{accumulated[size]}</Info>
                        {hasAccumulated && (
                            <div>
                                {" "}[{" "}
                                <input
                                    size={13}
                                    style={{ fontSize: "16px" }}
                                    className={inputClass}
                                    name={key}
                                    value={form[key]}
                                    inputMode="numeric"
                                    placeholder="0"
                                    onChange={(event) => setForm((prev) => ({ ...prev, [key]: event.target.value.replace(/\D/g, "") }))}
                                />{" "}
                                ] шт
                            </div>
                        )}
                    </div>
                </Li>
            ))}
            {hasAccumulated && (
                <Div>
                    <MyButton click={compensateAll}>Возместить всё</MyButton>
                    {hasInput && <MyButton click={compensateEntered}>Возместить указанное</MyButton>}
                </Div>
            )}
        </>
    );
}
