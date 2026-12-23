import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const temp = mkdtempSync(join(tmpdir(), "twiggy-mcp-")),
  base = "http://127.0.0.1:3199";
const child = spawn(process.execPath, ["src/server.js"], {
  env: { ...process.env, PORT: "3199", DATA_DIR: temp, LLM_API_KEY: "" },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
child.stderr.on("data", (b) => (log += b));
child.stdout.on("data", (b) => (log += b));
async function ready() {
  for (let n = 0; n < 100; n++) {
    try {
      if ((await fetch(base + "/api/health")).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(log);
}
async function token(profile = {}) {
  const r = await fetch(base + "/api/eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
      ...profile,
    }),
  });
  return (await r.json()).token;
}
async function connect(t) {
  const c = new Client({ name: "twiggy-integration-tests", version: "1.0.0" });
  await c.connect(
    new StreamableHTTPClientTransport(new URL(base + "/mcp"), {
      requestInit: { headers: { Authorization: `Bearer ${t}` } },
    }),
  );
  return c;
}
test("real MCP SDK client discovers tools and executes confirmation flow", async () => {
  await ready();
  const c = await connect(await token());
  try {
    const list = (await c.listTools()).tools;
    for (const name of [
      "search_restaurants",
      "get_menu",
      "add_to_cart",
      "view_cart",
      "preview_order",
      "place_order",
      "track_order",
      "cancel_order",
    ])
      assert(list.some((t) => t.name === name));
    const call = async (name, args = {}) => {
      const r = await c.callTool({ name, arguments: args });
      assert(!r.isError, JSON.stringify(r));
      return r.structuredContent || JSON.parse(r.content[0].text);
    };
    const r = await call("search_restaurants", { limit: 1 }),
      menu = await call("get_menu", { restaurant_id: r.restaurants[0].id }),
      d = menu.dishes.find((d) => d.eligible && d.price <= 500);
    await call("add_to_cart", { dish_id: d.id, quantity: 1 });
    const p = await call("preview_order");
    assert(p.confirmation_id);
    const o = (
      await call("place_order", { confirmation_id: p.confirmation_id })
    ).order;
    assert.equal(o.status, "PLACED");
    assert.equal(
      (await call("track_order", { order_id: o.id })).order.id,
      o.id,
    );
    const replay = await c.callTool({
      name: "place_order",
      arguments: { confirmation_id: p.confirmation_id },
    });
    assert(replay.isError);
  } finally {
    await c.close();
  }
});
test("HTTP endpoints require bearer auth and reject foreign origins", async () => {
  await ready();
  assert.equal((await fetch(base + "/api/cart")).status, 401);
  assert.equal(
    (
      await fetch(base + "/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await fetch(base + "/api/health", {
        headers: { origin: "https://evil.example" },
      })
    ).status,
    403,
  );
});
test("web agent uses MCP, asks clarification, and waits for a separate yes", async () => {
  await ready();
  const t = await token(),
    chat = async (text) => {
      const r = await fetch(base + "/api/chat", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${t}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message: text }),
      });
      assert.equal(
        r.headers.get("content-type").split(";")[0],
        "text/event-stream",
      );
      const data = await r.text();
      assert(
        data.includes("\n\n"),
        "SSE frames must have real newline delimiters",
      );
      const block = data.split("\n\n").find((b) => b.startsWith("event: done"));
      assert(block, data);
      return JSON.parse(block.split("\ndata: ")[1]);
    };
  const first = await chat("make it two");
  assert.equal(first.kind, "clarification");
  const next = await chat("a mild vegetarian dinner under 400");
  assert.equal(next.kind, "preview", next.reply);
  assert(next.trace.some((t) => t.name === "preview_order"));
  assert(!next.trace.some((t) => t.name === "place_order"));
  const placed = await chat("yes");
  assert.equal(placed.kind, "ordered", placed.reply);
});
test("signup, login, profile ownership and logout work over HTTP", async () => {
  await ready();
  const credentials = {
    email: "test-" + Date.now() + "@example.com",
    password: "Test-password-123",
    profile: {
      diet: "jain",
      allergens: ["peanut"],
      city: "Mumbai",
      budget: 450,
    },
  };
  const post = async (path, body, t) =>
    fetch(base + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(t ? { Authorization: `Bearer ${t}` } : {}),
      },
      body: JSON.stringify(body),
    });
  const signup = await post("/api/auth/signup", credentials);
  assert.equal(signup.status, 201);
  const account = await signup.json();
  assert.equal((await post("/api/auth/signup", credentials)).status, 409);
  assert.equal(
    (
      await post("/api/auth/login", {
        ...credentials,
        password: "Wrong-password-123",
      })
    ).status,
    401,
  );
  const login = await post("/api/auth/login", credentials);
  assert.equal(login.status, 200);
  const session = await login.json();
  assert.equal(session.user.id, account.user.id);
  assert.equal(session.user.profile.city, "Mumbai");
  assert.equal((await post("/api/auth/logout", {}, session.token)).status, 200);
  assert.equal(
    (
      await fetch(base + "/api/cart", {
        headers: { Authorization: `Bearer ${session.token}` },
      })
    ).status,
    401,
  );
});
test("a paused quantity edit resumes after exact budget approval without placing an order", async () => {
  await ready();
  const t = await token();
  const post = async (path, body) =>
    fetch(base + path, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${t}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  assert(
    (await post("/api/tools/add_to_cart", { dish_id: "D0001", quantity: 1 }))
      .ok,
  );
  const ask = async (text) => {
    const response = await post("/api/chat", { message: text }),
      stream = await response.text(),
      frame = stream.split("\n\n").find((f) => f.startsWith("event: done"));
    assert(frame, stream);
    return JSON.parse(frame.split("\ndata: ")[1]);
  };
  const blocked = await ask("make it two");
  assert.equal(blocked.kind, "blocked");
  const resumed = await ask("approve budget 800");
  assert.equal(resumed.kind, "preview", resumed.reply);
  assert.equal(resumed.preview.items[0].quantity, 2);
  assert.equal(resumed.preview.total, 686);
  assert(!resumed.order);
  assert.equal((await ask("yes")).kind, "ordered");
});
after(async () => {
  child.kill();
  await new Promise((r) => child.once("exit", r));
  rmSync(temp, { recursive: true, force: true });
});
