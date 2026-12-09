import { useCallback, useEffect, useRef, useState } from "react";
import api from "../../api";
import Li from "../Li";
import MyButton from "../MyButton";

/** Владелец «цех» — aquaMarketId = null на сервере */
export const DEPARTMENT_OWNER = "";

const inputClass = "bg-black outline-none border-b border-white border-dashed text-sm lg:text-base text-center w-[52px]";
const selectClass = "bg-black outline-none border-b border-white border-dashed text-sm lg:text-base max-w-[260px]";

/** Стабильная ссылка на обработчик родителя: эффекты загрузки не перезапускаются при каждой его отрисовке */
export function useStableHandler(handler) {
    const ref = useRef(handler);
    useEffect(() => {
        ref.current = handler;
    });
    return useCallback((...args) => ref.current(...args), []);
}

/** Список аквамаркетов-владельцев для выбора (суперадмин). onError должен быть стабильным (useCallback). */
export function useBottleOwners(onError) {
    const [owners, setOwners] = useState([]);
    useEffect(() => {
        api.post("/getBottleOwnersAdmin", {}, { headers: { "Content-Type": "application/json" } })
            .then(({ data }) => data.success && setOwners(data.owners))
            .catch((e) => onError(e.response?.data?.message || "Не удалось загрузить аквамаркеты"));
    }, [onError]);
    return owners;
}

export const ownerLabel = (owners, aquaMarketId) => {
    if (!aquaMarketId) return "Цех";
    const owner = owners.find((item) => item._id === String(aquaMarketId));
    if (!owner) return "Аквамаркет удалён";
    return owner.franchisee ? `${owner.name} (${owner.franchisee})` : owner.name;
};

const digitsOnly = (value) => value.replace(/\D/g, "");
let rowSeq = 0;
/** Строка редактора: { key, aquaMarketId, ...числа строками } */
export const makeRow = (aquaMarketId, values) => {
    rowSeq += 1;
    return { key: `row-${rowSeq}`, aquaMarketId: aquaMarketId ? String(aquaMarketId) : DEPARTMENT_OWNER, ...values };
};

/** "" → 0 при отправке на сервер */
export const toCount = (value) => Number(value) || 0;

/**
 * Редактор партий бутылей по владельцам.
 * @param {{ rows: object[], onChange: (rows: object[]) => void, owners: object[],
 *           fields: {name: string, label: string}[], excludeOwnerId?: string }} props
 */
export default function BottleLotsEditor({ rows, onChange, owners, fields, excludeOwnerId }) {
    const emptyValues = Object.fromEntries(fields.map(({ name }) => [name, ""]));
    const setRow = (key, patch) => onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
    const removeRow = (key) => onChange(rows.filter((row) => row.key !== key));
    const addRow = () => onChange([...rows, makeRow(DEPARTMENT_OWNER, emptyValues)]);
    const selectableOwners = owners.filter((owner) => owner._id !== excludeOwnerId);

    return (
        <>
            {rows.length === 0 && <Li>Пусто</Li>}
            {rows.map((row) => (
                <Li key={row.key}>
                    <div className="flex items-center gap-x-2 flex-wrap">
                        <select
                            className={selectClass}
                            value={row.aquaMarketId}
                            onChange={(event) => setRow(row.key, { aquaMarketId: event.target.value })}
                        >
                            <option value={DEPARTMENT_OWNER}>Цех</option>
                            {selectableOwners.map((owner) => (
                                <option key={owner._id} value={owner._id}>{ownerLabel(owners, owner._id)}</option>
                            ))}
                        </select>
                        {fields.map(({ name, label }) => (
                            <label key={name} className="flex items-center gap-x-1">
                                {label}
                                <input
                                    className={inputClass}
                                    style={{ fontSize: "16px" }}
                                    inputMode="numeric"
                                    placeholder="0"
                                    value={row[name]}
                                    onChange={(event) => setRow(row.key, { [name]: digitsOnly(event.target.value) })}
                                />
                            </label>
                        ))}
                        <MyButton click={() => removeRow(row.key)}>Удалить</MyButton>
                    </div>
                </Li>
            ))}
            <Li>
                <MyButton click={addRow}>Добавить строку</MyButton>
            </Li>
        </>
    );
}
