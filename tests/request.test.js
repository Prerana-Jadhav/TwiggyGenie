import { test } from "node:test";
import assert from "node:assert/strict";
import { readRequest } from "../src/request.js";
test("budget, ETA, diet and allergy constraints are parsed separately", () => {
  const c = readRequest(
    "Something spicy vegetarian under ₹300 in 30 minutes, no peanuts",
  ).constraints;
  assert.deepEqual(c, {
    max_total: 300,
    max_eta: 30,
    min_spice: 4,
    diet: "veg",
    allergens: ["peanut"],
  });
  assert.deepEqual(readRequest("Food under 30 minutes").constraints, {
    max_eta: 30,
  });
});
test("approval requires an explicit exact budget amount", () => {
  assert.equal(readRequest("my budget is under 300").approved_budget, null);
  assert.equal(readRequest("approve budget 2,500").approved_budget, 2500);
  assert.equal(readRequest("increase my budget to 900").approved_budget, 900);
});
test("Hinglish spice/allergen constraints and vegan exclusions are understood", () => {
  assert.equal(
    readRequest("kam teekha, moongfali nahi").constraints.max_spice,
    2,
  );
  assert.deepEqual(
    readRequest("kam teekha, moongfali nahi").constraints.allergens,
    ["peanut"],
  );
  assert.deepEqual(readRequest("vegan").constraints.allergens, [
    "dairy",
    "egg",
  ]);
});

test("natural budget approval wording is recognized while negated approval is rejected", () => {
  assert.equal(
    readRequest("yess approve my budget which is 5000").approved_budget,
    5000,
  );
  assert.equal(
    readRequest("yes approve my budget to 5,000").approved_budget,
    5000,
  );
  assert.equal(
    readRequest("don't approve my budget which is 5000").approved_budget,
    null,
  );
  assert.equal(
    readRequest("something delicious under 5000").approved_budget,
    null,
  );
});

test("conditional explicit amounts are not unconditional approval", () => {
  assert.equal(
    readRequest("approve budget 5000 if delivery is free").approved_budget,
    null,
  );
});
