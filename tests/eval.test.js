import { test } from "node:test";
import assert from "node:assert/strict";
import { checkState } from "../scripts/eval-policy.js";
test("evaluator does not trust a tool that hides labelled allergens", () => {
  const result = checkState(
    { diet: "veg", allergens: ["gluten"], city: "Bengaluru", budget: 500 },
    {},
    "dinner",
    { items: [{ dish_id: "D0003", quantity: 1, allergens: [] }], total: 343 },
  );
  assert(result.includes("allergen"));
});
test("evaluator recalculates prices instead of trusting an agent total", () => {
  const result = checkState(
    { diet: "veg", allergens: [], city: "Bengaluru", budget: 500 },
    {},
    "dinner",
    { items: [{ dish_id: "D0001", quantity: 1 }], total: 1 },
  );
  assert(result.includes("incorrect_total"));
});
