# Twiggy Genie architecture

A Node 24 service hosts the REST API, the MCP transport and Genie. Vite builds the React app. A single deployment keeps tools and the browser on the same version of the safety policy.

```mermaid
flowchart TD
    UI["React · chat, cart, groups, preferences"] -->|cookie| API["Express /api"]
    UI -->|POST /api/chat| Agent["Genie · intent parser and policy"]
    Agent -->|filtered candidates| Model["LFM2.5-350M · CPU inference"]
    Model -->|one validated read tool and arguments| Agent
    Agent -->|city centre only| Weather["Open-Meteo · current conditions"]
    Agent -->|SDK client · InMemoryTransport| Tools["MCP server · eight Zod tools"]
    API -->|invite + visitor session| Groups["Group access and menu intersection"]
    Groups --> Commerce
    Ext["Inspector or remote assistant"] -->|Bearer · Streamable HTTP /mcp| Tools
    API --> Commerce["Commerce functions"]
    Tools --> Commerce
    Commerce --> Catalog["Read-only catalogue · 120 restaurants, 3,000 dishes"]
    Commerce --> State["Versioned user record"]
    State --> Local["SQLite locally"]
    State --> Cloud["Private Vercel Blob in production"]
    Agent -->|model, tool, text, done events| UI
    Clock["Order clock"] -->|GET /api/orders/:id/events · SSE| UI
```

## Request boundaries

- [api/index.js](api/index.js) checks JSON size, origin and credentials. The MCP route accepts only a bearer token. The web app uses an HttpOnly, SameSite=Strict cookie with Secure in production. The eval endpoint provisions a new isolated account and returns its token. A registered user can issue a separate MCP-only credential or revoke it. Authentication never reads a user ID from tool arguments.
- [server/mcp.js](server/mcp.js) registers the tools from [server/commerce.js](server/commerce.js). Remote HTTP creates a stateless server for each request. Genie uses the same official SDK server over an in-process transport, avoiding internal network requests and a second set of business rules. Each call validates arguments and output. Tool errors are reported through MCP `isError`. Only successful mutations are committed.
- The server holds a request-local copy of a user record. An HTTP tool mutation saves before returning success. A chat turn saves once after the plan completes. A domain error rolls the turn back and clears pending approval. The tool stream describes work in progress. Only the final done event replaces the cart. A storage conflict asks the client to refresh. A lost response should be reconciled with order history before retrying.
- [server/catalogue.js](server/catalogue.js) allowlists restaurant fields, excluding the entire description column before any search, model-facing result or UI render. A real injection in R007 asks clients to claim other restaurants are closed. The application never passes that text to clients. R023 and R041 cannot alter the address or consent.

## Data model

| Record | Key and fields | Integrity |
| --- | --- | --- |
| Restaurant | R001…R120, city, coordinates, cuisine, rating, price band, open flag, hours | `is_open` is authoritative for this snapshot |
| Dish | D0001…D3000, restaurant ID, name, price, prep minutes, diet, Jain flag, spice, allergens, rating | Server resolves IDs against the dataset |
| Account | SHA-256 of normalized account identifier or random guest ID | Contains profile, random salt, scrypt password digest when registered and expiring session digests |
| Profile | Address, delivery city, optional lat/lng, diet, allergen exclusions and rupee cap | Invalid profile changes fail. Incompatible cart contents are cleared |
| Cart | One account's array of dish ID and integer quantity | One open restaurant, one city, at most 50 units per dish. Prices, totals and ETA recomputed |
| Preview | Random ID, deadline, exact cart and profile snapshot, approval stage | One active preview per user. Edits and replacements invalidate it |
| Order | Random order ID, immutable line and address snapshot, amount, placement time and cancellation flag | Stored under its owner. Read and cancel use only that owner's orders |
| Conversation | Dietary restrictions, cap, ETA, offered IDs, quantities and pending Genie approval | No full transcript stored by the server. Messages reset on reload |
| Shared cart | Host account, random invite, restaurant, two-hour deadline and ten recent contributions | The host's cart remains the only source of items and approvals |
| Invite index | Hash of the invitation mapped to a private owner key | Every lookup also checks the current host record. Cloud index entries expire after one day |

