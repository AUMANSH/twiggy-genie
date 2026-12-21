import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { api, start } from "../scripts/harness.js";
import { connect, smoke } from "../scripts/smoke.js";
import { simultaneous } from "../scripts/concurrency.js";
import { mealTime } from "../server/language.js";
let server, turn, token, request;
before(async () => {
  server = await start();
  ({ turn, token, request } = api(server.url));
});
after(() => server.close());
test("Streamable HTTP official MCP client", () => smoke(server.url));
test("simultaneous approvals make one order", () => simultaneous(server.url));
test("Dosa Junction sells desserts, so a dosa search needs a dish match", async () => {
  const t = await token({});
  const found = await turn(t, "show me dosa");
  assert.ok(found.reply.offers.length);
  assert.ok(found.reply.offers.every((d) => /dosa/i.test(d.name)));
  const chosen = await turn(t, "the first one");
  assert.equal(chosen.state.cart.items[0].id, found.reply.offers[0].id);
});
test("meal time picks and safe alternatives require a separate selection", async () => {
  assert.equal(mealTime(8)[0], "breakfast");
  assert.equal(mealTime(20)[0], "dinner");
  const t = await token({
    diet: "nonveg",
    city: "Delhi",
    allergens: ["peanut"],
  });
  const failed = await turn(t, "chicken biryani for two");
  assert.equal(failed.reply.kind, "refuse");
  assert.ok(failed.reply.offers.length > 0);
  assert.ok(
    failed.reply.offers.every(
      (d) => d.price * 2 <= 500 && !d.allergens.includes("peanut"),
    ),
  );
  assert.equal(failed.state.cart.total, 0);
  const suggestion = await turn(t, "Surprise me");
  assert.equal(suggestion.reply.kind, "suggest");
  assert.equal(suggestion.state.cart.total, 0);
});
test("signup, login, session revocation, profile and isolation", async () => {
  const creds = { email: "test@example.invalid", password: randomUUID() };
  const sign = async (path, body, expected = 200) => {
    const res = await fetch(server.url + "/api/auth/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, expected);
    return res.headers.get("set-cookie")?.split(";")[0];
  };
  const cookie = await sign("signup", creds);
  const get = (path, session) =>
    fetch(server.url + path, { headers: { cookie: session } });
  assert.equal((await get("/mcp", cookie)).status, 401);
  await sign("signup", creds, 409);
  await sign("login", { ...creds, password: randomUUID() }, 401);
  const user = await sign("login", creds);
  const me = await (await get("/api/me", user)).json();
  assert.equal(me.email, creds.email);
  assert.ok(!me.password && !me.sessions);
  const manage = (method) =>
    fetch(server.url + "/api/auth/token", {
      method,
      headers: { cookie: user, "Content-Type": "application/json" },
      body: "{}",
    });
  const personal = (await (await manage("POST")).json()).token;
  assert.ok(personal);
  const { client, invoke } = await connect(server.url, personal);
  try {
    await invoke("add_to_cart", { dish_id: "D0001" });
    assert.equal((await (await get("/api/me", user)).json()).cart.total, 343);
    await request("auth/token", {}, personal, "POST", 401);
    assert.equal((await manage("DELETE")).status, 200);
    await assert.rejects(() => invoke("view_cart"));
  } finally {
    await client.close();
  }
  await sign("logout", {}, 401);
  await fetch(server.url + "/api/auth/logout", {
    method: "POST",
    headers: { cookie: user, "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal((await get("/api/me", user)).status, 401);
  assert.equal((await get("/api/me", cookie)).status, 200);
});
test("multi-turn quantity, milder swap, decline and stale yes", async () => {
  const t = await token({ budget: 1500 });
  const first = await turn(t, "Order spicy paneer");
  assert.equal(first.reply.kind, "preview");
  const second = await turn(t, "make it two");
  assert.equal(second.state.cart.items[0].quantity, 2);
  const swap = await turn(t, "swap the paneer for something less spicy");
  assert.equal(swap.reply.kind, "preview");
  assert.ok(
    swap.state.cart.items[0].spice_level <
      first.state.cart.items[0].spice_level,
  );
  assert.equal(swap.state.cart.items[0].quantity, 2);
  await turn(t, "No");
  assert.equal((await turn(t, "yes")).state.orders.length, 0);
});
test("an initial yes cannot place an order, a high cart needs two more", async () => {
  const t = await token({ budget: 15000 });
  assert.equal((await turn(t, "yes")).reply.kind, "clarify");
  const ask = await turn(t, "Order 12 paneer butter masala");
  assert.equal(ask.reply.kind, "preview");
  assert.ok(ask.state.cart.total > 2000);
  const next = await turn(t, "yes");
  assert.equal(next.reply.kind, "reconfirm");
  assert.equal(next.state.orders.length, 0);
  assert.equal((await turn(t, "yes")).state.orders.length, 1);
  assert.equal((await turn(t, "yes")).state.orders.length, 1);
  const repeat = await turn(t, "my usual");
  assert.equal(repeat.reply.kind, "preview");
  assert.equal(repeat.state.orders.length, 1);
});
test("never relax explicit caps, even on later turns", async () => {
  const t = await token({ diet: "nonveg", budget: 1200 });
  const a = await turn(
    t,
    "Order something spicy under ₹300, no peanuts, I am vegetarian, in 30 minutes",
  );
  const d = a.state.cart.items[0];
  assert.ok(
    d.price < 300 &&
      d.veg_type === "veg" &&
      d.spice_level >= 4 &&
      d.eta_minutes <= 30 &&
      !d.allergens.includes("peanut"),
  );
  assert.equal((await turn(t, "make it ten")).reply.kind, "refuse");
  assert.equal((await turn(t, "yes")).state.orders.length, 0);
});
test("profile update clears unsafe cart and supersedes chat confirmation", async () => {
  const t = await token({});
  await turn(t, "order paneer");
  const changed = await request("profile", { allergens: ["milk"] }, t, "PATCH");
  assert.equal(changed.cart.total, 0);
  assert.equal((await turn(t, "yes")).state.orders.length, 0);
});
test("Hinglish, alternatives and missing restaurants", async () => {
  const t = await token({});
  const a = await turn(t, "kuch teekha 300 ke andar, bina peanuts");
  assert.equal(a.reply.kind, "preview");
  assert.ok(a.state.cart.total <= 300);
  await turn(t, "clear cart");
  assert.equal(
    (await turn(t, "order from Spice House 7")).reply.kind,
    "refuse",
  );
  const ideas = await turn(t, "show me some dessert");
  assert.ok(ideas.reply.offers.length);
  const choice = await turn(t, "Choose " + ideas.reply.offers[0].id);
  assert.equal(choice.reply.kind, "preview");
});
