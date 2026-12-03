/**
 * Объединяет поля бутылей франчайзи:
 *   users:               b121kol → b12kol, b191kol + b197kol → b19kol
 *   departmenthistories: data.b121kol → data.b12kol, data.b191kol + data.b197kol → data.b19kol
 * Значение 9999 у 12,5 л (старый признак «франчайзи не берёт 12,5 л») становится 0.
 *   departmenthistories: type (true — приём, иначе выдача) → operation: "receive" | "give"
 *
 * Перед запуском — бэкап:
 *   mongodump --uri="$MONGOURL" --collection=users --collection=departmenthistories --out=backup-before-bottle-merge
 *
 * Запуск:
 *   node migrations/merge_bottle_limit_fields.js --dry-run   # только посчитать
 *   node migrations/merge_bottle_limit_fields.js             # применить
 *
 * Повторный запуск безопасен: обрабатываются только документы, где остались старые поля,
 * и старые поля удаляются тем же обновлением. Если новый код уже успел записать b12kol/b19kol,
 * старые значения прибавляются к ним, а не затирают.
 */

import 'dotenv/config';
import mongoose from 'mongoose';

const MONGO_URL = process.env.MONGOURL;
const IS_DRY_RUN = process.argv.includes('--dry-run');
const LEGACY_NO_12L_MARKER = 9999;

/** Пайплайн обновления: prefix — '' для users, 'data.' для departmenthistories */
export function buildMergePipeline(prefix) {
    const field = (name) => `$${prefix}${name}`;
    const legacy12 = {
        $cond: [{ $eq: [field('b121kol'), LEGACY_NO_12L_MARKER] }, 0, { $ifNull: [field('b121kol'), 0] }],
    };
    return [
        {
            $set: {
                [`${prefix}b12kol`]: { $add: [{ $ifNull: [field('b12kol'), 0] }, legacy12] },
                [`${prefix}b19kol`]: {
                    $add: [
                        { $ifNull: [field('b19kol'), 0] },
                        { $ifNull: [field('b191kol'), 0] },
                        { $ifNull: [field('b197kol'), 0] },
                    ],
                },
            },
        },
        { $unset: [`${prefix}b121kol`, `${prefix}b191kol`, `${prefix}b197kol`] },
    ];
}

export function legacyFilter(prefix) {
    return {
        $or: ['b121kol', 'b191kol', 'b197kol'].map((name) => ({ [`${prefix}${name}`]: { $exists: true } })),
    };
}

async function migrateCollection(db, collectionName, prefix) {
    const collection = db.collection(collectionName);
    const filter = legacyFilter(prefix);
    const total = await collection.countDocuments(filter);
    const noTwelve = await collection.countDocuments({ [`${prefix}b121kol`]: LEGACY_NO_12L_MARKER });

    console.log(`${collectionName}: со старыми полями ${total}, из них b121kol = ${LEGACY_NO_12L_MARKER}: ${noTwelve}`);
    if (IS_DRY_RUN || total === 0) return;

    const result = await collection.updateMany(filter, buildMergePipeline(prefix));
    console.log(`${collectionName}: обновлено ${result.modifiedCount}`);
}

/** DepartmentHistory.type (true — приём, false/нет — выдача) → operation: "receive" | "give" */
export const HISTORY_OPERATION_FILTER = { operation: { $exists: false } };
export const HISTORY_OPERATION_PIPELINE = [
    { $set: { operation: { $cond: [{ $eq: ['$type', true] }, 'receive', 'give'] } } },
    { $unset: ['type'] },
];

async function migrateHistoryOperation(db) {
    const collection = db.collection('departmenthistories');
    const total = await collection.countDocuments(HISTORY_OPERATION_FILTER);
    const receiving = await collection.countDocuments({ ...HISTORY_OPERATION_FILTER, type: true });

    console.log(`departmenthistories: без operation ${total} (приём ${receiving}, выдача ${total - receiving})`);
    if (IS_DRY_RUN || total === 0) return;

    const result = await collection.updateMany(HISTORY_OPERATION_FILTER, HISTORY_OPERATION_PIPELINE);
    console.log(`departmenthistories: operation проставлен у ${result.modifiedCount}`);
}

async function migrate() {
    if (!MONGO_URL) {
        console.error('❌ MONGOURL не задан в .env');
        process.exit(1);
    }
    await mongoose.connect(MONGO_URL);
    try {
        const { db } = mongoose.connection;
        console.log(IS_DRY_RUN ? 'ℹ️ Пробный запуск — ничего не меняется' : '▶️ Применяю миграцию');
        await migrateCollection(db, 'users', '');
        await migrateCollection(db, 'departmenthistories', 'data.');
        await migrateHistoryOperation(db);
        console.log('✅ Готово');
    } finally {
        await mongoose.disconnect();
    }
}

const isDirectRun = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isDirectRun) {
    migrate().catch((error) => {
        console.error('❌ Миграция не выполнена:', error);
        process.exit(1);
    });
}
