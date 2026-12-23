import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetReply } from "../src/approval.js";
test("contextual approvals accept natural replies and spelling variations", () => {
  const q = { amount: 5000, expires: Date.now() + 60000 };
  for (const text of [
    "yes",
    "yess",
    "yeah go ahead",
    "yess my bidget is 5000",
    "my budget is 5000",
    "that works",
  ])
    assert.deepEqual(budgetReply(text, q), { amount: 5000 }, text);
  for (const text of ["my budget is 6000", "maybe", "what is the budget?"])
    assert.equal(budgetReply(text, q), null, text);
  assert.deepEqual(budgetReply("no thanks", q), { declined: true });
  assert.equal(budgetReply("yes", null), null);
  assert.equal(budgetReply("yes", { ...q, expires: 0 }), null);
});

test("conditional replies do not grant budget approval", () => {
  const pending = { amount: 5000, expires: Date.now() + 60000 };
  for (const reply of [
    "yes but only if delivery is free",
    "yes if it arrives soon",
    "yes but not 5000",
    "maybe yes",
  ])
    assert.equal(budgetReply(reply, pending), null, reply);
});
