import { Fragment } from "react";
import { MapContainer, Marker, Polyline, Popup, TileLayer } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { formatBottles, hasPoint, toLatLng } from "./planView";

const ALMATY_CENTER = [43.235, 76.9];
const OUTSIDE_PLAN_COLOR = "#6b7280";
const PIN_SIZE = 26;

/** content — только наши подписи (номер, буква): divIcon вставляет его как HTML */
const createPin = (content, color, radius = "50%") =>
    L.divIcon({
        className: "",
        html: `<div style="width:${PIN_SIZE}px;height:${PIN_SIZE}px;background:${color};color:white;border:2px solid white;border-radius:${radius};font-size:12px;font-weight:bold;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.5);">${content}</div>`,
        iconSize: [PIN_SIZE, PIN_SIZE],
        iconAnchor: [PIN_SIZE / 2, PIN_SIZE / 2],
    });

function OrderDetails({ order }) {
    return <>
        <strong>{order.client?.fullName || "Клиент не указан"}</strong><br />
        {order.address?.actual}<br />
        {formatBottles(order.products)}<br />
        {order.date?.time && <>Время: {order.date.time}<br /></>}
        {order.isUrgent && <>Срочный<br /></>}
        {order.comment && <>Комментарий: {order.comment}<br /></>}
    </>;
}

function RouteLayer({ route }) {
    return <Fragment>
        <Polyline positions={route.line} pathOptions={{ color: route.color, weight: 4, opacity: 0.8 }} />
        {hasPoint(route.startPoint) && <Marker position={toLatLng(route.startPoint)} icon={createPin("К", route.color, "4px")}>
            <Popup><strong>{route.courierName}</strong><br />Здесь курьер был, когда ИИ составил план</Popup>
        </Marker>}
        {route.stops.filter((stop) => hasPoint(stop.point)).map((stop) => (
            <Marker key={stop.key} position={toLatLng(stop.point)} icon={createPin(stop.number, route.color, stop.market ? "4px" : "50%")}>
                <Popup>
                    <strong>{stop.number}. {route.courierName}</strong><br />
                    {stop.order && <OrderDetails order={stop.order} />}
                    {stop.market && <>Аквамаркет: {stop.market.address}<br />Взять: {formatBottles(stop.take)}<br /></>}
                    {stop.choice && <>{stop.choice.label}<br /></>}
                    {stop.reason && <em>{stop.reason}</em>}
                </Popup>
            </Marker>
        ))}
    </Fragment>;
}

export default function PlanMap({ view, selectedCourierId }) {
    const routes = selectedCourierId ? view.routes.filter((route) => route.courierId === selectedCourierId) : view.routes;

    return (
        <MapContainer center={ALMATY_CENTER} zoom={12} style={{ height: "100%", width: "100%" }}>
            <TileLayer
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            />
            {!selectedCourierId && view.outsidePlan.filter(({ order }) => hasPoint(order.address?.point)).map(({ order, reason }) => (
                <Marker key={order._id} position={toLatLng(order.address.point)} icon={createPin("?", OUTSIDE_PLAN_COLOR)}>
                    <Popup><OrderDetails order={order} />Нет в плане{reason && `: ${reason}`}</Popup>
                </Marker>
            ))}
            {!selectedCourierId && view.idleCouriers.filter(({ point }) => hasPoint(point)).map((courier) => (
                <Marker key={courier._id} position={toLatLng(courier.point)} icon={createPin("К", OUTSIDE_PLAN_COLOR, "4px")}>
                    <Popup><strong>{courier.fullName}</strong><br />Нет маршрута в плане</Popup>
                </Marker>
            ))}
            {routes.map((route) => <RouteLayer key={route.courierId} route={route} />)}
        </MapContainer>
    );
}
