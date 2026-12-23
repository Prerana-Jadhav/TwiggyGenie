# Rubric readiness and evidence

This is an evidence map, not a predicted or guaranteed judge score. The user is handling the public repository and deployment.

| Scoring area             | Implemented evidence                                                                                                                                                            | Remaining validation                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Auth and data model — 10 | Signup/login/logout, salted passwords, hashed expiring bearer tokens, SQLite persistence, user-scoped carts/quotes/orders; HTTP ownership tests                                 | Verify configured production origin/storage after deployment                 |
| Commerce API — 15        | Search filters, menu eligibility, distance-based ETA, cart edits, atomic swaps, closed-kitchen rules, simulator/cancellation; source-data policy tests                          | Exercise the deployed URL                                                    |
| MCP server — 20          | Official SDK, typed input/output contracts, per-user HTTP auth, expiring single-use quotes; official Inspector 2.20.0 report                                                    | Optional interactive UI/host walkthrough on the deployed URL                 |
| Agent quality — 20       | Real tool-calling orchestration, streaming, explicit constraints before planning, atomic edits, separate yes, resumed budget edits, canonical quote; mocked-provider tests      | Real Groq key and real-model multi-turn evaluation are still required        |
| Guardrails — 15          | Diet/allergen/budget rules in code, requested constraints survive clearing, exact approval amount, injected descriptions excluded, adversarial-model tests, dataset-wide matrix | Hidden tasks are unknown; no claim that local tests prove their score        |
| Evals — 10               | All 40 supplied intents, independent source-data checks, 17 completed orders in baseline, measured calls/latency/cost, four honestly documented failures                        | Repeat with a real LLM; report its actual results and quota/cost limitations |
| Engineering — 10         | README, architecture, walkthrough, Docker, CI, reproducible tests and Inspector script                                                                                          | User-owned public repo and production deployment                             |
| Bonus — up to 30         | Live time-of-day safe recommendations, safe remembered orders, speech input/output on supported browsers, some Hinglish constraints                                             | Physical microphone check; live judge demonstration determines bonus         |

Current automated suite: **49 passing tests**. Desktop/mobile ordering flow and official Inspector CLI checks pass. The strengthened offline evaluator reports **36/40**, **zero measured constraint violations**, and **17 completed simulated orders**. The four strict sample failures are unavailable exact food matches; they are not relabelled as successful orders.

No real-provider evaluation is claimed until a valid user-owned key is configured and the report is generated. No 100/100 claim is justified before judge review.

Latest live verification: the configured Groq GPT-OSS 120B key passed the real tool-calling check. After fixing nullable optional arguments and search guidance, the three-intent live smoke run passed 2/3, with zero measured constraint violations; the remaining case was blocked by the free-provider rate limit. See `docs/provider-check.json` and `docs/eval-smoke.json`. This is not the required full 25+ intent LLM evaluation, which remains outstanding. The updated app was verified on port 3101.

Latest UI and reliability checks: [VERIFICATION.md](VERIFICATION.md).
