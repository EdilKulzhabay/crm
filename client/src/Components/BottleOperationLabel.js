/** Подписи операций DepartmentHistory.operation (см. crm/utils/departmentBottles.js) */
const OPERATION_VIEW = {
    give: { label: "Отпущено", className: "bg-green-400" },
    receive: { label: "Принято", className: "bg-red" },
    defect: { label: "Брак", className: "bg-yellow-600" },
    adjustment: { label: "Корректировка", className: "bg-blue-600" },
    compensation: { label: "Возмещение", className: "bg-purple-600" },
};

/**
 * Тип операции, кто провёл, пометка «сверх лимита» и причина корректировки.
 * @param {{ item: { operation: string, overLimit?: boolean, comment?: string, department?: {fullName?: string}, author?: {fullName?: string} } }} props
 */
export default function BottleOperationLabel({ item }) {
    const view = OPERATION_VIEW[item?.operation] || { label: item?.operation || "—", className: "" };
    const performer = item?.department?.fullName || item?.author?.fullName || "";

    return (
        <>
            <span className={view.className}>{view.label}</span>
            {performer && `: ${performer}`}
            {item?.overLimit && <span className="bg-red px-1 ml-1">сверх лимита</span>}
            {item?.comment && <span className="text-gray-400 ml-1">({item.comment})</span>}
        </>
    );
}

/** Количество со знаком для корректировок: «+20» / «-5» */
export const formatBottleCount = (operation, value) =>
    operation === "adjustment" && value > 0 ? `+${value}` : String(value ?? 0);
