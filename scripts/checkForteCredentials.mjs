/**
 * Проверка логина/пароля Forte e-commerce без создания заказа и без вывода секретов.
 * Запуск из папки crm (там же, где лежит .env):  node scripts/checkForteCredentials.mjs
 *
 * Делает один безопасный запрос чтения GET {FORTE_API_URL}/order/1?password=x:
 *  - InvalidLogin  → банк не принимает логин/пароль из этого .env;
 *  - любой другой ответ (заказ не найден и т.п.) → логин/пароль верные.
 */
import fs from "node:fs";
import path from "node:path";

const ENV_PATH = path.resolve(".env");
const KEYS = ["FORTE_API_URL", "FORTE_LOGIN", "FORTE_PASSWORD"];

const preset = KEYS.filter((key) => process.env[key] !== undefined);
await import("dotenv/config");

console.log(".env:", ENV_PATH, fs.existsSync(ENV_PATH) ? "найден" : "НЕ НАЙДЕН");
if (preset.length) {
    console.log("ВНИМАНИЕ: уже заданы в окружении до .env (dotenv их не перезапишет):", preset.join(", "));
}

const rawLines = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, "utf8").split(/\r?\n/) : [];
for (const key of ["FORTE_LOGIN", "FORTE_PASSWORD"]) {
    const lines = rawLines.filter((line) => line.trimStart().startsWith(`${key}=`));
    const raw = lines.at(-1)?.slice(lines.at(-1).indexOf("=") + 1) ?? "";
    const parsed = process.env[key] || "";
    console.log(`${key}: строк в .env ${lines.length}, длина в файле ${raw.length}, прочитано ${parsed.length}` +
        (raw.includes("#") && !/^["'`]/.test(raw.trim()) ? " — ЕСТЬ # БЕЗ КАВЫЧЕК, значение обрезано" : "") +
        (/^\s|\s$/.test(raw) ? " — пробелы по краям" : "") +
        (/^["'`].*["'`]$/.test(raw.trim()) ? " — в кавычках" : ""));
}

const apiUrl = (process.env.FORTE_API_URL || "").trim().replace(/\/+$/, "");
const login = (process.env.FORTE_LOGIN || "").trim();
const password = (process.env.FORTE_PASSWORD || "").trim();
console.log("FORTE_API_URL:", apiUrl || "НЕ ЗАДАН", "| логин начинается с:", login.split("/")[0] + "/");
if (!apiUrl || !login || !password) process.exit(1);

const auth = Buffer.from(`${login}:${password}`).toString("base64");
try {
    const res = await fetch(`${apiUrl}/order/1?password=x`, {
        headers: { Authorization: `Basic ${auth}` },
        signal: AbortSignal.timeout(20000),
    });
    const data = await res.json().catch(() => ({}));
    const code = data.errorCode || "—";
    console.log(`Ответ банка: HTTP ${res.status}, errorCode ${code}`);
    if (code === "InvalidLogin") {
        console.log("ИТОГ: банк НЕ принимает логин/пароль из этого .env");
    } else if (res.status === 404 || code === "ServiceError") {
        // Банк не дошёл до проверки логина — по такому ответу ничего сказать нельзя
        console.log("ИТОГ: проверить логин этим запросом не удалось — проверьте оплатой на 100 ₸ в приложении");
    } else {
        console.log("ИТОГ: логин/пароль приняты (ошибка про заказ — это нормально)");
    }
} catch (error) {
    console.log("Банк недоступен с этого сервера:", error?.message || error);
}
