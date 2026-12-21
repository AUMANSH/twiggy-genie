# Five-minute walkthrough

Use the [public site](https://twiggy-genie-two.vercel.app) in a fresh private window. All transactions are simulated.

## 1. Give Genie a difficult request

Keep Bengaluru and Vegetarian. Add Peanut under **My preferences → Edit**.

> Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian.

Expand **tool calls**. The cart check is followed by restaurant search, an LFM2.5-350M tool proposal, menu verification, an add and a preview. The model runs on the server and can only request a sorted search or a matching restaurant's menu. Read the arguments in the trace. With the supplied data and city centre location, one matching result is D2114 at Sweet Corner 85, ₹272 and 18 minutes. The preview has not created an order.

> Make it two.

For that ₹272 dish, two servings cost ₹544. This violates both the original limit and the default profile budget. Genie keeps one serving and invalidates the conversation's pending yes. A stray “yes” cannot submit it. Use **Review cart** to get a fresh confirmation.

## 2. Explain when Genie asks

Start a new chat. Try “something nice” or “make it two” with an empty cart. There is no specific target. Genie asks one question. Now raise the budget to ₹1,500 and ask for “spicy paneer”, followed by “swap the paneer for something less spicy”. The replacement is constrained to a lower spice score and the old line is removed only if validation succeeds.

The planner resolves a concrete food request into constraints. Browsing produces options. If the request implies a particular order, Genie stages a cart for review. An explicit affirmative is a separate transition. Read [the policy](../server/genie.js) and [the parser](../server/language.js).

## 3. Explain why a confirmation ID belongs in code

Call the MCP tools from the [README](../README.md). Copying an old ID after an edit, using another user's ID or retrying a redeemed ID fails even for a client that ignores the tool descriptions. These are server invariants. Try `node scripts/concurrency.js` for a live local demonstration.

For a high-value example, clear the cart, set ₹5,000 in Preferences and request “order 12 paneer butter masala”. Check the total exceeds ₹2,000. Confirm once. Explain why no order exists yet. Confirm again. Watch the simulated delivery change every 15 seconds. Open Orders to see the saved record.

Ten portions turned out to be a poor high-value test. On production the model requested a price sort and found ten portions for ₹1,840. The concurrency test now requests twelve and checks the actual total before it attempts simultaneous confirmations.

## 4. Show a real evaluation failure

Intent 15 asks for two chicken biryanis in Delhi. The city has no Biryani restaurant in this dataset. A general fallback could lose the chicken preference. The revised planner searches for two portions of chicken within the original diet, allergen, price and ETA limits. In production the simulated customer selected two chicken rolls for ₹184 and confirmed the preview. The original intent still counts as a miss. Run `pnpm eval:recovery` to exercise all five follow-ups.

An integration check also uncovered false version conflicts on larger production previews. The storage adapter requests the uncompressed representation and writes opaque bytes to preserve the ETag used for conditional checkout. An anonymous Chromium session and racing confirmation requests verified the fix.

## 5. Invite a friend and try weather suggestions

With an empty cart in Bengaluru, choose **Group order** and **Chaat Hub 1**. Create an invite link and open it in a separate browser profile. Add Mysore Masala Dosa as a guest. Wait for the host's cart to refresh, then review and confirm as the host. The guest sees the link close. An addition after a preview requires a fresh host approval.

Select **Weather picks** in an empty cart and show the temperature, observation time, Open-Meteo link and the model's tool call in the trace. Weather can change the ranking of eligible dishes. It cannot introduce a blocked dish. If the weather service cannot be reached, the answer explains the meal-time fallback.

## 6. Discuss limits

Tool schemas and storage protect the account. A third-party client still controls how it collects human consent. The model helps choose catalogue tools while the parser enforces a focused food vocabulary. Unfamiliar phrasing can require another turn. Menu labels cannot establish kitchen cross-contact safety. The simulator has no payment processor, dispatch partner or real delivery side effects.
