import { haversineDistanceMeters } from "./geoDistance.js";

/** Завершить заказ курьер может не дальше этого расстояния от адреса, м */
export const ORDER_COMPLETION_RADIUS_M = 150;

export const COURIER_LOCATION_REFUSAL = Object.freeze({
    required: "LOCATION_REQUIRED",
    inaccurate: "LOCATION_INACCURATE",
    tooFar: "TOO_FAR_FROM_ORDER",
    appOutdated: "APP_UPDATE_REQUIRED",
});

/**
 * Требовать ли геолокацию от старых версий приложения, которые её не присылают.
 * Включается (`COURIER_LOCATION_REQUIRED=true`), когда все курьеры обновятся.
 */
export const isCourierLocationRequired = () => process.env.COURIER_LOCATION_REQUIRED === "true";

const isCoordinate = (value) => typeof value === "number" && Number.isFinite(value);
const hasPoint = (point) => isCoordinate(point?.lat) && isCoordinate(point?.lon);

/**
 * Находится ли курьер у адреса заказа. Новое приложение всегда присылает location
 * (null — геолокация недоступна), старое — не присылает поле совсем.
 * @param {{
 *   orderPoint?: { lat?: number | null, lon?: number | null } | null,
 *   location?: { lat: number, lon: number, accuracy?: number | null } | null,
 *   isLocationRequired: boolean,
 * }} params
 * @returns {null | { code: string, message: string, distance?: number }} null — завершать можно
 */
export function checkCourierAtOrder({ orderPoint, location, isLocationRequired }) {
    // У заказа нет координат — сравнивать не с чем, доставку не блокируем
    if (!hasPoint(orderPoint)) return null;

    if (location === undefined) {
        if (!isLocationRequired) return null;
        return {
            code: COURIER_LOCATION_REFUSAL.appOutdated,
            message: "Обновите приложение, чтобы завершать заказы",
        };
    }
    if (!hasPoint(location)) {
        return {
            code: COURIER_LOCATION_REFUSAL.required,
            message: "Включите геолокацию, чтобы завершить заказ",
        };
    }

    const distance = Math.round(
        haversineDistanceMeters(location.lat, location.lon, orderPoint.lat, orderPoint.lon)
    );
    if (distance <= ORDER_COMPLETION_RADIUS_M) return null;

    // Погрешность больше радиуса (например, выключена «Точная геолокация») — расстоянию верить нельзя
    if (isCoordinate(location.accuracy) && location.accuracy > ORDER_COMPLETION_RADIUS_M) {
        return {
            code: COURIER_LOCATION_REFUSAL.inaccurate,
            message: "Не удалось точно определить, где вы находитесь. Включите точную геолокацию, выйдите на открытое место и попробуйте снова",
            distance,
        };
    }
    return {
        code: COURIER_LOCATION_REFUSAL.tooFar,
        message: `Завершить заказ можно только возле адреса — не дальше ${ORDER_COMPLETION_RADIUS_M} м. Сейчас до него ${distance} м. Если вы на месте, попросите диспетчера проверить координаты заказа`,
        distance,
    };
}
