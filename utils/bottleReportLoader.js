import User from "../Models/User.js";
import AquaMarket from "../Models/AquaMarket.js";
import DepartmentHistory from "../Models/DepartmentHistory.js";
import AquaMarketHistory from "../Models/AquaMarketHistory.js";
import { FRANCHISEE_ROLE } from "./departmentBottleLedger.js";
import { activeFranchiseeFilter } from "./franchiseeFilter.js";
import { aquaMarketReportPipeline, buildBottleReport, franchiseeReportPipeline } from "./bottleReport.js";

const FRANCHISEE_FIELDS = "_id fullName b12kol b19kol fullBottles emptyBottles defective bottlesToCompensate";
const AQUA_MARKET_FIELDS = "_id franchisee address userName full empty realized";

/**
 * Загружает данные и собирает отчёт по бутылям (utils/bottleReport.js).
 * @param {{ range: {start: Date, end: Date}, franchiseeId?: unknown }} params
 *   franchiseeId — только один франчайзи (приложение франчайзи); без него — все незаблокированные франчайзи (CRM)
 */
export async function loadBottleReport({ range, franchiseeId = null }) {
    const franchiseeFilter = franchiseeId ? { _id: franchiseeId, role: FRANCHISEE_ROLE } : activeFranchiseeFilter();
    const franchisees = await User.find(franchiseeFilter).select(FRANCHISEE_FIELDS).sort({ fullName: 1 }).lean();
    const franchiseeIds = franchisees.map(({ _id }) => _id);
    if (franchiseeIds.length === 0) return buildBottleReport({ franchisees, aquaMarkets: [], franchiseeRows: [], marketRows: [] });

    const aquaMarkets = await AquaMarket.find({ franchisee: { $in: franchiseeIds } }).select(AQUA_MARKET_FIELDS).lean();
    const [franchiseeRows, marketRows] = await Promise.all([
        DepartmentHistory.aggregate(franchiseeReportPipeline(range, franchiseeIds)),
        aquaMarkets.length === 0 ? [] : AquaMarketHistory.aggregate(aquaMarketReportPipeline(range, aquaMarkets.map(({ _id }) => _id))),
    ]);

    return buildBottleReport({ franchisees, aquaMarkets, franchiseeRows, marketRows });
}
