import Li from "./Li";
import Info from "./Info";
import PlusIcon from "../icons/PlusIcon";
import MinusIcon from "../icons/MinusIcon";

export const EMPTY_BOTTLE_COUNTS = Object.freeze({ b12kol: "", b19kol: "" });

const BOTTLE_ROWS = [
    { key: "b12kol", label: "Количество 12,5 л:" },
    { key: "b19kol", label: "Количество 18,9 л:" },
];

const toCount = (value) => {
    const count = Number(value);
    return Number.isInteger(count) && count > 0 ? count : 0;
};

/** Тело запроса /departmentAction: только целые неотрицательные числа */
export const toBottlePayload = (counts) => ({
    b12kol: toCount(counts.b12kol),
    b19kol: toCount(counts.b19kol),
});

export const hasBottles = (counts) => BOTTLE_ROWS.some(({ key }) => toCount(counts[key]) > 0);

const roundButtonClass = "w-8 h-8 flex items-center bg-gray-700 bg-opacity-50 rounded-full justify-center p-1";

/**
 * Строки ввода бутылей для страниц цеха.
 * @param {{ counts: {b12kol: string|number, b19kol: string|number}, onChange: (next) => void, limits?: {b12kol?: number, b19kol?: number} }} props
 * limits — «доступно к получению» у франчайзи; показывается, если передан.
 */
export default function DepartmentBottleInputs({ counts, onChange, limits }) {
    const setCount = (key, value) => onChange({ ...counts, [key]: value });

    return BOTTLE_ROWS.map(({ key, label }) => (
        <Li key={key}>
            <div className="flex items-center gap-x-2">
                <div>{label}</div>
                {limits && <div className="w-[60px]"><Info>{limits[key] ?? 0}</Info></div>}
                <button onClick={() => setCount(key, Math.max(toCount(counts[key]) - 1, 0))} className={roundButtonClass}>
                    <MinusIcon className="w-6 h-6 text-white" />
                </button>
                <div>
                    [{" "}
                    <input
                        size={13}
                        className="bg-black outline-none border-b border-white border-dashed text-sm lg:text-base w-[50px] text-center"
                        name={key}
                        value={counts[key]}
                        style={{ fontSize: "16px" }}
                        inputMode="numeric"
                        pattern="\d*"
                        onChange={(event) => setCount(key, event.target.value.replace(/\D/g, ""))}
                    />{" "}
                    ]
                </div>
                <button onClick={() => setCount(key, toCount(counts[key]) + 1)} className={`ml-3 ${roundButtonClass}`}>
                    <PlusIcon className="w-6 h-6 text-white" />
                </button>
                {limits && toCount(counts[key]) > (limits[key] ?? 0) && (
                    <span className="bg-red px-1">сверх лимита</span>
                )}
            </div>
        </Li>
    ));
}
