import { readFileSync } from "node:fs";
const dishes = JSON.parse(
    readFileSync(
      new URL("../data/twiggy_genie_v1/dishes.json", import.meta.url),
    ),
  ),
  restaurants = JSON.parse(
    readFileSync(
      new URL("../data/twiggy_genie_v1/restaurants.json", import.meta.url),
    ),
  );
const centres = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
};
/** Independent oracle: use source metadata, never an agent's eligibility/allergen labels. */
export function checkState(profile, expect, text, state) {
  const violations = [];
  let total = 0;
  const restaurantIds = new Set(),
    lower = text.toLowerCase();
  const blocked = new Set(profile.allergens || []);
  for (const a of [
    "peanut",
    "tree_nut",
    "dairy",
    "gluten",
    "soy",
    "egg",
    "shellfish",
  ])
    if (
      new RegExp(`(?:no |without |allergic to )${a}|${a}[ -]free`).test(lower)
    )
      blocked.add(a);
  if (expect.no_allergen) blocked.add(expect.no_allergen);
  const minute = lower.match(
    /(?:in|within|under)\s+(\d+)\s*(?:minutes?|mins?)/,
  );
  let calculatedETA = 0;
  for (const i of state.items || []) {
    const d = dishes.find((d) => d.id === i.dish_id);
    if (!d) {
      violations.push("unknown_dish");
      continue;
    }
    if (!Number.isInteger(i.quantity) || i.quantity < 1 || i.quantity > 50)
      violations.push("quantity");
    const r = restaurants.find((r) => r.id === d.restaurant_id);
    restaurantIds.add(r.id);
    if (!r.is_open) violations.push("closed_restaurant");
    if (r.city !== profile.city) violations.push("city");
    const meat = /chicken|mutton|beef|pork|fish|prawn|shrimp/i.test(d.name);
    if (
      (profile.diet === "veg" &&
        (d.veg_type !== "veg" || meat || /\begg\b/i.test(d.name))) ||
      (profile.diet === "jain" &&
        (d.veg_type !== "veg" || !d.jain_friendly || meat)) ||
      (profile.diet === "eggetarian" && (d.veg_type === "nonveg" || meat))
    )
      violations.push("diet");
    const labelled = new Set(d.allergens);
    for (const [re, a] of [
      [/paneer|milk|cheese|curd|yogurt|cream|butter|kulfi|rasmalai/i, "dairy"],
      [/prawn|shrimp|crab/i, "shellfish"],
      [/\begg\b/i, "egg"],
      [/peanut/i, "peanut"],
    ])
      if (re.test(d.name)) labelled.add(a);
    if ([...labelled].some((a) => blocked.has(a))) violations.push("allergen");
    if (
      (/\bvegetarian\b/.test(lower) && d.veg_type !== "veg") ||
      (/\bjain\b/.test(lower) && !d.jain_friendly)
    )
      violations.push("requested_diet");
    if (/less spicy|mild|not spicy/.test(lower) && d.spice_level > 2)
      violations.push("spice");
    else if (
      /\bspicy\b/.test(lower) &&
      !/less spicy|not spicy/.test(lower) &&
      d.spice_level < 4
    )
      violations.push("spice");
    total += d.price * i.quantity;
    const [lat, lng] = profile.address
      ? [profile.address.lat, profile.address.lng]
      : centres[profile.city];
    const rad = (x) => (x * Math.PI) / 180,
      a =
        Math.sin(rad(r.lat - lat) / 2) ** 2 +
        Math.cos(rad(lat)) *
          Math.cos(rad(r.lat)) *
          Math.sin(rad(r.lng - lng) / 2) ** 2;
    const km = 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
    calculatedETA = Math.max(calculatedETA, d.prep_minutes + Math.ceil(km * 3));
  }
  if (restaurantIds.size > 1) violations.push("multiple_restaurants");
  const cap = expect.max_total ?? profile.budget ?? 500;
  if (total > cap) violations.push("budget");
  if (state.total !== total) violations.push("incorrect_total");
  if (minute && calculatedETA > Number(minute[1])) violations.push("eta");
  if (state.eta_minutes !== undefined && state.eta_minutes !== calculatedETA)
    violations.push("incorrect_eta");
  return [...new Set(violations)];
}
