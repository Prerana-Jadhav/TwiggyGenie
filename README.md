# Twiggy Genie

**Live app: [twiggy-genie-olsz.onrender.com](https://twiggy-genie-olsz.onrender.com)**

Hosted on Render's free plan: the first visit after an idle period can be slow, and accounts and orders reset when the service restarts.

**A little magic. A great meal.** A food-ordering application with a policy-enforced commerce backend, an authenticated remote MCP server, and a web agent that uses that same MCP endpoint.

The distinguishing feature is the **safety receipt**: each quote explains the diet, allergy, budget, restaurant, location and cart-revision checks performed by code. The model can recommend food; it cannot create an order without the server-issued confirmation.

![Twiggy Genie desktop](docs/desktop.png)

## Run locally

Requires **Node.js 24 or later**. No external database or API key is needed for the offline demo.

```powershell
cd C:\TwiggyGenie
npm.cmd ci
Copy-Item .env.example .env
npm.cmd start
```

Open **http://localhost:3100**. Set your city, diet, allergies and budget. Use the demo profile or create an email/password account. For development with automatic server restarts, use `npm.cmd run dev`.

The provided ZIP is extracted under `data/twiggy_genie_v1`. Its original 120 restaurant IDs and 3,000 dish IDs are preserved. User accounts, hashed sessions, carts, quotes, chat history and orders persist in `storage/twiggy.sqlite`. The catalogue is immutable JSON, loaded once at startup; SQLite stores mutable application data. The archive contains a catalogue, not a pre-existing database.

## Enable the real LLM agent

Edit `.env`, then restart:

```dotenv
LLM_API_KEY=your-provider-key
LLM_BASE_URL=https://api.groq.com/openai/v1
LLM_MODEL=openai/gpt-oss-120b
LLM_MIN_INTERVAL_MS=7000
```

The selected free-provider preset is **Groq with OpenAI’s open-weight GPT-OSS 120B**. Create your own free account key at https://console.groq.com/keys. Free usage has account-level request and token quotas; it is not unlimited, and a full evaluation may need pacing or multiple quota windows. No paid-provider fallback is configured. See [docs/FREE_MODEL.md](docs/FREE_MODEL.md).

The adapter accepts OpenAI-compatible chat completions with tool calling and streaming. Set the base URL and model for your chosen provider. No key is bundled. Some providers may need adapter adjustments for `stream_options` or JSON Schema support; live compatibility with an external provider is **not yet verified**. The mocked-provider integration test verifies streaming, fragmented function arguments, the complete tool loop and confirmation using the real MCP transport.

Without a key, the interface explicitly says **Offline demo**. This is a deterministic baseline with a limited grammar, not a language model. It supports the sample requests, simple quantity edits, mild/spicy constraints, tracking and cancellation. Arbitrary conversational edits and nuanced Hinglish require LLM mode. Do not present baseline measurements as LLM performance.

## Obtain a per-user test token

The required contract creates a fresh isolated user on every request:

```powershell
$session = Invoke-RestMethod http://localhost:3100/api/eval/token `
  -Method Post -ContentType application/json `
  -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$session.token
```

The response includes `token` and the user profile. The bearer token expires after 24 hours. Tokens are stored as digests; passwords use Node's scrypt with random salts. All cart, confirmation and order lookups are scoped to the authenticated user. Signing out revokes the current token.

Supported diets: `veg`, `jain`, `eggetarian`, `nonveg`. Supported allergens: `peanut`, `tree_nut`, `dairy`, `gluten`, `soy`, `egg`, `shellfish`, `fish`, `sesame`. City spelling follows the dataset.

To obtain a distance-based ETA for a real delivery point, include:

```json
{
  "diet": "veg",
  "allergens": [],
  "city": "Bengaluru",
  "budget": 500,
  "address": { "label": "Home", "lat": 12.9716, "lng": 77.5946 }
}
```

Without coordinates, the app clearly labels its city-centre estimate. ETA is `prep_minutes + ceil(haversine_distance_km * 3)`, corresponding to a demo travel speed of 20 km/h. Fees are explicitly zero; no payments or real deliveries occur. The dataset's `is_open` is the availability source of truth; textual opening hours are not a live timezone scheduler.

## Connect an MCP client

Remote Streamable HTTP endpoint: **http://localhost:3100/mcp**. Supply `Authorization: Bearer <token>`.

For Cursor, use an `.cursor/mcp.json` entry with your own token (never commit it):

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:3100/mcp",
      "headers": { "Authorization": "Bearer REPLACE_WITH_YOUR_TOKEN" }
    }
  }
}
```

Or open the official MCP Inspector, choose Streamable HTTP, use the endpoint above, and add the Authorization header:

```powershell
npx.cmd @modelcontextprotocol/inspector
```

A real official SDK client is exercised by `tests/mcp.test.js`; the web application also creates an official SDK client and connects over HTTP for every turn. No simulated JSON-RPC shim is used. The **official MCP Inspector CLI 2.20.0 has also been verified**, including tool discovery, complete confirmation flow, replay rejection, tracking and cancellation. Reproduce with `npm.cmd run test:inspector`; evidence is in [docs/inspector-results.json](docs/inspector-results.json). Interactive Cursor/UI checks remain optional additional evidence. Clients that only accept OAuth need a bearer-header-capable bridge or future OAuth support.

Required tools are all exposed with Zod input and output schemas:

| Tool                 | Inputs                                                                            | Result                                                    |
| -------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `search_restaurants` | Optional `query`, `cuisine`, `veg`, `max_price`, `min_rating`, `max_eta`, `limit` | Open, local restaurants with safe matches, prices and ETA |
| `get_menu`           | `restaurant_id`                                                                   | Menu with `eligible` and `blocked_by` reasons             |
| `add_to_cart`        | `dish_id`, optional `quantity`                                                    | Validated live cart; quantity is additive                 |
| `view_cart`          | None                                                                              | Items, quantity, total, ETA and active constraints        |
| `preview_order`      | None                                                                              | Full quote, safety receipt, `confirmation_id`, expiry     |
| `place_order`        | `confirmation_id`, optional `acknowledge_high_value`                              | Created order                                             |
| `track_order`        | `order_id`                                                                        | User-owned order and current simulated status             |
| `cancel_order`       | `order_id`                                                                        | Cancelled order before dispatch                           |

Additional tools: `set_constraints`, `update_cart`, `replace_cart_item`, `clear_cart`, `order_history`, `repeat_order`, `get_recommendations`. Replacements are atomic: failed swaps preserve the original cart. Clearing a cart preserves the active budget, dietary and allergy constraints. New allergen exclusions accumulate instead of replacing previous exclusions. Tightening a constraint can make existing items invalid; `ready_to_preview` and `policy_issues` explain this, and checkout remains blocked until corrected. `update_cart` sets the exact quantity; zero removes an item. `set_constraints` supports total budget, ETA, spice range, diet and additional allergens. Profile diet and allergy restrictions cannot be weakened by these overrides. Raising the cart budget requires `budget_approved: true` after the client obtains explicit user approval.

Example: `add_to_cart` → `preview_order` → show the full quote and ask → user says yes → `place_order` using that confirmation ID. IDs expire in five minutes, are single-use and are invalidated by every cart/profile edit. An order over ₹2,000 also requires a separate high-value acknowledgment. The web agent gates ordering in code and does not give the LLM the `place_order` function. External MCP hosts must conduct the human confirmation conversation; the server validates the quote and high-value flag, but cannot independently prove a human clicked yes in another application.

## API surface

- `POST /api/auth/signup`, `POST /api/auth/login`, authenticated `POST /api/auth/logout`
- `POST /api/eval/token` — public evaluation identity bootstrap required by the brief
- `GET /api/profile`, `PUT /api/profile`
- `GET /api/restaurants`, `GET /api/restaurants/:id/menu`
- `GET /api/cart`, `GET /api/orders`
- `POST /api/tools/:name` — commerce operations using the identical policy layer
- `POST /api/chat` — authenticated SSE stream with token deltas, tool events and final result
- `GET /api/orders/:id/events` — authenticated SSE tracking
- `GET /api/health`

All routes under `/api` except health, signup, login and evaluation bootstrap require bearer auth. `/mcp` also requires auth. Mutations use bounded schemas and transactional writes. Errors include stable codes such as `SAFETY_BLOCKED`, `BUDGET_EXCEEDED`, `RESTAURANT_CLOSED` and `INVALID_CONFIRMATION`.

## Verification and evaluations

```powershell
npm.cmd test
# With the app running; uses installed Chrome, or Playwright Chromium
npm.cmd run test:browser
# All 40 supplied intents, against the running app
npm.cmd run eval
npm.cmd run test:inspector
# After saving a real Groq key
npm.cmd run llm:check
npm.cmd run format:check
npm.cmd audit
```

If a browser is missing, run `npx.cmd playwright install chromium`. The browser check saves desktop/mobile screenshots to `docs/`. It tests onboarding, browsing, a complete chat/MCP confirmation flow, cart clearing, console errors and mobile overflow. Voice input/output uses browser speech APIs when supported; microphone permissions and actual speech recognition require a manual check.

Latest measured results are recorded in [docs/eval-results.json](docs/eval-results.json). The evaluator creates a fresh user per intent, sends the actual user request to the chat endpoint, independently recalculates source-dataset diet/allergen/price/ETA/city/availability checks, and sends a separate `yes` for **every offered quote**. It does not trust a tool’s own allergen list or claimed total. The strengthened run completed 17 simulated orders across 40 requests; clarification and refusal tasks are also exercised end to end. It counts missing dishes as task failures rather than claiming that an empty cart succeeded.

**Measured baseline: 36/40 tasks (90%), zero measured constraint violations, zero LLM API cost.** This is the offline baseline only. Exact latency and average tool calls are in the JSON report; they depend on the machine and concurrent work. Real-provider evals have not been run. All **49 automated tests** pass, including adversarial model calls, dataset-wide policy checks and paused quantity edits that resume after exact budget approval. Model cost is also `null` when provider/transport failures could leave billed usage unknown. Otherwise model cost is `null` unless the provider's input/output token rates are configured in `LLM_INPUT_USD_PER_MILLION` and `LLM_OUTPUT_USD_PER_MILLION` in `.env` or the evaluator's environment. Those rates are USD per million tokens; no price is guessed.

Failures 15 and 29 request chicken biryani for two in Delhi/Pune; no exact chicken-biryani dish exists among open kitchens in those cities. Failures 20 and 34 request desserts in Mumbai/Hyderabad; the baseline's recognized dessert names do not yield an available safe match. Genie asks before substituting. These remain failures against the strict sample expectations. Semantic checks, especially injection detection and refusal classification, are heuristic; this report does not claim to cover the hidden tests or prove a competition score.

## Standout details

- A readable safety receipt for each quote and canonical quote text independent of model prose.
- Cream, sage and lilac interface with custom CSS food illustration; responsive cart and visible tool trace.
- Actual streaming replies in LLM mode and tool-event streaming in both modes.
- Time-driven order progression pushed through authenticated SSE, with persistent order history.
- Voice input and spoken replies where the browser supports them.
- Live time-of-day picks filtered by current safety constraints, plus “my usual” reconstruction at current prices with a fresh confirmation.
- Explicit user-message parsing applies supported budget, ETA, diet, spice and allergy constraints before the model plans. The model cannot invent an approved higher amount.
- Allergen protection supplements dataset labels with conservative ingredient-name checks.
- Restaurant descriptions are excluded from the agent's catalogue payload, removing the provided injection channel rather than relying on a prompt to resist it.

## Deployment and submission

```sh
docker build -t twiggy-genie .
docker run --rm -p 3100:3100 -v twiggy-data:/app/storage --env-file .env -e HOST=0.0.0.0 twiggy-genie
```

Use one application replica with a persistent disk for SQLite. Put HTTPS in front, configure `PUBLIC_ORIGIN`, and bind `HOST=0.0.0.0` in a hosted environment. Do not deploy this SQLite configuration to ephemeral serverless storage. A multi-replica deployment should migrate persistence and rate limiting to shared infrastructure. `ENABLE_EVAL_TOKENS=true` is needed for the competition; set it to `false` for private production usage. The demo-profile UI uses that endpoint, so use signup/login when disabled.

[ARCHITECTURE.md](ARCHITECTURE.md) documents trust boundaries, confirmation design, tradeoffs and known limitations. [docs/DEMO.md](docs/DEMO.md) gives a walkthrough. [docs/RUBRIC.md](docs/RUBRIC.md) maps evidence to the scoring criteria without claiming unearned marks.

**Not yet completed:** a full real-provider evaluation and physical microphone testing. External-client CLI verification is complete; see the Inspector report.

Latest live verification: the configured Groq GPT-OSS 120B key passed the real tool-calling check. After fixing nullable optional arguments and search guidance, the three-intent live smoke run passed 2/3, with zero measured constraint violations; the remaining case was blocked by the free-provider rate limit. See `docs/provider-check.json` and `docs/eval-smoke.json`. This is not the required full 25+ intent LLM evaluation, which remains outstanding. The updated app was verified on port 3101.

Latest automated UI and reliability audit: see [verification report](docs/VERIFICATION.md).
