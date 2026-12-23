# Five-minute walkthrough

1. Start the app at http://localhost:3100. Choose Bengaluru, vegetarian, peanut allergy, ₹500 budget.
2. Ask: `Something spicy under 300 in 30 minutes, no peanuts, vegetarian`. Expand the tool trace and safety receipt. Point out the backend checks and city-centre ETA estimate.
3. Say `make it two`. If the total exceeds the budget, show the refusal; otherwise show the updated quote. An earlier confirmation cannot be reused after this edit.
4. Try `egg fried rice please` with an egg allergy in the profile. No unsafe dish should enter the cart.
5. Start over with `clear my cart`, say `approve budget 400`, then ask `a mild vegetarian dinner under 400`. Review the full quote, click yes, and show live simulated tracking and an empty cart after placement.
6. Click a live time-of-day recommendation, clear the table, and ask `my usual` after a completed order. Show that the remembered meal gets a fresh safety check and quote.
7. Show the official Inspector report and external MCP connection settings and `npm.cmd test`, including the real SDK client test.
8. Open `docs/eval-results.json`. Explain the 36/40 offline baseline, the four missing-match failures and why these are not reported as successful orders.

## Questions to be ready for

**Why is confirmation in code?** Expiry, user ownership, exact cart binding and replay prevention require persistent transactional checks. The model has no authority to perform `place_order` in the web agent.

**When do you ask versus act?** Act only on safe, explicit constraints; ask on ambiguous dish requests, unavailable exact matches, budget increases and high-value approval. Never silently weaken profile restrictions.

**One issue found and corrected?** The real MCP SDK client rejected the first output-schema implementation. Concrete typed output schemas fixed interoperability. Another regression test verifies that moving from spicy to mild removes the conflicting older spice minimum.

**What did not work in the evaluation?** Chicken-biryani requests in Delhi/Pune and dessert requests in Mumbai/Hyderabad had no exact recognized safe catalogue match. The baseline asks for permission to change the dish; the evaluator honestly marks those requests as failures against its expected preview.

**What remains?** Real-provider evaluation, physical microphone checks, public deployment and a newly created public GitHub repository. Do not describe the offline parser as an LLM.
