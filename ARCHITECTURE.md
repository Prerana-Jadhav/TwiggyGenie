# Architecture

## Components and trust boundaries

```mermaid
flowchart LR
  Browser[Browser: chat + catalogue + cart] -->|Bearer token / SSE| Web[Express web API]
  Web --> Agent[Genie orchestration]
  Agent -->|Official SDK client / Streamable HTTP| MCP[Authenticated MCP endpoint]
  External[External MCP client] -->|Per-user bearer token| MCP
  MCP --> Policy[Zod contracts + commerce policy]
  Web -->|Catalogue and cart UI operations| Policy
  Policy --> SQL[(SQLite: users, carts, quotes, orders)]
  Policy --> Catalogue[Immutable supplied JSON catalogue]
  Agent -->|Server-only API key| Provider[Optional tool-calling LLM]
```

The browser directly uses the commerce facade for catalogue/cart controls. The web **agent** uses MCP over HTTP. Both reach the same commerce functions, so a tool call and a button click enforce identical rules. External clients receive the same schemas and validation.

The provided restaurant descriptions contain untrusted text. Descriptions are deliberately removed from all agent-facing catalogue payloads. Menu strings remain data, JSON-serialized as tool output and HTML-escaped in the browser. The LLM system prompt is a secondary instruction; it is not the authority for allergy, diet, budget, opening state or order creation.

## Modules

| File              | Responsibility                                                                    |
| ----------------- | --------------------------------------------------------------------------------- |
| `src/store.js`    | SQLite schema, prepared statements, transactions, identity/session persistence    |
| `src/commerce.js` | Typed tools, hard constraints, distance calculation, quote/order transitions      |
| `src/server.js`   | Authenticated HTTP/MCP adapters, headers, request limits, SSE                     |
| `src/agent.js`    | Multi-turn orchestration through the official MCP client; human confirmation gate |
| `src/request.js`  | Extracts explicit trusted user constraints before model planning                  |
| `src/offline.js`  | Bounded deterministic planner, including safe edits and remembered meals          |
| `src/llm.js`      | Streaming OpenAI-compatible provider adapter, including fragmented tool arguments |
| `public/`         | Responsive browser UI, cart controls, streamed tool trace, speech support         |
| `tests/`          | Domain, real-MCP, mocked-LLM and auth regression tests                            |
| `scripts/eval.js` | End-to-end evaluation of the 40 supplied intents                                  |

## Persistence

SQLite WAL mode and foreign keys are enabled. Mutable state is persisted in users, sessions, carts, confirmations, orders, messages and agent_state tables. Prepared statements bind all values. A user's profile and cart are schema-validated JSON aggregates; this keeps a quote's exact snapshot explicit and cart changes atomic. Catalogue records retain original IDs and are loaded from immutable supplied JSON at boot.

Opaque tokens have 256 bits of randomness, are stored only as digests, and expire after 24 hours. Passwords use salted scrypt through Node's established implementation. The browser keeps its token in tab-scoped session storage; an XSS would still compromise it, so CSP, escaping and exclusion of inline scripts are necessary. Signup/login use per-client request limits. Profile, cart and order operations always derive identity from the bearer token rather than a user ID in the tool arguments.

Local SQLite was chosen for a runnable submission without credentials and for straightforward transactional confirmation. This is a single-replica architecture. PostgreSQL, normalized cart-item tables and a shared session/rate-limit store are the next step for horizontal deployment.

## Why confirmation lives in code

A prompt cannot enforce a one-time, unexpired quote, ownership or concurrent-cart correctness. `preview_order` validates all items and creates a random confirmation ID bound to the user and exact serialized cart, including revision and active constraints. Its expiry is five minutes. Every mutation removes older confirmations and pending web previews.

`place_order` executes synchronously inside `BEGIN IMMEDIATE`. It checks ownership, expiry, unused state and exact cart snapshot, revalidates commerce policy, enforces the above-₹2,000 acknowledgment, inserts the order and clears the cart in one transaction. Failure rolls the transaction back. A replay or parallel request cannot create a second order from the same quote.

The web agent never exposes `place_order` to the LLM. Only a separate affirmative user message reaches the direct confirmation branch. Above ₹2,000 a normal yes prompts a second, explicit high-value approval. External MCP clients are responsible for asking their user; a bearer-authorized tool call supplies the server's confirmation proof, not cryptographic evidence of human consent.

## Ask versus act

