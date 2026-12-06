import { parseAlmatyDayRange } from "./almatyDateRange.js";
import { BottleInputError, OPERATIONS, departmentTotalsGroup } from "./departmentBottles.js";
import { EMPTY_SHORTFALL_ACTION } from "./orderEmptyBottles.js";

/**
 * Единый отчёт по бутылям за период: по каждому франчайзи (операции с цехом, DepartmentHistory)
 * и по каждому его аквамаркету (AquaMarketHistory), плюс текущие остатки.
 * Здесь только чистые функции: фильтры/группировки для aggregate и сборка ответа.
 */

const MAX_REPORT_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Действия аквамаркета, которые попадают в отчёт */
const MARKET_ACTIONS = Object.freeze(["giving", "receiving", "pickup", "realized", "franchiseeFill", "fill", "franchiseeEmptyPickup", "franchiseeFullPickup", EMPTY_SHORTFALL_ACTION]);

/**
 * @param {unknown} startDate ГГГГ-ММ-ДД (Алматы)
 * @param {unknown} endDate ГГГГ-ММ-ДД (Алматы)
 * @returns {{ start: Date, end: Date }}
 */
export function parseReportRange(startDate, endDate) {
    const range = typeof startDate === "string" && typeof endDate === "string"
        ? parseAlmatyDayRange(startDate, endDate)
        : null;
    if (!range) throw new BottleInputError("Неверный период");
    if (range.end - range.start > MAX_REPORT_DAYS * DAY_MS) {
        throw new BottleInputError(`Период не может быть больше ${MAX_REPORT_DAYS} дней`);
    }
    return range;
}

const periodMatch = ({ start, end }) => ({ createdAt: { $gte: start, $lte: end } });

const isGiveOverLimit = { $and: [{ $eq: ["$operation", OPERATIONS.give] }, { $eq: ["$overLimit", true] }] };
const overLimitSum = (key) => ({ $sum: { $cond: [isGiveOverLimit, { $ifNull: [`$data.${key}`, 0] }, 0] } });

/** @param {{start: Date, end: Date}} range @param {unknown[]} franchiseeIds */
export function franchiseeReportPipeline(range, franchiseeIds) {
    return [
        { $match: { ...periodMatch(range), franchisee: { $in: franchiseeIds } } },
        {
            $group: {
                _id: "$franchisee",
                ...departmentTotalsGroup(),
                overLimitCount: { $sum: { $cond: [isGiveOverLimit, 1, 0] } },
                overLimitB12: overLimitSum("b12kol"),
                overLimitB19: overLimitSum("b19kol"),
            },
        },
    ];
}

const actionSum = (action, path) => ({
    $sum: { $cond: [{ $eq: ["$actionType", action] }, { $ifNull: [path, 0] }, 0] },
});

/** Поля вида givingFull12, givingEmpty19 … для каждого действия */
const marketGroupFields = () => Object.fromEntries(MARKET_ACTIONS.flatMap((action) => [
    [`${action}Full12`, actionSum(action, "$bottles.b12")],
    [`${action}Full19`, actionSum(action, "$bottles.b19")],
    [`${action}Empty12`, actionSum(action, "$emptyBottles.b12")],
    [`${action}Empty19`, actionSum(action, "$emptyBottles.b19")],
]));

/** @param {{start: Date, end: Date}} range @param {unknown[]} aquaMarketIds */
export function aquaMarketReportPipeline(range, aquaMarketIds) {
    return [
        { $match: { ...periodMatch(range), aquaMarket: { $in: aquaMarketIds }, actionType: { $in: [...MARKET_ACTIONS] } } },
        {
            $group: {
                _id: "$aquaMarket",
                ...marketGroupFields(),
                pickupAmount: actionSum("pickup", "$amount"),
                pickupCount: { $sum: { $cond: [{ $eq: ["$actionType", "pickup"] }, 1, 0] } },
            },
        },
    ];
}

const pair = (b12, b19) => ({ b12: b12 || 0, b19: b19 || 0 });
const ZERO_PAIR = Object.freeze(pair(0, 0));
const copyPair = (value) => pair(value?.b12, value?.b19);
const addPairs = (pairs) => pairs.reduce((acc, p) => pair(acc.b12 + p.b12, acc.b19 + p.b19), ZERO_PAIR);
const sumNumbers = (values) => values.reduce((sum, value) => sum + value, 0);
const rowsById = (rows) => new Map(rows.map((row) => [String(row._id), row]));

function franchiseePeriod(row = {}) {
    return {
        given: pair(row.totalGivenB12, row.totalGivenB19),
        received: pair(row.totalReceivedB12, row.totalReceivedB19),
        defect: pair(row.totalDefectB12, row.totalDefectB19),
        adjustment: pair(row.totalAdjustmentB12, row.totalAdjustmentB19),
        compensation: pair(row.totalCompensationB12, row.totalCompensationB19),
        overLimit: { count: row.overLimitCount || 0, bottles: pair(row.overLimitB12, row.overLimitB19) },
    };
}

