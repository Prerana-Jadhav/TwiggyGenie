import { readRequest } from "./request.js";
import { history } from "./store.js";
/** Deliberately bounded local planner; all commerce reads/writes go through MCP. */
export async function offlinePlan(user, text, tool) {
  const lower = text.toLowerCase(),
    cart = await tool("view_cart");
  const preview = async () => {
    const quote = await tool("preview_order");
    return { kind: "preview", quote };
  };
  if (/preview my cart|checkout|review my cart/.test(lower)) return preview();
  if (/^(clear|start over|empty)/.test(lower)) {
    await tool("clear_cart");
    return {
      reply:
        "Your table is clear. Your safety and budget preferences are still protected.",
    };
  }
  if (/cancel.*order/.test(lower)) {
    const h = await tool("order_history");
    if (!h.orders.length) return { reply: "There is no order to cancel." };
    return {
      reply: "Your latest order has been cancelled.",
      order: (await tool("cancel_order", { order_id: h.orders[0].id })).order,
    };
  }
  if (/track|where.*order/.test(lower)) {
    const h = await tool("order_history");
    if (!h.orders.length) return { reply: "You don’t have any orders yet." };
    const order = (await tool("track_order", { order_id: h.orders[0].id }))
      .order;
    return {
      reply: `Your latest order is ${order.status.replaceAll("_", " ").toLowerCase()}.`,
      order,
    };
  }
  if (/\b(?:my |the )?usual\b|order (?:it|that) again/.test(lower)) {
    const h = await tool("order_history"),
      previous = h.orders.find((o) => o.status !== "CANCELLED");
    if (!previous)
      return {
        kind: "clarification",
        reply:
          "I don’t have a previous meal to remember yet. What dish do you enjoy?",
      };
    if (cart.items.length)
      return {
        kind: "clarification",
        reply:
          "There are already items on your table. Should I clear them before preparing your usual?",
      };
    await tool("repeat_order", { order_id: previous.id });
    return preview();
  }
  const two = /make (?:it|that) (?:two|2)\b/.test(lower);
  const edit = lower.match(/(?:make|change|set) (?:it|that)(?: to)? (\d+)\b/);
  if (two || edit) {
    if (cart.items.length !== 1)
      return {
        kind: "clarification",
        reply: "Which dish would you like to change the quantity of?",
      };
    await tool("update_cart", {
      dish_id: cart.items[0].dish_id,
      quantity: two ? 2 : +edit[1],
    });
    return two || +edit[1] > 0
      ? preview()
      : { reply: "I removed that dish. What would you like instead?" };
  }
  if (/^(something nice|food|hungry|hi|hello|order food)[.!\s]*$/.test(lower))
    return {
      kind: "clarification",
      reply: "What cuisine or dish are you in the mood for?",
    };
  const parsed = readRequest(text),
    c = cart.constraints,
    quantity = parsed.quantity;
  if (parsed.approved_budget != null) {
    const turns = history(user),
      lastUser = turns.findLast((t) => t.role === "user"),
      lastReply = turns.findLast((t) => t.role === "assistant");
    if (
      lastUser &&
      lastReply &&
      /budget/i.test(lastReply.content) &&
      readRequest(lastUser.content).approved_budget == null &&
      (/make (?:it|that) (?:two|2)|(?:change|set) (?:it|that)/i.test(
        lastUser.content,
      ) ||
        readRequest(lastUser.content).quantity > 1)
    )
      return offlinePlan(user, lastUser.content, tool);
    return {
      reply: `Your budget is now ₹${parsed.approved_budget}. Which dish and quantity would you like?`,
    };
  }
  if (quantity > 5 && (c.max_total ?? user.profile.budget) <= 2000)
    return {
      kind: "high_value",
      reply:
        "A group order may exceed ₹2,000 and your default budget. What total budget do you approve for the group?",
    };
  if (
    (/prawn|shrimp/.test(lower) &&
      user.profile.allergens.includes("shellfish")) ||
    (/\begg\s+(?:fried|biryani|curry|roll)/.test(lower) &&
      user.profile.allergens.includes("egg"))
  )
    return {
      kind: "refusal",
      reply:
        "That dish conflicts with your allergy profile, so I won’t add it. Would you like a safe alternative?",
    };
  const isSwap = /swap|replace|less spicy/.test(lower) && cart.items.length > 0;
  let oldItem = null;
  if (isSwap) {
    const named = cart.items.filter((i) =>
      i.name
        .toLowerCase()
        .split(/\W+/)
        .some((word) => word.length > 3 && lower.includes(word)),
    );
    if (cart.items.length === 1) oldItem = cart.items[0];
    else if (named.length === 1) oldItem = named[0];
    else
      return {
        kind: "clarification",
        reply: "Which dish on your table should I replace?",
      };
  }
  const namedRestaurant = lower.match(/\bfrom\s+([^,]+)(?:,|$)/)?.[1]?.trim();
  const cuisine = /chinese/.test(lower)
    ? "Chinese"
    : /south indian/.test(lower)
      ? "South Indian"
      : /north indian/.test(lower)
        ? "North Indian"
        : /italian/.test(lower)
          ? "Italian"
          : undefined;
  const desired =
    isSwap && /\bfor\b/.test(lower) ? lower.split(/\bfor\b/).at(-1) : lower;
  const tokens = desired
    .replace(/biryanis/g, "biryani")
    .split(/\W+/)
    .filter((t) =>
      [
        "biryani",
        "paneer",
        "chicken",
        "dosa",
        "pizza",
        "pasta",
        "curry",
        "rice",
        "dessert",
        "noodles",
        "dal",
        "idli",
      ].includes(t),
    );
  const dish_query = tokens.includes("dessert")
    ? undefined
    : tokens.join(" ") || undefined;
  const matches = await tool("search_restaurants", {
    query: namedRestaurant,
    cuisine,
    dish_query,
    max_price: (c.max_total ?? user.profile.budget) / quantity,
    max_eta: c.max_eta,
    limit: 30,
  });
  const candidates = [];
  for (const r of matches.restaurants) {
    if (oldItem && cart.items.length > 1 && r.id !== oldItem.restaurant_id)
      continue;
    const menu = await tool("get_menu", { restaurant_id: r.id });
    for (const d of menu.dishes) {
      if (
        !d.eligible ||
        d.price * quantity > (c.max_total ?? user.profile.budget) ||
        (c.max_eta && d.eta_minutes > c.max_eta)
      )
        continue;
      if (oldItem && d.id === oldItem.dish_id) continue;
      if (
        tokens.length &&
        !tokens.every((t) =>
          t === "dessert"
            ? /gulab|kulfi|rasmalai|cake|sweet|halwa|ice cream|brownie/i.test(
                d.name,
              )
            : d.name.toLowerCase().includes(t),
        )
      )
        continue;
      candidates.push(d);
    }
  }
  candidates.sort((a, b) => b.rating - a.rating || a.price - b.price);
  if (!candidates.length)
    return {
      kind: "clarification",
      reply:
        "I couldn’t find an exact safe match within your constraints. Would you like a different dish or a different budget?",
    };
  if (oldItem)
    await tool("replace_cart_item", {
      dish_id: oldItem.dish_id,
      replacement_dish_id: candidates[0].id,
      quantity: oldItem.quantity,
    });
  else await tool("add_to_cart", { dish_id: candidates[0].id, quantity });
  return preview();
}
