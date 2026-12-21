# Five-minute walkthrough

Use the [public site](https://twiggy-genie-two.vercel.app) in a fresh private window. All transactions are simulated.

## 1. Give Genie a difficult request

Keep Bengaluru and Vegetarian. Add Peanut under **My preferences → Edit**.

> Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian.

Expand **tool calls**. The cart check is followed by restaurant search, menu verification, an add and a preview. With the supplied data and city centre location, one matching result is D2114 at Sweet Corner 85, ₹272 and 18 minutes. The preview has not created an order.

> Make it two.

Two servings cost ₹544. This violates both the original limit and the default profile budget. Genie keeps one serving and invalidates the conversation's pending yes. A stray “yes” cannot submit it. Use **Review cart** to get a fresh confirmation.

## 2. Explain when Genie asks

Start a new chat. Try “something nice” or “make it two” with an empty cart. There is no specific target. Genie asks one question. Now raise the budget to ₹1,500 and ask for “spicy paneer”, followed by “swap the paneer for something less spicy”. The replacement is constrained to a lower spice score and the old line is removed only if validation succeeds.

The planner resolves a concrete food request into constraints. Browsing produces options. If the request implies a particular order, Genie stages a cart for review. An explicit affirmative is a separate transition. Read [the policy](../server/genie.js) and [the parser](../server/language.js).

## 3. Explain why a confirmation ID belongs in code

Call the MCP tools from the [README](../README.md). Copying an old ID after an edit, using another user's ID or retrying a redeemed ID fails even for a client that ignores the tool descriptions. These are server invariants. Try `node scripts/concurrency.js` for a live local demonstration.

For a high-value example, clear the cart, set ₹5,000 in Preferences and request “order 10 paneer butter masala”. Confirm once. Explain why no order exists yet. Confirm again. Watch the simulated delivery change every 15 seconds. Open Orders to see the saved record.

## 4. Show a real evaluation failure

Intent 15 asks for two chicken biryanis in Delhi. The city has no Biryani restaurant in this dataset. The first implementation returned a generic refusal. The revised planner runs a second search with the dish and cuisine removed, preserving the price per serving, allergy, diet and ETA limits. The user sees alternatives and must choose one. The eval still scores the original dish request as a miss. This avoids inflating fulfilment by silently substituting something else.

An integration check also uncovered false version conflicts on larger production previews. The storage adapter requests the uncompressed representation and writes opaque bytes to preserve the ETag used for conditional checkout. An anonymous Chromium session and racing confirmation requests verified the fix.

## 5. Discuss limits

Tool schemas and storage protect the account. A third-party client still controls how it collects human consent. The deterministic agent covers a focused food vocabulary and may need another turn for unfamiliar phrases. Menu labels cannot establish kitchen cross-contact safety. The simulator has no payment processor, dispatch partner or real delivery side effects.
