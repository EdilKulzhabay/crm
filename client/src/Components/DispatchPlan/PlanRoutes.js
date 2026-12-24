import clsx from "clsx";
import { formatBottles } from "./planView";

function Stop({ stop }) {
    return (
        <li className="py-1.5 border-t border-gray-700">
            <div>
                {stop.number}. {stop.market && `Аквамаркет: ${stop.market.address}, взять ${formatBottles(stop.take)}`}
                {stop.order && `${stop.order.address?.actual || "Без адреса"} (${formatBottles(stop.order.products)})`}
                {!stop.market && !stop.order && "Удалено из CRM"}
            </div>
            {stop.order?.date?.time && <div className="text-yellow-300">Время: {stop.order.date.time}</div>}
            {stop.order?.isUrgent && <div className="text-red">Срочный</div>}
            {stop.reason && <div className="text-gray-400">{stop.reason}</div>}
            {stop.choice && <div className={clsx({
                "text-gray-400": stop.choice.isMatch === null,
                "text-green-400": stop.choice.isMatch === true,
                "text-orange-400": stop.choice.isMatch === false,
            })}>{stop.choice.label}</div>}
        </li>
    );
}

export default function PlanRoutes({ view, selectedCourierId, onSelectCourier }) {
    const withReason = view.outsidePlan.filter(({ reason }) => reason);

    return (
        <div className="space-y-3 text-sm">
            {view.routes.map((route) => {
                const isSelected = route.courierId === selectedCourierId;
                return (
                    <section key={route.courierId} className="bg-gray-800 rounded-lg p-3" style={{ borderLeft: `6px solid ${route.color}` }}>
                        <button
                            type="button"
                            aria-pressed={isSelected}
                            className="w-full flex justify-between gap-x-3 text-left"
                            onClick={() => onSelectCourier(isSelected ? null : route.courierId)}
                        >
                            <span className="font-bold">{route.courierName}</span>
                            <span className="text-gray-400">{isSelected ? "Показать всех" : "Только этот"}</span>
                        </button>
                        {route.reason && <p className="text-gray-300 my-1">{route.reason}</p>}
                        <ol>{route.stops.map((stop) => <Stop key={stop.key} stop={stop} />)}</ol>
                    </section>
                );
            })}
            {withReason.length > 0 && <section className="bg-gray-800 rounded-lg p-3">
                <div className="font-bold">ИИ не распределил</div>
                <ul>{withReason.map(({ order, reason }) => (
                    <li key={order._id} className="py-1.5 border-t border-gray-700">
                        {order.address?.actual || "Без адреса"}
                        <div className="text-gray-400">{reason}</div>
                    </li>
                ))}</ul>
            </section>}
        </div>
    );
}