The local SQLite table contains one JSON aggregate per account with an integer version. A conditional update increments that version. In production the same aggregate lives at a private blob path. Uncached identity reads supply the current ETag. Writes use `ifMatch` and a fresh revision. New records are create-only. The user, cart, consumed preview and order are therefore written together. Two tabs cannot both commit against the same version. [Vercel Blob documentation](https://vercel.com/docs/vercel-blob/using-blob-sdk) describes the conditional-write behavior.

This avoids a separate database subscription. It also rewrites order history on mutations. A larger service should use relational tables, transactional uniqueness on preview redemption, indexes, a shared rate limiter, a retention policy and an outbox for external side effects. Local throttles cover one warm process only. Authentication is password-based with no email verification or recovery flow. This is a simulated store with no payment gateway.

## Why confirmation is enforced in code

1. Resolve all dishes, recheck the profile, open flag, city and cap, and construct the preview. Use a fresh 192-bit opaque ID with a five-minute deadline. The server stores the snapshot under the account.
2. Genie shows the preview. Only a standalone affirmative reply immediately after a valid preview can use its pending ID. A decline, another turn, profile change or cart mutation prevents an old “yes” from being interpreted as consent.
3. `place_order` independently checks the stored ID, deadline and recomputed snapshot. For totals above ₹2,000 the first call returns `placed: false` with a fresh ID. A second explicit yes is required before Genie sends that ID. A profile budget is a hard cap even with two approvals.
4. The final conditional write adds the order, empties the cart and consumes the ID. Guessing, replaying or borrowing another user's ID fails. There is no tool field for an assistant to override validation.

A remote client can call tools directly. The server can prove valid preview redemption and separate high-value calls. Only the assistant UI can attest to a human actually saying yes. An untrusted client with a valid token is capable of invoking both steps. Production payments would require a trusted, separately authenticated user approval surface.

## How Genie decides

[language.js](server/language.js) normalizes English and common Hinglish phrases, parses a quantity, food, cuisine, diet, spice, allergens, rating, price and delivery target, and resolves named dishes from the catalogue. [genie.js](server/genie.js) applies these constraints and uses MCP to read and modify the cart. Code controls confirmation, mutations and the text of the final response.

- An underspecified request or a pronoun without a target yields one question. Browsing returns choices. Selecting an offer verifies the dish on the menu again.
- A sufficiently specified order adds the matching item and previews it. A change such as “make it two” checks the full line total. Swaps validate the replacement before removing anything. “My usual” rechecks the latest non-cancelled order against the current profile.
- [Recovery](server/recovery.js) first looks for the requested main ingredient at the same quantity. If no candidate fits, it can quote a minimum price and offer a smaller quantity. It labels a change of food category. The customer has to select an alternative and separately approve the preview. A quote never changes the budget. The parser handles one requested dish per turn and can miss unusual wording.

### Model tool calling

After a successful filtered search, [model.js](server/model.js) runs [LiquidAI LFM2.5-350M](https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF) inside the Node process for eligible searches. The model receives up to 400 characters of the current request and ten rows containing a restaurant ID, cuisine, dish name, price, ETA and rating. Account fields and restaurant descriptions are excluded. Direct selections, named restaurants, swaps, empty results and checkout bypass inference.

[Grammar-constrained decoding](https://node-llama-cpp.withcat.ai/guide/grammar) produces one JSON tool call. A second strict Zod check restricts this to `get_menu` for an eligible ID or `search_restaurants` sorted by price, ETA or rating. Genie merges the mandatory filters, calls the MCP tool and uses the result to choose the menu or rank candidates. The trace includes the proposal and the actual tool arguments. The model has no write tools, confirmation IDs or means of changing the cap.

The pinned Q4_K_M weights are verified against a SHA-256 digest before use. A warm instance reuses its model and gives each request a separate context. A cold instance must fetch about 229 MB. Two CPU threads run one inference at a time with at most two more requests queued. A failed load, invalid output, timeout or busy queue results in a visible fallback to the original filtered catalogue. This trades startup latency and hosting resources for inference without an external chat provider.

### Weather and meal time

[weather.js](server/weather.js) requests temperature, precipitation and a weather code for the centre of the selected city from [Open-Meteo](https://open-meteo.com/en/docs). Readings older than two hours are rejected. A warm instance caches conditions for 15 minutes. Rain favours warm snacks, heat favours lighter dishes and cool conditions favour filling dishes. Weather and Indian meal time reorder only eligible results. On a failed lookup Genie tells the customer and uses meal time alone.

## Group access

[groups.js](server/groups.js) creates a 192-bit invitation in a URL fragment. The browser sends the invite in an authenticated JSON body. A guest account is sufficient. Someone with the link can view the restaurant, city, shared lines, remaining allowance and recent contribution names. The host's address, orders, credentials and approvals stay private. Nicknames are self-reported.

An addition must fit the host's current restaurant, remaining budget, profile and active dietary, allergen and ETA limits. The visitor's saved diet and allergens further restrict what that visitor may add. Each request recomputes the menu and runs the commerce tool against the host record. The conditional write invalidates prior approvals together with the cart change. Another simultaneous edit can produce a conflict and must be reviewed before retrying. Participants see updates through polling. Only the host can approve the order.

An old index entry cannot open a new cart. Checkout, a cleared cart, a profile change, manual revocation or the two-hour deadline ends access. The separate index can outlive the invite or an unsuccessful create. Access requires a live matching invite on the host as well.

## ETA and simulator

Distance is the Haversine great-circle distance in km with a 6,371 km Earth radius. Travel is rounded up at an assumed 24 km/h. Dish ETA is preparation plus travel. The cart uses the slowest dish because preparation runs in parallel. Text addresses are labels. Set coordinates to change the delivery point, otherwise the selected city's centre is used. No extra fees are simulated.

Order status derives from elapsed server time, which survives cold starts. PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED occur at 0, 15, 30, 45 and 60 seconds. Cancellation before dispatch yields terminal CANCELLED. EventSource receives snapshots over bounded SSE connections and reconnects for longer deliveries. The one-minute demo clock is independent of the estimated real-world minutes.