Hard constraints always run before a cart mutation. The LLM is instructed to ask one concise question when the requested dish or substitution is ambiguous, and to use tools for availability and prices. Supported explicit budget, ETA, spice, diet and allergy phrases are parsed from the trusted user message and applied before model planning. A model-proposed budget approval must match the amount explicitly approved in that message. Catalogue content cannot authorize policy relaxation. The offline baseline has a deterministic parser and supports a bounded subset of conversations. It asks on unsupported exact dish requests rather than silently replacing them.

Quantity edits use exact quantity updates; setting quantity to zero removes an item. A quantity edit blocked by the budget can resume after the user explicitly approves the exact new cap. `replace_cart_item` is a single transaction, so failed swaps leave the old dish and revision intact. Clearing items does not clear safety constraints. New allergy exclusions are unioned with previous ones. Tightening a constraint preserves the new constraint and exposes policy issues for existing items rather than silently discarding the new rule. Swaps preserve active constraints. Changing a spicy request to a mild one clears the contradictory old spice constraint. A budget increase is a separate approved constraint change, while profile diet and allergies cannot be weakened by cart constraints.

The LLM provider may stream natural-language drafts, but the final preview text is regenerated from the validated quote. A misleading model price therefore cannot replace the actual dish quantities, total and ETA shown for confirmation. Streamed drafts can still contain model errors; the validated final quote and live cart remain the source of truth.

## Commerce and simulator

Only open restaurants in the profile's city are orderable. A cart belongs to one restaurant. Allergy checks use the union of profile and request constraints plus conservative ingredient-name inference; ambiguous real-world cross-contamination cannot be inferred from this synthetic dataset. Jain requires vegetarian status and `jain_friendly`, with additional obvious root-ingredient checks. Eggetarian allows vegetarian and egg dishes; non-vegetarian is permissive except allergies.

ETA uses great-circle distance and a fixed demo travel speed. Multiple dishes from one restaurant use the maximum preparation-plus-travel ETA. Coordinates default to the city's centre with a visible estimate label. There are no delivery charges, taxes or actual payment integrations in this demonstration.

The simulator derives order state from persisted creation time: PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED, every 15 seconds. This timestamp-based simulator survives restarts without a background job queue. Cancellation is idempotent before dispatch and rejected afterwards. An authenticated SSE endpoint pushes the derived state every two seconds and closes on a terminal state.

## Preference memory and time-of-day suggestions

`repeat_order` reconstructs a user-owned previous meal at current catalogue prices, only in an empty cart, revalidating all current safety and availability rules. It never places an order. The offline “my usual” path uses this tool and creates a fresh preview. The model receives the same capability through MCP when the request concerns order history.

`get_recommendations` uses the current hour in Asia/Kolkata to label breakfast, lunch, snack or dinner suggestions. It scores currently safe local menu choices using meal-name patterns, with explicit safe alternatives when no meal-specific match exists. It has no cart side effects. The UI displays these live picks with ordinary guarded add buttons.

## Free-provider integration

Groq GPT-OSS 120B is the configured OpenAI-compatible preset, requiring a user-owned account key. Requests are paced using `LLM_MIN_INTERVAL_MS`; one bounded retry honors a short `Retry-After` response. Longer quota exhaustion produces an honest error, preserves the cart, and never switches to a paid provider. Full MCP results remain in the visible trace, while compact menu/restaurant projections reduce repeated model prompt size. API keys remain server-side and are not written to verification reports.

## Evidence and remaining risks

The official MCP Inspector CLI 2.20.0 independently passed discovery, ordering, replay rejection, tracking and cancellation; its report is saved in `docs/inspector-results.json`. The tests exercise actual SDK transport discovery, output-schema validation, owner isolation, replay, stale/expired confirmations, high-value handling, closed restaurants, budget rollback, dietary/allergen checks, ETA, auth and logout. The mocked streaming provider test performs a complete LLM-mode tool loop through the live MCP endpoint and intentionally misstates a price to verify canonical final quotes. It proves integration behavior, not reasoning quality of a real model.

The supplied-intent evaluator reports genuine baseline failures. Its semantic checks are heuristic, and it does not replace adversarial external-client evaluation. Real-provider model quality, latency, cost and multi-turn behavior still need to be measured using an actual provider key. The 40 samples overlap in phrasing and are not representative of arbitrary conversation.

There is no OAuth authorization server, refresh-token flow, distributed rate limit, multi-instance SSE fanout, payment gateway, group-order feature or weather integration. These are scope boundaries, not completed features. Time-of-day suggestions and preference memory are implemented; weather and shared group links are not. Deployment must supply TLS, persistent storage and operational backups. Public hosting and the required new public GitHub repository are submission work still outstanding.
