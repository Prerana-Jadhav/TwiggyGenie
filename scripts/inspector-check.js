import { spawn } from "node:child_process";
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname, delimiter } from "node:path";
import assert from "node:assert/strict";
const base = process.env.EVAL_BASE_URL || "http://127.0.0.1:3100";
let root;
for (const path of process.env.PATH.split(delimiter)) {
  const candidate = resolve(
    path,
    "../@modelcontextprotocol/inspector/package.json",
  );
  if (existsSync(candidate)) {
    root = dirname(candidate);
    break;
  }
}
if (!root)
  throw new Error(
    "Run with: npm exec --yes --package=@modelcontextprotocol/inspector -- node scripts/inspector-check.js",
  );
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const entry = resolve(
  root,
  typeof pkg.bin === "string" ? pkg.bin : pkg.bin["mcp-inspector"],
);
const response = await fetch(base + "/api/eval/token", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 1000,
  }),
});
assert(response.ok);
const { token } = await response.json();
const steps = [];
async function inspector(method, name, args) {
  const options = [
    entry,
    "--cli",
    base + "/mcp",
    "--transport",
    "http",
    "--protocol-era",
    "legacy",
    "--header",
    `Authorization: Bearer ${token}`,
    "--method",
    method,
  ];
  if (name)
    options.push(
      "--tool-name",
      name,
      "--tool-args-json",
      JSON.stringify(args || {}),
    );
  const output = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, options, {
        stdio: ["ignore", "pipe", "pipe"],
      }),
      chunks = [],
      errors = [];
    child.stdout.on("data", (b) => chunks.push(b));
    child.stderr.on("data", (b) => errors.push(b));
    child.on("error", reject);
    child.on("exit", (code) => {
      const out = Buffer.concat(chunks).toString(),
        err = Buffer.concat(errors).toString();
      if (code !== 0 && !out.trim().startsWith("{"))
        return reject(
          new Error(`Inspector failed (${code}): ${err.slice(0, 800)}`),
        );
      resolve(out);
    });
  });
  let data;
  try {
    data = JSON.parse(output.slice(output.indexOf("{")));
  } catch {
    throw new Error(
      "Inspector returned an unexpected output format: " + output.slice(0, 600),
    );
  }
  data = data.result || data;
  steps.push({ method, tool: name || null, is_error: !!data.isError });
  return data;
}
function value(result) {
  if (result.structuredContent) return result.structuredContent;
  const text = result.content?.find((c) => c.type === "text")?.text;
  return text ? JSON.parse(text) : result;
}
const listing = await inspector("tools/list");
const names = listing.tools.map((t) => t.name);
const required = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
];
assert(required.every((n) => names.includes(n)));
const search = value(
  await inspector("tools/call", "search_restaurants", { limit: 1 }),
);
const menu = value(
  await inspector("tools/call", "get_menu", {
    restaurant_id: search.restaurants[0].id,
  }),
);
const dish = menu.dishes.find((d) => d.eligible && d.price <= 1000);
assert(dish);
assert(
  !(
    await inspector("tools/call", "add_to_cart", {
      dish_id: dish.id,
      quantity: 1,
    })
  ).isError,
);
const preview = value(await inspector("tools/call", "preview_order", {}));
assert(preview.confirmation_id);
const placed = await inspector("tools/call", "place_order", {
  confirmation_id: preview.confirmation_id,
});
assert(!placed.isError);
const order = value(placed).order;
const replay = await inspector("tools/call", "place_order", {
  confirmation_id: preview.confirmation_id,
});
assert(replay.isError);
assert.equal(value(replay).error, "INVALID_CONFIRMATION");
assert(
  !(await inspector("tools/call", "track_order", { order_id: order.id }))
    .isError,
);
assert(
  !(await inspector("tools/call", "cancel_order", { order_id: order.id }))
    .isError,
);
const report = {
  generated_at: new Date().toISOString(),
  client: "Official MCP Inspector CLI",
  inspector_version: pkg.version,
  endpoint: base + "/mcp",
  transport: "Streamable HTTP",
  required_tools_present: required.every((n) => names.includes(n)),
  confirmation_flow_passed: true,
  replay_rejected: true,
  steps,
};
mkdirSync("docs", { recursive: true });
writeFileSync("docs/inspector-results.json", JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
