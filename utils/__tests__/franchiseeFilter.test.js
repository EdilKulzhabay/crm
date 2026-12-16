import { test } from "node:test";
import assert from "node:assert/strict";
import { activeFranchiseeFilter, franchiseeListFilter, notBlockedFranchiseeFilter } from "../franchiseeFilter.js";

test("список франчайзи по умолчанию — без заблокированных", () => {
    assert.deepEqual(franchiseeListFilter(undefined), { role: "admin", status: "active" });
    assert.deepEqual(franchiseeListFilter("0"), { role: "admin", status: "active" });
    assert.deepEqual(franchiseeListFilter(false), { role: "admin", status: "active" });
});

test("includeBlocked из query или body возвращает всех франчайзи", () => {
    for (const value of ["1", "true", true]) {
        assert.deepEqual(franchiseeListFilter(value), { role: "admin" });
    }
});

test("смешанный список скрывает только заблокированных франчайзи", () => {
    assert.deepEqual(notBlockedFranchiseeFilter(), { $or: [{ role: { $ne: "admin" } }, { status: "active" }] });
});

test("каждый вызов — новый объект (Mongoose может менять фильтр)", () => {
    const first = activeFranchiseeFilter();
    first.status = "inActive";
    assert.equal(activeFranchiseeFilter().status, "active");
});
