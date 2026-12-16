import { FRANCHISEE_ROLE } from "./departmentBottleLedger.js";

/** CRM показывает франчайзи со статусом не "active" как «Заблокирован» (блокировка ставит "inActive"). */
export const ACTIVE_FRANCHISEE_STATUS = "active";

// Фильтры — функции: Mongoose при приведении типов может менять переданный объект, общий объект делить нельзя.

/** Фильтр User для списков CRM: только франчайзи, которые не заблокированы. */
export const activeFranchiseeFilter = () => ({ role: FRANCHISEE_ROLE, status: ACTIVE_FRANCHISEE_STATUS });

/** Фильтр User для списков, где есть и другие роли: скрывает только заблокированных франчайзи. */
export const notBlockedFranchiseeFilter = () => ({
    $or: [{ role: { $ne: FRANCHISEE_ROLE } }, { status: ACTIVE_FRANCHISEE_STATUS }],
});

/**
 * Фильтр списка франчайзи: заблокированные — только по явному запросу (includeBlocked),
 * его шлёт лишь страница «Управление франчайзи», чтобы их можно было разблокировать.
 */
export function franchiseeListFilter(includeBlocked) {
    const wantsBlocked = includeBlocked === true || includeBlocked === "1" || includeBlocked === "true";
    return wantsBlocked ? { role: FRANCHISEE_ROLE } : activeFranchiseeFilter();
}
