# Twiggy Genie

[Open the production app](https://twiggy-genie-two.vercel.app) · [Service health](https://twiggy-genie-two.vercel.app/api/health) · [Architecture](ARCHITECTURE.md) · [Walkthrough](docs/WALKTHROUGH.md)

Genie stages orders from 120 restaurants and 3,000 dishes in Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune. Use the browser or connect an MCP client to the same commerce tools. **All orders and deliveries are simulated. There is no charge.**

## Try it in a private window

1. Open the app. Each new browser gets an isolated guest cart. The default location is Bengaluru city centre, the diet is vegetarian and the budget is ₹500.
2. Ask “Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I’m vegetarian.” Expand the tool calls. Check the dish, quantity, price, address and ETA.
3. Ask “make it two” to exercise the budget check. Use **Review cart** for a fresh preview. Say “yes” to confirm and watch the live status update. A separate confirmation is required above ₹2,000.
4. For a saved account, choose **Sign in → Create account**. Use any unused test email and a unique password of at least ten characters. To test login, sign out and sign back in. Guest and registered carts are separate. Signup carries over your preferences. No shared password is needed or published.

A browser profile stores one delivery city, an address, optional delivery coordinates, one diet, excluded allergens and a hard order cap. Menu filtering uses the supplied labels. Kitchen cross-contact information is unavailable.

## Run locally

Use Node.js 24 and pnpm 11. The JSON catalogue is loaded when the service starts. SQLite creates `.local/twiggy.db` automatically. No external accounts or model keys are required.

```sh
git clone https://github.com/AUMANSH/twiggy-genie.git
cd twiggy-genie
pnpm install --frozen-lockfile
pnpm dev
```

Open [the local app](http://127.0.0.1:3000). See [.env.example](.env.example) for optional settings. For a local production build run `pnpm build` followed by `pnpm start`. Use one server at a time per port.

## Connect to MCP

| Setting | Value |
| --- | --- |
| Transport | Streamable HTTP, stateless |
| Remote URL | `https://twiggy-genie-two.vercel.app/mcp` |
| Local URL | `http://127.0.0.1:3000/mcp` |
| Request header | `Authorization: Bearer <token>` |
| Lifetime | Seven days. Never put the token in a query string or commit it |

To share your registered cart with a client, sign in, open **Your account** from the top right and select **New token**. Copy it into the client's bearer field. Generating another token replaces the previous personal MCP token. **Revoke** immediately invalidates it. Return focus to the app to refresh your saved cart.

For automated tests, `POST /api/eval/token` creates a fresh isolated user every time. It returns exactly `{"token":"..."}`. The following commands work in a POSIX shell with curl, Node and pnpm. The same JSON can be posted from any HTTP client.

```sh
BASE=https://twiggy-genie-two.vercel.app
TOKEN=$(curl -fsS "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -p "JSON.parse(require('node:fs').readFileSync(0,'utf8')).token")
pnpm --package=@modelcontextprotocol/inspector@2.20.0 dlx mcp-inspector --cli \
  "$BASE/mcp" --transport http --header "Authorization: Bearer $TOKEN" --method tools/list
```

PowerShell equivalent for a live call with the [official Inspector CLI](https://github.com/modelcontextprotocol/inspector/blob/main/clients/cli/README.md) follows.

```powershell
$Base = 'https://twiggy-genie-two.vercel.app'
$Body = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$Token = (Invoke-RestMethod -Uri "$Base/api/eval/token" -Method Post -ContentType 'application/json' -Body $Body).token
pnpm --package=@modelcontextprotocol/inspector@2.20.0 dlx mcp-inspector --cli "$Base/mcp" --transport http --header "Authorization: Bearer $Token" --method tools/call --tool-name view_cart
```

The profile accepts `veg`, `jain`, `eggetarian` or `nonveg`. The last setting permits all dietary categories. Supported exclusions include `peanut`, `tree_nut`, `dairy`, `egg`, `gluten`, `shellfish`, `soy` and `fish`. Unknown labels are rejected. Fish is an extra precaution based on the dish name. Eggetarian includes vegetarian and egg dishes. Jain requires a vegetarian item with the supplied Jain flag.

### Tool sequence

All eight tools publish Zod-derived input and output schemas. Success returns structured content and a JSON text equivalent. A failed tool call has `isError: true`. Use the same token throughout.

| Name | Example arguments | Result |
| --- | --- | --- |
| `search_restaurants` | `{"city":"Bengaluru","min_spice":4,"max_price":299,"max_eta_minutes":30,"veg":true}` | Open matching restaurants and one matching dish each |
| `get_menu` | `{"restaurant_id":"R085","dish":"dosa"}` | Menu filtered by the profile |
| `add_to_cart` | `{"dish_id":"D2114","quantity":1}` | Validated updated cart. Use `operation: "set"`, `operation: "remove"` or `replace_dish_id` to edit |
| `view_cart` | `{}` | Items, subtotals, total, budget and ETA |
| `preview_order` | `{}` | Snapshot, five-minute expiry and `confirmation_id`. Show the preview and ask for approval |
| `place_order` | `{"confirmation_id":"<from preview>"}` | Only after yes. If `placed` is false, ask again and use the new ID only after another yes |
| `track_order` | `{"order_id":"<from placement>"}` | Current simulated status. Omit ID to use the latest order |
| `cancel_order` | `{"order_id":"<from placement>"}` | Cancel before dispatch |

Other filters include `query`, `dish`, `cuisine`, `diet`, `veg_type`, `allergens`, `min_price`, `min_rating`, `max_spice`, `open_only`, `sort` and `limit`. Prices are rupees per serving in search. The full cart must fit the profile budget. The app uses the city centre unless both coordinates are supplied.

### HTTP API

| Request | Purpose |
| --- | --- |
| `GET /api/health`, `POST /api/eval/token`, `POST /api/guest` | Public seed health and disposable sessions |
| `POST /api/auth/signup`, `/api/auth/login`, `/api/auth/logout` | Cookie login. Signup and login use email and password. Signup accepts optional profile |
| `POST` or `DELETE /api/auth/token` | Registered user's personal MCP credential |
| `GET /api/me`, `GET` or `PATCH /api/profile` | State and delivery preferences |
| `GET /api/restaurants`, `GET /api/restaurants/:id/menu` | Filtered catalogue |
| `GET`, `POST` or `DELETE /api/cart` | View, edit or clear |
| `POST /api/orders/preview`, `POST /api/orders` | Two-phase checkout with the same confirmation logic |
| `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel` | Own order history, status and cancellation |
| `GET /api/orders/:id/events`, `POST /api/chat` | Live SSE. Chat body is `{"message":"show me dosa"}` |

Use JSON for POST and PATCH, including `{}` for empty arguments. Protected REST endpoints accept the browser session or an eval bearer token. A personal MCP token is scoped to `/mcp`.

## Validation

```sh
pnpm test
pnpm smoke
pnpm eval
node scripts/smoke.js https://twiggy-genie-two.vercel.app
node scripts/concurrency.js https://twiggy-genie-two.vercel.app
node scripts/eval.js https://twiggy-genie-two.vercel.app
pnpm exec playwright install chromium --only-shell
node scripts/browser.js https://twiggy-genie-two.vercel.app
```

The local test server uses an isolated in-memory SQLite database. The SDK smoke script opens two real Streamable HTTP connections. The browser test uses a fresh Chromium context and checks preferences, cart preview, placement, SSE, cancellation, history and reload. Remote scripts create disposable simulated accounts. The 17 regression tests include all lifecycle transitions, two concurrent approvals, personal token revocation, profile isolation and actual injected restaurant data.

### Eval results · December 21, 2026

| Run | Success | Detected constraint violations | Mean calls | Mean latency | Model cost per task |
| --- | ---: | ---: | ---: | ---: | ---: |
| Local, no typing delay | 35/40 | 0 | 3.95 | 25.57 ms | $0 |
| Vercel, run 1 | 34/40 | 0 | 3.80 | 1,574.20 ms | $0 |
| Vercel, run 2 | 34/40 | 0 | 3.95 | 1,121.85 ms | $0 |
| Vercel, final run | 35/40 | 0 | 3.95 | 1,170.67 ms | $0 |

[Per-intent results](docs/evaluation.csv) include all four runs. [scripts/eval.js](scripts/eval.js) posts each of the 40 original profiles and messages over HTTP, reads actual tool traces and replies, checks the original menu labels and confirms successful previews in a subsequent turn. It verifies order history separately. Latency includes the chat turn through the end of the stream and any follow-up yes, excluding account setup and the final audit read. Calls include the follow-up. The deterministic planner incurs no LLM token cost. Hosting and network costs are outside the metric.

The suite counts an unfulfilled specific order as a miss even when declining is safe. It checks offered alternatives, cart items and orders against the budget, diet, allergen, city and open flags. Extra task checks include the spicy order's ETA, quantity, dessert category, clarifying question and confirmation. The supplied 40 intents repeat several patterns. These results cannot establish performance on the hidden tasks.

- **5** requests ten paneer biryanis in Pune with a ₹400 profile cap. There is no matching restaurant and ₹40 per serving is insufficient. The order cannot reach a second confirmation. The high-value flow is tested separately on a feasible cart.
- **15 and 29** ask for chicken biryani in Delhi and Pune. Neither city has a Biryani restaurant in the seed. Genie offers alternatives and waits for a choice.
- **20 and 34** ask for a dessert under ₹150 in Mumbai and Hyderabad. Neither city has a Desserts listing.
- A network fetch failed on intent 8 in the first production run and during the verification of 24 in the second. Both are counted as misses. The final harness retries a failed verification GET once, never a mutation. The final production run used zero retries. Detailed output is written to `.local/eval.json`.

## Feature status and limitations

| Area | Status |
| --- | --- |
| Commerce and identity | Guest access, registration, sign-in, profile, menus, filtering, live cart, confirmation, cancellation and simulated delivery |
| MCP | Eight typed tools with bearer auth. Verified with the official SDK and MCP Inspector against production |
| Genie | Streaming SSE, expandable tool trace, follow-up edits, lighter swaps, refusal and alternatives, fresh confirmation on reorder |
| Extras | Common Hinglish phrases, optional speech recognition and read-aloud, time-of-day picks in India, order updates in chat |
| Limits | One restaurant per cart and one requested dish per turn. Grammar-based language understanding can miss unusual wording. No shared group cart, weather integration or general-purpose LLM |

Try “kuch teekha 300 ke andar, bina peanuts” or “surprise me”. The microphone fills the text field for review. The speaker toggles spoken replies. Speech availability and processing depend on the browser and permissions. Microphone capture was not verified by the headless browser tests.

## Hosting

Vercel builds the linked public repository from `main`. The [production domain](https://twiggy-genie-two.vercel.app) stays assigned to production releases. There is no five-day shutdown timer. Continued access depends on the account, quotas and provider availability. [Vercel's deployment retention rules](https://vercel.com/docs/deployment-retention) cover the production alias.

To deploy another copy, import the repo into Vercel, use Node 24 with the Vite preset, connect a **private** Vercel Blob store to Production, and deploy. A local SQLite file cannot persist between serverless invocations. Registered accounts have no application-set deletion timer. Guest and eval records in cloud storage expire 30 days after their last write. Session expiry and anonymous-data retention are independent of the public URL.

## AI usage log

- Codex assisted with the application design, Node and React implementation, schema and guardrail design, tests, debugging, deployment and documentation.
- The built-in image generator created the illustrative [food photography](docs/photography.md) and [Genie and shopping bag](docs/mascot.md). These files contain the prompts. The SVG logo and layout are authored in code.
- The supplied [dataset](data/README.md) provides restaurant and dish facts. Sample intents are read by the eval runner only. The deployed agent uses a local language parser and an official MCP SDK client. No model service receives chat messages or restaurant descriptions.
