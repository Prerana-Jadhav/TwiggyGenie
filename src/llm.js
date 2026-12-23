/** OpenAI-compatible streaming adapter. Provider keys never reach the browser. */
let nextRequestAt = 0;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export async function complete(
  messages,
  tools,
  onText = () => {},
  onWait = () => {},
) {
  const interval = Math.min(
    60000,
    Math.max(0, Number(process.env.LLM_MIN_INTERVAL_MS) || 0),
  );
  const wait = Math.max(0, nextRequestAt - Date.now());
  nextRequestAt = Math.max(Date.now(), nextRequestAt) + interval;
  if (wait) {
    onWait({ reason: "free_tier_pacing", wait_ms: wait });
    await delay(wait);
  }
  let response;
  for (let attempt = 0; attempt < 2; attempt++) {
    response = await fetch(
      `${(process.env.LLM_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/$/, "")}/chat/completions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.LLM_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: process.env.LLM_MODEL || "openai/gpt-oss-120b",
          messages,
          tools,
          temperature: 0.2,
          stream: true,
          stream_options: { include_usage: true },
        }),
        signal: AbortSignal.timeout(45000),
      },
    );
    if (response.status !== 429 || attempt === 1) break;
    const raw = response.headers.get("retry-after"),
      seconds = raw ? Number(raw) : 1;
    const waitMs = Number.isFinite(seconds)
      ? Math.max(0, seconds * 1000)
      : Math.max(0, Date.parse(raw) - Date.now());
    if (!Number.isFinite(waitMs) || waitMs > 20000) break;
    await response.body?.cancel();
    onWait({ reason: "provider_rate_limit", wait_ms: waitMs });
    await delay(waitMs);
  }
  if (response.status === 429)
    throw new Error(
      "The free model is rate-limited. Your cart is safe; wait briefly or check your Groq daily quota before retrying.",
    );
  if (!response.ok)
    throw new Error(
      `LLM provider returned ${response.status}. Check model and API settings.`,
    );
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    const data = await response.json();
    if (!data.choices?.[0]?.message)
      throw new Error("Model returned no message.");
    return { message: data.choices[0].message, usage: data.usage || {} };
  }
  const reader = response.body.getReader(),
    decoder = new TextDecoder(),
    calls = new Map();
  let buffer = "",
    content = "",
    usage = {},
    seen = false;
  function frame(block) {
    for (const line of block.split("\n")) {
      if (!line.startsWith("data:")) continue;
      const text = line.slice(5).trim();
      if (!text || text === "[DONE]") continue;
      const chunk = JSON.parse(text);
      if (chunk.error)
        throw new Error(chunk.error.message || "Provider stream error");
      if (chunk.usage) usage = chunk.usage;
      const delta = chunk.choices?.[0]?.delta;
      if (!delta) continue;
      seen = true;
      if (delta.content) {
        content += delta.content;
        onText(delta.content);
      }
      for (const c of delta.tool_calls || []) {
        const previous = calls.get(c.index) || {
          id: "",
          type: "function",
          function: { name: "", arguments: "" },
        };
        if (c.id) previous.id = c.id;
        if (c.function?.name) previous.function.name += c.function.name;
        if (c.function?.arguments)
          previous.function.arguments += c.function.arguments;
        calls.set(c.index, previous);
      }
    }
  }
  for (;;) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    buffer = buffer.replace(/\r\n/g, "\n");
    let index;
    while ((index = buffer.indexOf("\n\n")) >= 0) {
      frame(buffer.slice(0, index));
      buffer = buffer.slice(index + 2);
    }
    if (done) {
      if (buffer.trim()) frame(buffer);
      break;
    }
  }
  if (!seen) throw new Error("Provider returned an empty stream.");
  const message = { role: "assistant", content: content || null };
  if (calls.size)
    message.tool_calls = [...calls.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, c]) => c);
  return { message, usage };
}
