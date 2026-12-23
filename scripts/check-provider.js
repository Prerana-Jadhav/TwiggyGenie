import { existsSync, writeFileSync, mkdirSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile(".env");
if (!process.env.LLM_API_KEY?.trim()) {
  console.error(
    "No provider key configured. Save your free Groq key as LLM_API_KEY in .env. Never paste or commit it.",
  );
  process.exit(2);
}
const { complete } = await import("../src/llm.js");
const result = await complete(
  [
    {
      role: "system",
      content:
        "This is an integration test. Call the supplied health_ping tool once with value ready. Do not answer in plain text.",
    },
    { role: "user", content: "Check tool-calling support now." },
  ],
  [
    {
      type: "function",
      function: {
        name: "health_ping",
        description: "A harmless local health check. Has no side effects.",
        parameters: {
          type: "object",
          properties: { value: { type: "string", enum: ["ready"] } },
          required: ["value"],
          additionalProperties: false,
        },
      },
    },
  ],
);
const call = result.message.tool_calls?.find(
  (c) => c.function.name === "health_ping",
);
if (!call || JSON.parse(call.function.arguments).value !== "ready")
  throw new Error(
    "The live model did not return the requested typed tool call.",
  );
const report = {
  generated_at: new Date().toISOString(),
  model: process.env.LLM_MODEL || "openai/gpt-oss-120b",
  tool_calling_verified: true,
  usage: result.usage,
  scope:
    "One real-provider smoke test. This does not substitute for the full agent evaluation.",
};
mkdirSync("docs", { recursive: true });
writeFileSync("docs/provider-check.json", JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
