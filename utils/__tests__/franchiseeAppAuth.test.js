import { describe, test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import {
    APP_AUTH_CODES,
    AppAuthError,
    authenticateAppRequest,
    signAppToken,
    toAuthErrorResponse,
} from "../franchiseeAppAuth.js";

const SECRET = "test-secret";

const bearer = (token) => ({ headers: { authorization: `Bearer ${token}` } });

const accounts = {
    fr1: { _id: "fr1", role: "admin", status: "active" },
    blocked: { _id: "blocked", role: "admin", status: "inActive" },
    sa: { _id: "sa", role: "superAdmin", status: "active" },
    am1: { _id: "am1", userName: "market" },
};
const findAccount = async (id) => accounts[id] || null;

const franchiseeRules = { findAccount, secret: SECRET, requireRole: "admin", requireActive: true };
const aquaMarketRules = { findAccount, secret: SECRET };

async function rejectsWith(promise, statusCode, code) {
    await assert.rejects(promise, (error) => {
        assert.ok(error instanceof AppAuthError);
        assert.equal(error.statusCode, statusCode);
        assert.equal(error.code, code);
        return true;
    });
}

describe("authenticateAppRequest", () => {
    test("returns the franchisee for a valid token", async () => {
        const token = signAppToken("fr1", SECRET);
        const account = await authenticateAppRequest(bearer(token), franchiseeRules);
        assert.equal(account._id, "fr1");
    });

    test("401 TOKEN_MISSING without a token", async () => {
        await rejectsWith(authenticateAppRequest({ headers: {} }, franchiseeRules), 401, APP_AUTH_CODES.missing);
    });

    test("401 TOKEN_EXPIRED for an expired token", async () => {
        const token = jwt.sign({ _id: "fr1", exp: Math.floor(Date.now() / 1000) - 10 }, SECRET);
        await rejectsWith(authenticateAppRequest(bearer(token), franchiseeRules), 401, APP_AUTH_CODES.expired);
    });

    test("401 TOKEN_INVALID for a token signed with another key", async () => {
        const token = jwt.sign({ _id: "fr1" }, "other");
        await rejectsWith(authenticateAppRequest(bearer(token), franchiseeRules), 401, APP_AUTH_CODES.invalid);
    });

    test("401 USER_NOT_FOUND for a deleted account", async () => {
        const token = signAppToken("gone", SECRET);
        await rejectsWith(authenticateAppRequest(bearer(token), franchiseeRules), 401, APP_AUTH_CODES.notFound);
    });

    test("403 ACCOUNT_BLOCKED for an inactive franchisee", async () => {
        const token = signAppToken("blocked", SECRET);
        await rejectsWith(authenticateAppRequest(bearer(token), franchiseeRules), 403, APP_AUTH_CODES.blocked);
    });

    test("403 WRONG_ROLE for a CRM user who is not a franchisee", async () => {
        const token = signAppToken("sa", SECRET);
        await rejectsWith(authenticateAppRequest(bearer(token), franchiseeRules), 403, APP_AUTH_CODES.wrongRole);
    });

    test("aquamarket has no role or status checks", async () => {
        const token = signAppToken("am1", SECRET);
        const account = await authenticateAppRequest(bearer(token), aquaMarketRules);
        assert.equal(account._id, "am1");
    });

    test("propagates database failures as non-auth errors", async () => {
        const token = signAppToken("fr1", SECRET);
        const failing = { ...franchiseeRules, findAccount: async () => { throw new Error("db down"); } };
        await assert.rejects(authenticateAppRequest(bearer(token), failing), (error) => !(error instanceof AppAuthError));
    });
});

describe("signAppToken", () => {
    test("token lives 90 days", () => {
        const { exp, iat } = jwt.decode(signAppToken("fr1", SECRET));
        assert.equal(exp - iat, 90 * 24 * 60 * 60);
    });
});

describe("toAuthErrorResponse", () => {
    test("auth errors keep their status, code and message", () => {
        const response = toAuthErrorResponse(new AppAuthError(403, APP_AUTH_CODES.blocked, "Аккаунт заблокирован"));
        assert.deepEqual(response, {
            status: 403,
            body: { success: false, code: "ACCOUNT_BLOCKED", message: "Аккаунт заблокирован" },
        });
    });

    test("errors with statusCode keep their message", () => {
        const error = Object.assign(new Error("Недостаточно бутылей"), { statusCode: 400 });
        assert.deepEqual(toAuthErrorResponse(error), { status: 400, body: { success: false, message: "Недостаточно бутылей" } });
    });

    test("unexpected errors hide internal details", () => {
        assert.deepEqual(toAuthErrorResponse(new Error("E11000 duplicate key")), {
            status: 500,
            body: { success: false, message: "Что-то пошло не так" },
        });
    });
});
