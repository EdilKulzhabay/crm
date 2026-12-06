import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createBottleLedger, FranchiseeNotFoundError } from "../departmentBottleLedger.js";
import { BottleInputError } from "../departmentBottles.js";
import { OPERATIONS } from "../departmentBottles.js";

/** Хранилище в памяти: франчайзи и история, с возможностью уронить отдельный шаг */
function fakeRepository({ limits = { b12kol: 0, b19kol: 50 }, failOn = null } = {}) {
    const franchisee = { _id: "f1", fullName: "Франчайзи", ...limits, counters: {} };
    const histories = new Map();
    let nextId = 1;

    const applyInc = (delta) => {
        for (const [field, value] of Object.entries(delta)) {
            if (typeof franchisee[field] === "number") franchisee[field] += value;
            else franchisee.counters[field] = (franchisee.counters[field] || 0) + value;
        }
    };

    const repository = {
        incFranchisee: async (id, delta, guard = {}) => {
            if (failOn === "inc") throw new Error("inc failed");
            if (id !== franchisee._id) return null;
            const isGuardMet = Object.entries(guard).every(([field, condition]) =>
                typeof condition === "number"
                    ? franchisee[field] === condition
                    : condition.$in
                        ? condition.$in.includes(franchisee[field] ?? null)
                        : (franchisee.counters[field] || 0) >= condition.$gte);
            if (!isGuardMet) return null;
            applyInc(delta);
            return { _id: franchisee._id, fullName: franchisee.fullName, b12kol: franchisee.b12kol, b19kol: franchisee.b19kol };
        },
        franchiseeExists: async (id) => id === franchisee._id,
        createHistory: async (doc) => {
            if (failOn === "create") throw new Error("create failed");
            const saved = { _id: `h${nextId++}`, ...doc };
            histories.set(saved._id, saved);
            return saved;
        },
        deleteHistory: async (filter) => {
            const found = histories.get(filter._id);
            if (!found) return null;
            if (filter.operation && !filter.operation.$in.includes(found.operation)) return null;
            histories.delete(filter._id);
            return found;
        },
        restoreHistory: async (doc) => {
            histories.set(doc._id, doc);
        },
        revertFranchisee: async (id, delta) => {
            applyInc(delta);
        },
    };

    return { state: { franchisee, histories }, repository };
}

describe("bottle ledger: record", () => {
    test("give over the limit is recorded, flagged and the limit goes negative", async () => {
        const { state, repository } = fakeRepository();
        const ledger = createBottleLedger(repository);

        const { history } = await ledger.record({
            operation: OPERATIONS.give, franchiseeId: "f1", counts: { b12kol: 0, b19kol: 60 }, departmentId: "d1",
        });

        assert.equal(state.franchisee.b19kol, -10);
        assert.equal(history.overLimit, true);
        assert.deepEqual(history.limitAfter, { b12kol: 0, b19kol: -10 });
        assert.equal(history.department, "d1");
    });

    test("adjustment keeps author and comment", async () => {
        const { state, repository } = fakeRepository();
        const ledger = createBottleLedger(repository);

        const { history } = await ledger.record({
            operation: OPERATIONS.adjustment, franchiseeId: "f1", counts: { b12kol: 0, b19kol: 15 },
            authorId: "sa", comment: "продажи курьеров",
        });

        assert.equal(state.franchisee.b19kol, 65);
        assert.equal(history.author, "sa");
        assert.equal(history.comment, "продажи курьеров");
        assert.equal(history.department, null);
        assert.equal(history.overLimit, false);
    });

    test("unknown franchisee throws and writes no history", async () => {
        const { state, repository } = fakeRepository();
        const ledger = createBottleLedger(repository);

        await assert.rejects(
            ledger.record({ operation: OPERATIONS.give, franchiseeId: "nope", counts: { b12kol: 1, b19kol: 0 } }),
            FranchiseeNotFoundError
        );
        assert.equal(state.histories.size, 0);
    });

    test("failed history write reverts the franchisee counters", async () => {
        const { state, repository } = fakeRepository({ failOn: "create" });
        const ledger = createBottleLedger(repository);

        await assert.rejects(
            ledger.record({ operation: OPERATIONS.defect, franchiseeId: "f1", counts: { b12kol: 0, b19kol: 3 } }),
            /create failed/
        );
        assert.equal(state.franchisee.b19kol, 50);
        assert.equal(state.franchisee.counters["defective.b19"], 0);
    });
});

