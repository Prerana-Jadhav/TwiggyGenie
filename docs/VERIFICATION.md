# Automated verification

The latest run passed 49 backend, MCP, approval, evaluator and model-adapter tests, plus 12 isolated browser scenarios. Run `npm.cmd test` and `npm.cmd run test:ui` to reproduce.

The browser audit covers onboarding, catalogue, live recommendations, contextual budget replies, preview before ordering, explicit confirmation, memory, stale confirmation removal, dietary menu blocks, profile edits, session reload, logout, and layouts at 390/768/1440 pixels. Evidence: `docs/ui-audit-results.json` and `docs/ui-audit.png`.

Additional failure checks verify provider quota failures preserve cart and budget state, and budget approvals can complete without an LLM call. Conditional statements such as “approve 5000 if delivery is free” do not silently authorize an unconditional increase.

Formatting checks pass and npm audit reports zero known vulnerabilities at verification time.

These checks use an isolated database and a deterministic planner or mocked provider for reproducibility. They do not establish arbitrary real-model accuracy, physical microphone behavior, or deployed infrastructure reliability. The existing live Groq smoke report still contains a free-tier quota failure; the complete real-model evaluation remains outstanding.
