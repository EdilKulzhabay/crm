import { useCallback, useState } from "react";
import Li from "../Li";

/** Строка статуса для блоков «чьи бутыли» на страницах без общего снекбара */
export function useOwnershipNotice() {
    const [notice, setNotice] = useState(null);
    const showNotice = useCallback((status, text) => setNotice({ status, text }), []);
    return { notice, showNotice };
}

export default function OwnershipNotice({ notice }) {
    if (!notice) return null;
    const className = notice.status === "success" ? "text-green-400" : "text-red";
    return <Li><span className={className}>{notice.text}</span></Li>;
}
