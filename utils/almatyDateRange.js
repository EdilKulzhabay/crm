const ALMATY_UTC_OFFSET = "+05:00";
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Превращает календарные дни Алматы (ГГГГ-ММ-ДД) в границы для запроса по Date-полю.
 * Без явного смещения даты парсились бы в часовом поясе сервера и захватывали чужие часы.
 * @param {unknown} startDay
 * @param {unknown} endDay
 * @returns {{ start: Date, end: Date } | null} null — даты не заданы, некорректны или идут в обратном порядке
 */
export function parseAlmatyDayRange(startDay, endDay) {
    if (!DAY_PATTERN.test(String(startDay)) || !DAY_PATTERN.test(String(endDay))) {
        return null;
    }
    const start = new Date(`${startDay}T00:00:00.000${ALMATY_UTC_OFFSET}`);
    const end = new Date(`${endDay}T23:59:59.999${ALMATY_UTC_OFFSET}`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
        return null;
    }
    return { start, end };
}

/** Начало периода по умолчанию для фильтра «Дата регистрации» в списке клиентов */
export const CLIENTS_DEFAULT_START_DAY = "2024-01-01";

/**
 * Период регистрации клиентов для списка и выгрузки CRM: дни Алматы, оба конца включительно.
 * Пустая или недописанная дата — значение по умолчанию: начало — CLIENTS_DEFAULT_START_DAY, конец — сейчас.
 * @param {unknown} startDay
 * @param {unknown} endDay
 * @param {Date} [now]
 * @returns {{ $gte: Date, $lte: Date }}
 */
export function clientsCreatedAtRange(startDay, endDay, now = new Date()) {
    const start = DAY_PATTERN.test(String(startDay)) ? startDay : CLIENTS_DEFAULT_START_DAY;
    const end = DAY_PATTERN.test(String(endDay))
        ? new Date(`${endDay}T23:59:59.999${ALMATY_UTC_OFFSET}`)
        : now;
    return { $gte: new Date(`${start}T00:00:00.000${ALMATY_UTC_OFFSET}`), $lte: end };
}
