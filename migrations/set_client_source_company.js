/**
 * Проставляет Client.sourceCompany = "tibetskaya" всем клиентам, у которых поля ещё нет.
 * Mongoose подставляет значение по умолчанию только при чтении документа, а фильтры в базе
 * ({ sourceCompany: "tibetskaya" }) без этой миграции не найдут старых клиентов.
 *
 * Запуск:
 *   node migrations/set_client_source_company.js --dry-run   # только посчитать
 *   node migrations/set_client_source_company.js             # применить
 *
 * Повторный запуск безопасен: трогаются только документы без поля.
 */

import 'dotenv/config';
import mongoose from 'mongoose';
import { OWN_CLIENT_SOURCE } from '../Models/Client.js';

const MONGO_URL = process.env.MONGOURL;
const IS_DRY_RUN = process.argv.includes('--dry-run');
const MISSING_SOURCE_FILTER = { sourceCompany: { $exists: false } };

async function main() {
    if (!MONGO_URL) throw new Error('MONGOURL не задан');
    await mongoose.connect(MONGO_URL);
    const clients = mongoose.connection.db.collection('clients');

    const total = await clients.countDocuments(MISSING_SOURCE_FILTER);
    console.log(`Клиентов без sourceCompany: ${total}`);
    if (IS_DRY_RUN || total === 0) return;

    const { modifiedCount } = await clients.updateMany(MISSING_SOURCE_FILTER, {
        $set: { sourceCompany: OWN_CLIENT_SOURCE, sourceExternalId: null },
    });
    console.log(`Обновлено: ${modifiedCount}`);
}

main()
    .catch((error) => {
        console.error('Миграция не выполнена:', error);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
