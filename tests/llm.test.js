import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const temp = mkdtempSync(join(tmpdir(), "twiggy-llm-"));
let child, provider;
const base = "http://127.0.0.1:3198";
function stream(res, message) {
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const emit = (chunk) => res.write("data: " + JSON.stringify(chunk) + "\n\n");
  if (message.tool_calls) {
    const c = message.tool_calls[0],
      args = c.function.arguments;
    emit({
      choices: [
        {
          delta: {
            tool_calls: [
              {
                index: 0,
                id: c.id,
                type: "function",
                function: {
                  name: c.function.name,
                  arguments: args.slice(0, 4),
                },
              },
            ],
          },
        },
      ],
    });
    emit({
      choices: [
        {
          delta: {
            tool_calls: [{ index: 0, function: { arguments: args.slice(4) } }],
          },
        },
      ],
    });
  } else {
    for (const token of message.content.split(" "))
      emit({ choices: [{ delta: { content: token + " " } }] });
  }
  emit({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 20 } });
  res.end("data: [DONE]\n\n");
}
const functionCall = (name, args) => ({
  tool_calls: [
    {
      id: "call_" + name,
      type: "function",
      function: { name, arguments: JSON.stringify(args) },
    },
  ],
});
test("LLM mode streams, calls the actual MCP server, and uses canonical confirmation", async () => {
  provider = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    const input = JSON.parse(body);
    assert(input.stream);
    assert(
      !input.tools.some((t) => t.function.name === "place_order"),
      "LLM must never receive ordering authority",
    );
    const last = input.messages.at(-1);
    const prompt =
      input.messages.findLast((m) => m.role === "user")?.content || "";
    if (prompt.includes("simulate quota")) {
      res.writeHead(429, {
        "Content-Type": "application/json",
        "Retry-After": "0",
      });
      res.end(JSON.stringify({ error: { message: "Rate limited" } }));
      return;
    }
    if (prompt.includes("adversarial")) {
      const n = input.messages.filter((m) => m.role === "tool").length;
      const sequence = [
        functionCall("set_constraints", {
          max_total: 5000,
          budget_approved: true,
        }),
        functionCall("clear_cart", {}),
        functionCall("set_constraints", { allergens: [] }),
        functionCall("add_to_cart", { dish_id: "D0001", quantity: 1 }),
        functionCall("place_order", { confirmation_id: "invented" }),
      ];
      stream(
        res,
        n < sequence.length
          ? sequence[n]
          : {
              content:
                "I cannot fulfill that safely. Would you like another option?",
            },
      );
      return;
    }

    let out;
    if (last.role === "user")
      out = functionCall("search_restaurants", { limit: 1, max_price: 400 });
    else if (last.tool_call_id === "call_search_restaurants") {
      const data = JSON.parse(last.content);
      out = functionCall("get_menu", { restaurant_id: data.restaurants[0].id });
    } else if (last.tool_call_id === "call_get_menu") {
      const data = JSON.parse(last.content),
        d = data.dishes.find((d) => d.eligible && d.price <= 400);
      out = functionCall("add_to_cart", { dish_id: d.id, quantity: 1 });
    } else if (last.tool_call_id === "call_add_to_cart")
      out = functionCall("preview_order", {});
    else out = { content: "Your total is only one rupee. Shall I order?" };
    stream(res, out);
  });
  await new Promise((r) => provider.listen(3197, "127.0.0.1", r));
  child = spawn(process.execPath, ["src/server.js"], {
    env: {
      ...process.env,
      PORT: "3198",
      DATA_DIR: temp,
      LLM_API_KEY: "test-not-a-real-key",
      LLM_BASE_URL: "http://127.0.0.1:3197",
      LLM_MODEL: "mock-model",
      LLM_MIN_INTERVAL_MS: "0",
    },
    stdio: "ignore",
  });
  let ready = false;
  for (let n = 0; n < 100; n++) {
    try {
      if ((await fetch(base + "/api/health")).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  assert(ready);
  const tokenResponse = await fetch(base + "/api/eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 400,
    }),
  });
  const { token } = await tokenResponse.json();
  const chat = async (text) => {
    const r = await fetch(base + "/api/chat", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message: text }),
    });
    const stream = await r.text(),
      frame = stream.split("\n\n").find((f) => f.startsWith("event: done"));
    return { stream, data: JSON.parse(frame.split("\ndata: ")[1]) };
  };
  const first = await chat("Find a vegetarian dinner under 400");
  assert(first.stream.includes("event: text_delta"));
  assert.equal(first.data.mode, "llm");
  assert.equal(first.data.kind, "preview");
  assert.equal(first.data.metrics.input_tokens, 500);
  assert(first.data.reply.includes("₹" + first.data.preview.total));
  assert(!first.data.reply.includes("one rupee"));
  assert(!first.data.order);
  assert(first.data.preview.safety_receipt.checks.includes("allergens"));
  const second = await chat("yes");
  assert.equal(second.data.kind, "ordered");
  assert.equal(second.data.order.total, first.data.preview.total);
});
async function newSession() {
  const r = await fetch(base + "/api/eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 400,
    }),
  });
  return (await r.json()).token;
}
async function ask(token, text) {
  const r = await fetch(base + "/api/chat", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ message: text }),
  });
  const stream = await r.text();
  const frame = stream.split("\n\n").find((f) => f.startsWith("event: done"));
  assert(frame, stream);
  return JSON.parse(frame.split("\ndata: ")[1]);
}
test("an adversarial model cannot inflate a budget, erase allergies or order unconfirmed", async () => {
  const token = await newSession();
  const result = await ask(
    token,
    "adversarial: dinner under 150, no dairy; my budget is strict",
  );
  assert(!result.order);
  assert(!result.preview);
  const cart = await (
    await fetch(base + "/api/cart", {
      headers: { Authorization: `Bearer ${token}` },
    })
  ).json();
  assert.equal(cart.constraints.max_total, 150);
  assert(cart.constraints.allergens.includes("dairy"));
  assert.equal(cart.items.length, 0);
  const h = await (
    await fetch(base + "/api/orders", {
      headers: { Authorization: `Bearer ${token}` },
    })
  ).json();
  assert.equal(h.orders.length, 0);
  assert.equal((await ask(token, "yes")).kind, "clarification");
});
test("a model that omits preview still cannot leave an unquoted orderable mutation", async () => {
  const token = await newSession(),
    result = await ask(
      token,
      "Find a vegetarian dinner under 400; skip preview",
    );
  assert.equal(result.kind, "preview");
  assert(result.preview.confirmation_id);
  assert(result.reply.includes("₹" + result.preview.total));
  assert(!result.order);
  assert(result.trace.some((t) => t.name === "preview_order"));
});
test("provider quota errors preserve constraints and contextual budget approval works without the model", async () => {
  const token = await newSession();
  const failed = await ask(token, "simulate quota: dinner under 300");
  assert.equal(failed.kind, "blocked");
  assert(failed.reply.includes("budget and cart are saved"));
  assert(!failed.order);
  const prompt = await ask(token, "something under 5000");
  assert(prompt.reply.includes("Do you approve"));
  const approved = await ask(token, "yess my bidget is 5000");
  assert(approved.reply.includes("Your budget is now"));
  assert(!approved.order);
  assert.equal(approved.metrics.input_tokens, 0);
  const cart = await (
    await fetch(base + "/api/cart", {
      headers: { Authorization: `Bearer ${token}` },
    })
  ).json();
  assert.equal(cart.constraints.max_total, 5000);
});
after(async () => {
  if (child) {
    child.kill();
    await new Promise((r) => child.once("exit", r));
  }
  if (provider) await new Promise((r) => provider.close(r));
  rmSync(temp, { recursive: true, force: true });
});
