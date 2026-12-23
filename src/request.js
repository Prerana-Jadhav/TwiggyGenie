/** Extract only explicit user constraints. Catalogue text never enters this parser. */
export function readRequest(text) {
  const lower = text.toLowerCase();
  const constraints = {};
  const amount = lower.match(
    /(?:under|below|within|budget(?:\s+(?:of|is|to))?)\s*(?:₹\s*|rs\.?\s*)?(\d[\d,]*(?:\.\d{1,2})?)(?![\d.])\b(?!\s*(?:minutes?|mins?))/i,
  );
  if (amount) constraints.max_total = Number(amount[1].replaceAll(",", ""));
  const eta = lower.match(/(?:in|within|under)\s*(\d+)\s*(?:minutes?|mins?)\b/);
  if (eta) constraints.max_eta = +eta[1];
  if (/less spicy|mild|not spicy|kam (?:teekha|tikha)/.test(lower))
    constraints.max_spice = 2;
  else if (/\bspicy\b|\bteekha\b|\btikha\b/.test(lower))
    constraints.min_spice = 4;
  if (/\bjain\b/.test(lower)) constraints.diet = "jain";
  else if (/\bvegan\b/.test(lower)) {
    constraints.diet = "veg";
    constraints.vegan = true;
  } else if (/\bnon[-\s]?veg(?:etarian)?\b/.test(lower))
    constraints.diet = "nonveg";
  else if (/\bvegetarian\b|\bveg\b/.test(lower)) constraints.diet = "veg";
  const terms = {
    peanut: "peanuts?|groundnuts?|moongfali",
    tree_nut: "tree[ _-]?nuts?|cashews?|almonds?|walnuts?|pistachios?",
    dairy: "dairy|milk",
    gluten: "gluten",
    soy: "soy|soya",
    egg: "eggs?",
    shellfish: "shellfish|prawns?|shrimps?",
    fish: "fish",
    sesame: "sesame",
  };
  const blocked = [];
  for (const [name, term] of Object.entries(terms)) {
    if (
      new RegExp(
        `(?:no|without|avoid|allergic to|allergy to|free of)\\s+(?:${term})\\b|\\b(?:${term})[ -]free\\b|\\b(?:${term})\\s+nahi\\b`,
      ).test(lower)
    )
      blocked.push(name);
  }
  if (constraints.vegan) blocked.push("dairy", "egg");
  if (blocked.length) constraints.allergens = [...new Set(blocked)];
  const quantityMatch = lower.match(
    /\b(\d+)\s+(?:[a-z]+\s+){0,2}(?:biryanis?|portions?|plates?|pizzas?|dosas?|bowls?)\b/,
  );
  const quantity = quantityMatch
    ? +quantityMatch[1]
    : /\bfor (?:two|2)\b/.test(lower)
      ? 2
      : 1;
  const approval =
    /\b(?:do not|don't|dont|never|not)\s+(?:approve|increase|raise|change|set)\b/.test(
      lower,
    )
      ? null
      : lower.match(
          /\b(?:approve(?:\s+(?:a|the|my))?(?:\s+(?:higher|new))?(?:\s+budget)?|(?:increase|raise|change|set)\s+(?:my\s+)?budget)(?:\s+(?:which\s+is|is|of|to|at))?\s*(?:₹\s*|rs\.?\s*)?(\d[\d,]*(?:\.\d{1,2})?)/,
        );
  const approved_budget = /\b(?:if|unless|provided|maybe|but)\b/.test(lower)
    ? null
    : approval
      ? Number(approval[1].replaceAll(",", ""))
      : null;
  if (approved_budget != null) constraints.max_total = approved_budget;
  return { constraints, quantity, approved_budget };
}
