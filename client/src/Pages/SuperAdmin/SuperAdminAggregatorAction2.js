import { useEffect, useMemo, useState } from "react";
import api from "../../api";
import Container from "../../Components/Container";
import Div from "../../Components/Div";
import PlanMap from "../../Components/DispatchPlan/PlanMap";
import PlanRoutes from "../../Components/DispatchPlan/PlanRoutes";
import { buildPlanView, formatTime } from "../../Components/DispatchPlan/planView";
import useFetchUserData from "../../customHooks/useFetchUserData";

const REFRESH_INTERVAL_MS = 30 * 1000;
const LATEST_PLAN = "";

/**
 * План ИИ-диспетчера, только просмотр: ничего не назначает.
 * Открывается только по адресу /aggregatorAction2 — ссылок на страницу в CRM намеренно нет.
 */
export default function SuperAdminAggregatorAction2() {
    const userData = useFetchUserData();
    const isSuperAdmin = userData?.role === "superAdmin";
    const [planId, setPlanId] = useState(LATEST_PLAN);
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [selectedCourierId, setSelectedCourierId] = useState(null);

    useEffect(() => {
        // Без роли не запрашиваем: на 403 api.js выбросил бы франчайзи из аккаунта
        if (!isSuperAdmin) return undefined;

        const controller = new AbortController();
        const load = async () => {
            try {
                const response = await api.get("/dispatchPlan", {
                    params: planId ? { planId } : {},
                    signal: controller.signal,
                });
                setData(response.data);
                setError("");
            } catch (loadError) {
                if (controller.signal.aborted) return;
                console.error(loadError);
                setError("Не удалось обновить план. Повторим автоматически.");
            }
        };
        load();
        const timer = setInterval(load, REFRESH_INTERVAL_MS);
        return () => {
            clearInterval(timer);
            controller.abort();
        };
    }, [isSuperAdmin, planId]);

    const view = useMemo(() => (data ? buildPlanView(data) : null), [data]);
    const plan = data?.plan;

    const handlePlanChange = (event) => {
        setPlanId(event.target.value);
        setSelectedCourierId(null);
    };

    return <Container role={userData?.role}>
        <Div>План ИИ-диспетчера (только просмотр)</Div>
        <Div />
        {userData && !isSuperAdmin && <Div>Страница доступна только суперадмину</Div>}
        {error && <div role="alert" className="my-2 text-red">{error}</div>}
        {isSuperAdmin && !data && !error && <Div>Загрузка...</Div>}

        {view && <>
            <div className="my-3 p-4 bg-gray-800 rounded-lg space-y-2 text-sm">
                <div className="flex flex-wrap items-center gap-3">
                    <label htmlFor="dispatch-plan">План:</label>
                    <select id="dispatch-plan" className="bg-black border border-gray-600 rounded px-2 py-1" value={planId} onChange={handlePlanChange}>
                        <option value={LATEST_PLAN}>Последний за сегодня</option>
                        {data.history.map((item) => <option key={item._id} value={item._id}>{formatTime(item.createdAt)}</option>)}
                    </select>
                    {plan && <span>Составлен в {formatTime(plan.createdAt)}{plan.agentModel && `, ${plan.agentModel}`}</span>}
                </div>
                {!plan && <p>Сегодня плана ещё нет. Напишите Codex на Mac mini: «Распредели заказы». На карте серым — недоставленные заказы и курьеры на линии.</p>}
                {plan?.summary && <p>{plan.summary}</p>}
                {plan && <p>
                    Совпало с диспетчером: {view.comparison.matched} из {view.comparison.decided} назначенных. Предлагает передать другому курьеру: {view.comparison.transfers}. Вне плана: {view.outsidePlan.length}
                </p>}
                {plan?.warnings.length > 0 && <div className="text-orange-400">
                    Ошибки в плане ИИ:
                    <ul className="list-disc pl-5">{plan.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
                </div>}
            </div>
            <div className="flex flex-col lg:flex-row gap-4 pb-20">
                <div className="relative z-0 h-[60vh] lg:h-[75vh] lg:flex-1 rounded-lg overflow-hidden">
                    <PlanMap view={view} selectedCourierId={selectedCourierId} />
                </div>
                <div className="lg:w-96 lg:h-[75vh] lg:overflow-y-auto">
                    <PlanRoutes view={view} selectedCourierId={selectedCourierId} onSelectCourier={setSelectedCourierId} />
                </div>
            </div>
        </>}
    </Container>;
}
