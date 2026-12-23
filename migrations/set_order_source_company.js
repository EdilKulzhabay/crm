/**
 * Проставляет Order.sourceCompany = "vodoley" уже существующим заказам клиентов Vodoley
 * (Client.sourceCompany === "vodoley") с датой доставки (date.d) в декабре 2026.
 * Заказы за другие месяцы не трогаются. Остальные старые заказы не трогаются: без поля
 * заказ считается нашим (Mongoose подставляет "tibetskaya" при чтении).
 *
 * Запуск:
 *   node migrations/set_order_source_company.js --dry-run   # только посчитать
 *   node migrations/set_order_source_company.js             # применить
 *
 * Повторный запуск безопасен: трогаются только заказы, где источник ещё не "vodoley".
 */

import 'dotenv/config';
import mongoose from 'mongoose';
import { VODOLEY_SOURCE } from '../utils/vodoleyClientsToCrm.js';

const MONGO_URL = process.env.MONGOURL;
const IS_DRY_RUN = process.argv.includes('--dry-run');
/** Период по дате доставки заказа; date.d — строка ГГГГ-ММ-ДД */
const PERIOD_START = '2026-12-01';
const PERIOD_END = '2026-12-31';

async function main() {
    if (!MONGO_URL) throw new Error('MONGOURL не задан');
    await mongoose.connect(MONGO_URL);
    const { db } = mongoose.connection;

    const clientIds = await db.collection('clients').distinct('_id', { sourceCompany: VODOLEY_SOURCE });
    console.log(`Клиентов Vodoley: ${clientIds.length}`);
    if (clientIds.length === 0) return;

    const filter = {
        client: { $in: clientIds },
        'date.d': { $gte: PERIOD_START, $lte: PERIOD_END },
        sourceCompany: { $ne: VODOLEY_SOURCE },
    };
    const total = await db.collection('orders').countDocuments(filter);
    console.log(`Заказов клиентов Vodoley за ${PERIOD_START} — ${PERIOD_END} без источника "${VODOLEY_SOURCE}": ${total}`);
    if (IS_DRY_RUN || total === 0) return;

    const { modifiedCount } = await db.collection('orders').updateMany(filter, {
        $set: { sourceCompany: VODOLEY_SOURCE },
    });
    console.log(`Обновлено: ${modifiedCount}`);
}

main()
    .catch((error) => {
        console.error('Миграция не выполнена:', error);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
