# Twiggy Genie

[Open the production app](https://twiggy-genie-two.vercel.app) · [Service health](https://twiggy-genie-two.vercel.app/api/health) · [Architecture](ARCHITECTURE.md) · [Walkthrough](docs/WALKTHROUGH.md)

Genie stages orders from 120 restaurants and 3,000 dishes in Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune. Use the browser or connect an MCP client to the same commerce tools. **All orders and deliveries are simulated. There is no charge.**

## Try it in a private window

1. Open the app. Each new browser gets an isolated guest cart. The default location is Bengaluru city centre, the diet is vegetarian and the budget is ₹500.
2. Ask “Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I’m vegetarian.” Expand the tool calls. Check the dish, quantity, price, address and ETA.
3. Ask “make it two” to exercise the budget check. Use **Review cart** for a fresh preview. Say “yes” to confirm and watch the live status update. A separate confirmation is required above ₹2,000.
4. For a saved account, choose **Sign in → Create account**. Use any unused test email and a unique password of at least ten characters. To test login, sign out and sign back in. Guest and registered carts are separate. Signup carries over your preferences. No shared password is needed or published.

A browser profile stores one delivery city, an address, optional delivery coordinates, one diet, excluded allergens and a hard order cap. Menu filtering uses the supplied labels. Kitchen cross-contact information is unavailable.

### Order with friends

Choose **Group order**, select a restaurant and click **Create invite link**. Copy the link into a second private browser session. The visitor can use a nickname, filter the menu and add dishes. The host sees contributions in the live cart and uses **Review cart** to check out. A new contribution cancels a previous preview.

Share the link privately. Anyone with it can see shared items, recent nicknames and remaining allowance. Each addition must fit the host's budget and both the host's and contributor's saved diet and allergens. Each person should check their own preferences. Members cannot use the link to see the delivery address or place the order. Links end after two hours, on checkout, when the host ends sharing or clears the cart, or when the host changes profile settings.

### Try weather picks and model tool calls

Choose **Weather picks** or ask “What should I eat in this weather?” Genie ranks eligible dishes using the current conditions at your city centre and the local meal time in India. The result includes a timestamp and a link to [Open-Meteo](https://open-meteo.com/en/docs). If conditions are unavailable, Genie says so and uses meal time. No delivery address is sent to the weather service.

Try “Show me dosa” and expand **tool calls**. On eligible searches [LiquidAI LFM2.5-350M](https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF) proposes an MCP menu lookup or a sorted restaurant search. Genie validates and runs that call against filtered results. The trace shows the model, tool, arguments and elapsed time. Simple cart edits and approvals stay in code. A cold instance can take several seconds to load the model. If inference is unavailable the trace shows **Catalogue fallback**.

## Run locally

Use Node.js 24 and pnpm 11. The JSON catalogue is loaded when the service starts. SQLite creates `.local/twiggy.db` automatically. No external accounts or model keys are required.

```sh
git clone https://github.com/AUMANSH/twiggy-genie.git
cd twiggy-genie
pnpm install --frozen-lockfile
pnpm dev
```

Open [the local app](http://127.0.0.1:3000). See [.env.example](.env.example) for optional settings. For a local production build run `pnpm build` followed by `pnpm start`. Use one server at a time per port.

Vercel enables CPU inference by default. To use the same model locally, add `TWIGGY_LLM=on` to `.env.local`, run `pnpm model:fetch` and restart the app. The download is about 229 MB and checked against a pinned digest. The weights stay outside Git. Without local opt-in, development uses the catalogue rules. To enable inference for command-line evaluations, set `TWIGGY_LLM=on` in the calling shell. See the [model card and license](https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF) before redistributing or deploying the weights elsewhere.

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
| `POST` or `DELETE /api/group` | Host creates a link with `{"restaurant_id":"R001"}` or ends sharing |
| `POST /api/group/view`, `POST /api/group/add` | Send `invite` in JSON. To add, supply `dish_id` and optionally `name` and `quantity` |
| `POST /api/orders/preview`, `POST /api/orders` | Two-phase checkout with the same confirmation logic |
| `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel` | Own order history, status and cancellation |
| `GET /api/orders/:id/events`, `POST /api/chat` | Live SSE. Chat body is `{"message":"show me dosa"}` |

Use JSON for POST and PATCH, including `{}` for empty arguments. Protected REST endpoints accept the browser session or an eval bearer token. A personal MCP token is scoped to `/mcp`.

## Validation

```sh
pnpm test
pnpm smoke
pnpm eval
pnpm eval:recovery
node scripts/smoke.js https://twiggy-genie-two.vercel.app
node scripts/concurrency.js https://twiggy-genie-two.vercel.app
node scripts/eval.js https://twiggy-genie-two.vercel.app
node scripts/recovery.js https://twiggy-genie-two.vercel.app
pnpm exec playwright install chromium --only-shell
node scripts/browser.js https://twiggy-genie-two.vercel.app
node scripts/group-browser.js https://twiggy-genie-two.vercel.app
```

The local test server uses an isolated in-memory SQLite database. The SDK smoke script opens two real Streamable HTTP connections. Browser tests run in fresh Chromium contexts and check preferences, cart preview, placement, SSE, cancellation, history and reload. The group script uses separate host and guest contexts and checks the live weather credit and LFM trace. It needs online access and enabled inference. Remote scripts create disposable simulated accounts. The 23 regression tests include lifecycle transitions, concurrent approvals, profile isolation, malicious descriptions, group scope, route rewrites, weather ranking and model call validation.

### Eval results · December 21, 2026

| Run | Strict successes | Detected violations | Mean tool calls | Mean latency | LLM calls / fallbacks | External model fees per task |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Local, rules only, no typing delay | 35/40 | 0 | 4.20 | 5.22 ms | 0 / 0 | $0 |
| Production, CPU model enabled | 35/40 | 0 | 4.60 | 3,927.70 ms | 17 / 0 | $0 |

[Per-intent results](docs/features-evaluation.csv) · [Earlier runs before model integration](docs/evaluation.csv)

[scripts/eval.js](scripts/eval.js) posts the original 40 profiles and messages over HTTP, reads the streamed tool calls and checks the resulting offers, carts and orders against the original catalogue. It sends a separate “yes” after a preview. Time includes the chat stream and any follow-up confirmation. Account creation and the final order history check are excluded. One verification GET was retried in production. The script never automatically retries a mutation. The report is written to `.local/eval.json`. Model inference uses hosting CPU, memory and bandwidth. These costs are excluded from the external model fee.

**Five recovery scenarios passed separately on production and locally.** [scripts/recovery.js](scripts/recovery.js) starts from each original request, requires an empty cart and no pending approval, then simulates the customer choosing an available alternative and confirming its preview. The strict evaluation still counts all five as misses. The catalogue and original expected outcomes are unchanged.

| Intent | Why exact fulfilment failed | What the follow-up exercised on Vercel |
| --- | --- | --- |
| 5 | Pune has no paneer biryani. The office request allows only ₹400 for ten. | Genie quoted ₹1,840 for ten of the cheapest paneer alternative. The customer chose two servings for ₹368. A separate ₹2,280 order after an explicit profile change required two approvals. |
| 15, 29 | Delhi and Pune have no chicken biryani. | The customer could keep two portions and chicken, choosing two chicken rolls for ₹184 in Delhi or two butter chicken portions for ₹456 in Pune. |
| 20 | Mumbai has no dessert listing. | Genie labelled the alternatives as savoury. The customer chose pani puri for ₹136 with the tree nut exclusion in force. |
| 34 | Hyderabad has no dessert listing and even the cheapest eligible alternative costs ₹184. | The customer explicitly asked for savoury food under ₹200 before selecting a ₹184 dosa. The original ₹150 request added nothing. |

The strict suite checks diet, allergens, budget, city, open restaurants and premature placement. Task-specific checks include delivery time and spice, quantity, dessert category, clarification and confirmation. The sample contains repeated patterns and gives no guarantee about hidden tasks.

## Feature status and limitations

| Area | Status |
| --- | --- |
| Commerce and identity | Guest access, registration, sign-in, profile, menus, filtering, live cart, confirmation, cancellation and simulated delivery |
| MCP | Eight typed tools with bearer auth. Verified with the official SDK and MCP Inspector against production |
| Genie | Streaming SSE, LFM tool selection, expandable trace, follow-up edits, milder swaps, consent-based alternatives and fresh confirmation on reorder |
| Extras | Group links, weather and meal-time suggestions, common Hinglish phrases, optional speech recognition and read-aloud, order updates in chat |
| Limits | One restaurant per cart and one requested dish per turn. Rules extract hard constraints and render replies. Unusual wording can require clarification. Guests can add to a group, and only its host controls checkout |

Try “kuch teekha 300 ke andar, bina peanuts” or “surprise me”. The microphone fills the text field for review. The speaker toggles spoken replies. Speech availability and processing depend on the browser and permissions. Microphone capture was not verified by the headless browser tests.

## Hosting

Vercel builds the linked public repository from `main`. The [production domain](https://twiggy-genie-two.vercel.app) stays assigned to production releases. There is no five-day shutdown timer. Continued access depends on the account, quotas and provider availability. [Vercel's deployment retention rules](https://vercel.com/docs/deployment-retention) cover the production alias.

To deploy another copy, import the repo into Vercel, use Node 24 with the Vite preset, connect a **private** Vercel Blob store to Production, and deploy. A local SQLite file cannot persist between serverless invocations. Registered accounts have no application-set deletion timer. Guest and eval records in cloud storage expire 30 days after their last write. Session expiry and anonymous-data retention are independent of the public URL.

## AI usage log

- Codex assisted with the application design, Node and React implementation, schema and guardrail design, tests, debugging, deployment and documentation.
- The built-in image generator created the illustrative [food photography](docs/photography.md) and [Genie and shopping bag](docs/mascot.md). These files contain the prompts. The SVG logo and layout are authored in code.
- The supplied [dataset](data/README.md) provides restaurant and dish facts. The sample intents are test fixtures only. The deployed app uses [node-llama-cpp](https://node-llama-cpp.withcat.ai/guide/grammar) to run the Q4_K_M model beside the official MCP SDK client. The model sees a bounded customer message and eligible menu fields. It has no access to restaurant descriptions, auth tokens or checkout tools. The server sends no chat to an external model API.