describe("bottle ledger: compensation", () => {
    test("compensation within the accumulated amount raises the limit", async () => {
        const { state, repository } = fakeRepository({ limits: { b12kol: 0, b19kol: 10 } });
        state.franchisee.counters["bottlesToCompensate.b19"] = 5;
        const ledger = createBottleLedger(repository);

        await ledger.record({ operation: OPERATIONS.compensation, franchiseeId: "f1", counts: { b12kol: 0, b19kol: 3 }, authorId: "sa" });

        assert.equal(state.franchisee.b19kol, 13);
        assert.equal(state.franchisee.counters["bottlesToCompensate.b19"], 2);
        assert.equal(state.histories.size, 1);
    });

    test("compensating more than accumulated is rejected without changes", async () => {
        const { state, repository } = fakeRepository({ limits: { b12kol: 0, b19kol: 10 } });
        state.franchisee.counters["bottlesToCompensate.b19"] = 2;
        const ledger = createBottleLedger(repository);

        await assert.rejects(
            ledger.record({ operation: OPERATIONS.compensation, franchiseeId: "f1", counts: { b12kol: 0, b19kol: 3 } }),
            (error) => error instanceof BottleInputError && /больше/.test(error.message),
        );
        assert.equal(state.franchisee.b19kol, 10);
        assert.equal(state.histories.size, 0);
    });

    test("unknown franchisee is still reported as not found", async () => {
        const { repository } = fakeRepository();
        const ledger = createBottleLedger(repository);
        await assert.rejects(
            ledger.record({ operation: OPERATIONS.compensation, franchiseeId: "nope", counts: { b12kol: 0, b19kol: 1 } }),
            FranchiseeNotFoundError,
        );
    });
});

describe("bottle ledger: expected limit guard", () => {
    test("adjustment with a matching expected limit is applied", async () => {
        const { state, repository } = fakeRepository({ limits: { b12kol: 0, b19kol: 10 } });
        const ledger = createBottleLedger(repository);
        await ledger.record({
            operation: OPERATIONS.adjustment, franchiseeId: "f1", counts: { b12kol: 0, b19kol: 5 },
            guard: { b19kol: 10 }, conflictMessage: "Лимит уже изменился",
        });
        assert.equal(state.franchisee.b19kol, 15);
    });

    test("adjustment against a stale limit is rejected with the conflict message", async () => {
        const { state, repository } = fakeRepository({ limits: { b12kol: 0, b19kol: 12 } });
        const ledger = createBottleLedger(repository);
        await assert.rejects(
            ledger.record({
                operation: OPERATIONS.adjustment, franchiseeId: "f1", counts: { b12kol: 0, b19kol: 5 },
                guard: { b19kol: 10 }, conflictMessage: "Лимит уже изменился",
            }),
            (error) => error.statusCode === 409 && error.message === "Лимит уже изменился",
        );
        assert.equal(state.franchisee.b19kol, 12);
        assert.equal(state.histories.size, 0);
    });
});

describe("bottle ledger: remove", () => {
    test("removing a defect restores limit, empties and the defect counter", async () => {
        const { state, repository } = fakeRepository();
        const ledger = createBottleLedger(repository);
        const { history } = await ledger.record({ operation: OPERATIONS.defect, franchiseeId: "f1", counts: { b12kol: 0, b19kol: 4 } });

        const removed = await ledger.remove({ id: history._id, allowedOperations: null });

        assert.equal(removed._id, history._id);
        assert.equal(state.franchisee.b19kol, 50);
        assert.equal(state.franchisee.counters["defective.b19"], 0);
        assert.equal(state.franchisee.counters["emptyBottles.b19"], 0);
        assert.equal(state.histories.size, 0);
    });

    test("second removal of the same record does nothing", async () => {
        const { state, repository } = fakeRepository();
        const ledger = createBottleLedger(repository);
        const { history } = await ledger.record({ operation: OPERATIONS.give, franchiseeId: "f1", counts: { b12kol: 0, b19kol: 5 } });

        await ledger.remove({ id: history._id, allowedOperations: null });
        const second = await ledger.remove({ id: history._id, allowedOperations: null });

        assert.equal(second, null);
        assert.equal(state.franchisee.b19kol, 50);
    });

    test("operations outside the allowed list are not removed", async () => {
        const { state, repository } = fakeRepository();
        const ledger = createBottleLedger(repository);
        const { history } = await ledger.record({ operation: OPERATIONS.adjustment, franchiseeId: "f1", counts: { b12kol: 0, b19kol: 5 }, comment: "x" });

        const removed = await ledger.remove({ id: history._id, allowedOperations: [OPERATIONS.give] });

        assert.equal(removed, null);
        assert.equal(state.franchisee.b19kol, 55);
        assert.equal(state.histories.size, 1);
    });

    test("failed revert puts the history record back", async () => {
        const { state, repository } = fakeRepository();
        const ledger = createBottleLedger(repository);
        const { history } = await ledger.record({ operation: OPERATIONS.give, franchiseeId: "f1", counts: { b12kol: 0, b19kol: 5 } });
        repository.revertFranchisee = async () => { throw new Error("revert failed"); };

        await assert.rejects(ledger.remove({ id: history._id, allowedOperations: null }), /revert failed/);
        assert.equal(state.histories.size, 1);
        assert.equal(state.franchisee.b19kol, 45);
    });
});
