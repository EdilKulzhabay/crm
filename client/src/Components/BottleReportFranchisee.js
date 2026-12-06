import { useState } from "react";
import Li from "./Li";
import Div from "./Div";
import Info from "./Info";
import MyButton from "./MyButton";

/** {b12, b19} → "12,5 л / 18,9 л" */
export const formatPair = (pair) => `${pair?.b12 ?? 0} / ${pair?.b19 ?? 0}`;

const Row = ({ label, pair, isWarning = false }) => (
    <Li>
        {label}: <Info>{formatPair(pair)}</Info>
        {isWarning && <span className="bg-red px-1 ml-1">минус</span>}
    </Li>
);

function AquaMarketBlock({ market }) {
    const { period, current } = market;
    return (
        <div className="ml-4">
            <Div>Аквамаркет: {market.address || "без адреса"}</Div>
            <Row label="Курьерам отдано полных" pair={period.givenToCouriers} />
            <Row label="От курьеров принято пустых" pair={period.emptiesFromCouriers} />
            <Row label="Курьеры вернули полных" pair={period.returnedFullByCouriers} />
            <Row label="Реализовано курьерами" pair={period.realized} />
            <Li>
                Самовывоз: <Info>{formatPair(period.pickup.full)}</Info> полных, <Info>{formatPair(period.pickup.empty)}</Info> пустых,
                {" "}<Info>{period.pickup.count}</Info> раз на <Info>{period.pickup.amount.toLocaleString("ru-RU")} ₸</Info>
            </Li>
            <Row label="Пополнено" pair={period.filled} />
            <Row label="Франчайзи забрал пустых" pair={period.emptiesTakenByFranchisee} />
            <Row label="Франчайзи забрал полных" pair={period.fullTakenByFranchisee} />
            <Row label="Клиенты не вернули пустых" pair={period.emptyShortfall} />
            <Li>
                Сейчас: полных <Info>{formatPair(current.full)}</Info>, пустых <Info>{formatPair(current.empty)}</Info>,
                {" "}реализовано всего <Info>{formatPair(current.realizedTotal)}</Info>
            </Li>
        </div>
    );
}

/** Отчёт по одному франчайзи: операции с цехом за период, остатки и аквамаркеты (раскрываются по кнопке) */
export default function BottleReportFranchisee({ franchisee }) {
    const [isExpanded, setIsExpanded] = useState(false);
    const { period, current, aquaMarkets, aquaMarketTotals } = franchisee;
    const hasOverLimit = period.overLimit.count > 0;
    const isLimitNegative = current.limit.b12 < 0 || current.limit.b19 < 0;

    return (
        <div className="mb-4">
            <Div>{franchisee.fullName}</Div>
            <Row label="Отпущено цехом" pair={period.given} />
            <Row label="Принято цехом (пустые)" pair={period.received} />
            <Row label="Брак" pair={period.defect} />
            <Row label="Корректировки лимита" pair={period.adjustment} />
            <Row label="Возмещено" pair={period.compensation} />
            {hasOverLimit && (
                <Li>
                    <span className="bg-red px-1">Сверх лимита</span>: <Info>{period.overLimit.count}</Info> выдач,
                    {" "}<Info>{formatPair(period.overLimit.bottles)}</Info> шт
                </Li>
            )}
            <Row label="Реализовано курьерами" pair={aquaMarketTotals.realized} />
            <Row label="Клиенты не вернули пустых" pair={aquaMarketTotals.emptyShortfall} />
            <Row label="К возмещению сейчас" pair={current.toCompensate} />
            <Row label="Доступно к получению сейчас" pair={current.limit} isWarning={isLimitNegative} />
            <Li>
                На руках: полных <Info>{formatPair(current.full)}</Info>, пустых <Info>{formatPair(current.empty)}</Info>,
                {" "}брак всего <Info>{formatPair(current.defective)}</Info>
            </Li>
            {aquaMarkets.length > 0 && (
                <>
                    <Li>
                        В аквамаркетах ({aquaMarkets.length}): полных <Info>{formatPair(aquaMarketTotals.currentFull)}</Info>,
                        {" "}пустых <Info>{formatPair(aquaMarketTotals.currentEmpty)}</Info>
                    </Li>
                    <Div>
                        <MyButton click={() => setIsExpanded((value) => !value)}>
                            {isExpanded ? "Скрыть аквамаркеты" : "Показать аквамаркеты"}
                        </MyButton>
                    </Div>
                    {isExpanded && aquaMarkets.map((market) => <AquaMarketBlock key={market._id} market={market} />)}
                </>
            )}
        </div>
    );
}