/** Пустые курьер сдаёт и при обмене на выдаче, и при отдельном приёме; пополнение — франчайзи из приложения и админ из CRM */
function marketPeriod(row = {}) {
    const full = (action) => pair(row[`${action}Full12`], row[`${action}Full19`]);
    const empty = (action) => pair(row[`${action}Empty12`], row[`${action}Empty19`]);
    return {
        givenToCouriers: full("giving"),
        emptiesFromCouriers: addPairs([empty("giving"), empty("receiving")]),
        returnedFullByCouriers: full("receiving"),
        realized: full("realized"),
        pickup: { full: full("pickup"), empty: empty("pickup"), amount: row.pickupAmount || 0, count: row.pickupCount || 0 },
        filled: addPairs([full("franchiseeFill"), full("fill")]),
        emptiesTakenByFranchisee: full("franchiseeEmptyPickup"),
        fullTakenByFranchisee: full("franchiseeFullPickup"),
        // Клиенты вернули пустых меньше, чем получили полных (записано при закрытии заказа)
        emptyShortfall: full(EMPTY_SHORTFALL_ACTION),
    };
}

const MARKET_TOTAL_KEYS = Object.freeze(["givenToCouriers", "emptiesFromCouriers", "returnedFullByCouriers", "realized", "filled", "emptiesTakenByFranchisee", "fullTakenByFranchisee", "emptyShortfall"]);

function sumMarkets(markets) {
    const totals = Object.fromEntries(MARKET_TOTAL_KEYS.map((key) => [key, addPairs(markets.map((m) => m.period[key]))]));
    return {
        ...totals,
        pickupFull: addPairs(markets.map((m) => m.period.pickup.full)),
        pickupAmount: sumNumbers(markets.map((m) => m.period.pickup.amount)),
        currentFull: addPairs(markets.map((m) => m.current.full)),
        currentEmpty: addPairs(markets.map((m) => m.current.empty)),
    };
}

function buildMarketEntry(market, stats) {
    return {
        _id: market._id,
        address: market.address || market.userName || "",
        period: marketPeriod(stats),
        current: { full: copyPair(market.full), empty: copyPair(market.empty), realizedTotal: copyPair(market.realized) },
    };
}

function groupMarketsByFranchisee(aquaMarkets, marketStats) {
    const byFranchisee = new Map();
    for (const market of aquaMarkets) {
        const key = String(market.franchisee);
        const entry = buildMarketEntry(market, marketStats.get(String(market._id)));
        byFranchisee.set(key, [...(byFranchisee.get(key) ?? []), entry]);
    }
    return byFranchisee;
}

function buildTotals(franchisees) {
    const sumPairs = (pick) => addPairs(franchisees.map(pick));
    return {
        given: sumPairs((f) => f.period.given),
        received: sumPairs((f) => f.period.received),
        defect: sumPairs((f) => f.period.defect),
        adjustment: sumPairs((f) => f.period.adjustment),
        compensation: sumPairs((f) => f.period.compensation),
        emptyShortfall: sumPairs((f) => f.aquaMarketTotals.emptyShortfall),
        toCompensate: sumPairs((f) => f.current.toCompensate),
        overLimitCount: sumNumbers(franchisees.map((f) => f.period.overLimit.count)),
        realized: sumPairs((f) => f.aquaMarketTotals.realized),
        givenToCouriers: sumPairs((f) => f.aquaMarketTotals.givenToCouriers),
        pickupAmount: sumNumbers(franchisees.map((f) => f.aquaMarketTotals.pickupAmount)),
    };
}

/**
 * @param {{ franchisees: object[], aquaMarkets: object[], franchiseeRows: object[], marketRows: object[] }} data
 * franchisees/aquaMarkets — lean-документы User/AquaMarket, *Rows — результаты пайплайнов выше
 */
export function buildBottleReport({ franchisees, aquaMarkets, franchiseeRows, marketRows }) {
    const franchiseeStats = rowsById(franchiseeRows);
    const marketsByFranchisee = groupMarketsByFranchisee(aquaMarkets, rowsById(marketRows));

    const reportFranchisees = franchisees.map((franchisee) => {
        const markets = marketsByFranchisee.get(String(franchisee._id)) ?? [];
        return {
            _id: franchisee._id,
            fullName: franchisee.fullName || "",
            period: franchiseePeriod(franchiseeStats.get(String(franchisee._id))),
            current: {
                limit: pair(franchisee.b12kol, franchisee.b19kol),
                full: copyPair(franchisee.fullBottles),
                empty: copyPair(franchisee.emptyBottles),
                defective: copyPair(franchisee.defective),
                toCompensate: copyPair(franchisee.bottlesToCompensate),
            },
            aquaMarkets: markets,
            aquaMarketTotals: sumMarkets(markets),
        };
    });

    return { franchisees: reportFranchisees, totals: buildTotals(reportFranchisees) };
}
