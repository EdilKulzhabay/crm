import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createRequireDepartmentAccess } from "../requireDepartmentAccess.js";

function runMiddleware(middleware, req) {
    return new Promise((resolve) => {
        const res = {
            statusCode: 200,
            status(code) {
                this.statusCode = code;
                return this;
            },
            json(body) {
                resolve({ passed: false, statusCode: this.statusCode, body });
            },
        };
        middleware(req, res, () => resolve({ passed: true, req }));
    });
}

const deps = {
    findDepartment: async (id) => ({ d1: { _id: "d1", status: "active", receiving: true }, d2: { _id: "d2", status: "inActive" } })[id] || null,
    findUserRole: async (id) => ({ sa: "superAdmin", fr: "admin" })[id],
};

describe("createRequireDepartmentAccess", () => {
    test("lets an active department through and attaches it to the request", async () => {
        const result = await runMiddleware(createRequireDepartmentAccess(deps), { userType: "department", userId: "d1" });

        assert.equal(result.passed, true);
        assert.equal(result.req.department.receiving, true);
    });

    test("blocks an inactive department", async () => {
        const result = await runMiddleware(createRequireDepartmentAccess(deps), { userType: "department", userId: "d2" });

        assert.equal(result.statusCode, 403);
    });

    test("blocks CRM users unless superadmin is allowed", async () => {
        const departmentOnly = await runMiddleware(createRequireDepartmentAccess(deps), { userType: "user", userId: "sa" });
        const withSuperAdmin = await runMiddleware(createRequireDepartmentAccess({ ...deps, allowSuperAdmin: true }), { userType: "user", userId: "sa" });

        assert.equal(departmentOnly.statusCode, 403);
        assert.equal(withSuperAdmin.passed, true);
    });

    test("never lets a franchisee through, even when superadmin is allowed", async () => {
        const result = await runMiddleware(createRequireDepartmentAccess({ ...deps, allowSuperAdmin: true }), { userType: "user", userId: "fr" });

        assert.equal(result.statusCode, 403);
    });

    test("answers 500 when the lookup fails", async () => {
        const failing = { ...deps, findDepartment: async () => { throw new Error("db down"); } };
        const result = await runMiddleware(createRequireDepartmentAccess(failing), { userType: "department", userId: "d1" });

        assert.equal(result.statusCode, 500);
    });
});
