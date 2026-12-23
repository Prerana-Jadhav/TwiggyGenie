# Free model setup

The selected preset is Groq’s free tier with **`openai/gpt-oss-120b`**, OpenAI’s open-weight model hosted by Groq. This is a Groq account key, not an OpenAI API subscription or a ChatGPT login.

1. Create/sign into a free Groq account at https://console.groq.com/keys.
2. Create an API key and put it only in `C:\TwiggyGenie\.env`:

```dotenv
LLM_API_KEY=your_groq_key
LLM_BASE_URL=https://api.groq.com/openai/v1
LLM_MODEL=openai/gpt-oss-120b
LLM_MIN_INTERVAL_MS=7000
```

3. Restart the server with `npm.cmd start`.
4. Run `npm.cmd run llm:check`. This makes one tiny real-provider tool-calling request and saves a report without storing the key.
5. Verify that `/api/health` and the interface say `llm` / “Genie is online”. Then run `npm.cmd run eval` for the actual agent evaluation.

For a small smoke run before spending the free quota:

```powershell
$env:EVAL_LIMIT = "3"
$env:EVAL_OUTPUT = "docs/eval-smoke.json"
npm.cmd run eval
Remove-Item Env:EVAL_LIMIT
Remove-Item Env:EVAL_OUTPUT
```

A three-intent smoke run does **not** satisfy the minimum 25-intent evaluation requirement. The default evaluation runs all 40 and preserves a separate offline/LLM report.

Free-tier request and token quotas apply to the account. The exact current limits are on your account’s limits page; do not assume that request pacing alone avoids token/day limits. A complete 40-intent tool loop may span multiple quota windows. The app retries once on a short rate-limit delay and otherwise reports the limit honestly. There is no automatic fallback to a paid provider.

Only if your account is confirmed to be on the free plan, set both `LLM_INPUT_USD_PER_MILLION=0` and `LLM_OUTPUT_USD_PER_MILLION=0` for zero-price evaluation reporting. Otherwise use actual prices, or leave them blank to report unknown cost. Provider failures also make total cost unknown rather than falsely zero.

Never commit `.env` or paste the key into chat. `.env` is ignored by Git. Physical microphone testing and real-model multi-turn walkthroughs remain manual checks after configuration.

References checked December 21, 2026: [Groq OpenAI compatibility](https://console.groq.com/docs/openai), [tool calling](https://console.groq.com/docs/tool-use/overview), [model catalogue](https://console.groq.com/docs/models), [account rate limits](https://console.groq.com/docs/rate-limits).
