import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { start, api } from "../scripts/harness.js";
import { validateCall } from "../server/model.js";
import { condition, rankWeather, cityWeather } from "../server/weather.js";
import { activeGroup } from "../server/commerce.js";
let server, request, token, turn;
before(async () => {
  server = await start();
  ({ request, token, turn } = api(server.url));
});
after(() => server.close());
test("rewritten restaurant and menu routes drop path metadata and validate filters", async () => {
  const t = await token({});
  const list = await request(
    "restaurants?path=restaurants&veg=true&limit=1",
    undefined,
    t,
  );
  assert.equal(list.restaurants.length, 1);
  const menu = await request(
    "restaurants/R001/menu?path=restaurants%2FR001%2Fmenu&max_price=350",
    undefined,
    t,
  );
  assert.ok(menu.dishes.length && menu.dishes.every((d) => d.price <= 350));
  await request(
    "restaurants?path=restaurants&bogus=1",
    undefined,
    t,
    "GET",
    400,
  );
});
const share = async (host) =>
  (await request("group", { restaurant_id: "R001" }, host)).group.invite;
test("group links are additive, scoped, expiring and revocable", async () => {
  const host = await token({
    address: "Never disclose",
    budget: 1000,
    allergens: ["peanut"],
  });
  const guest = await token({ allergens: ["tree_nut"], diet: "nonveg" });
  const invite = await share(host);
  const view = await request("group/view", { invite }, guest);
  assert.equal(view.owner, false);
  assert.doesNotMatch(
    JSON.stringify(view),
    /Never disclose|preview|confirmation|sessions|email|address|orders|profile/,
  );
  for (const id of ["D0002", "D0003", "D0010", "D2114"]) {
    assert.ok(!view.menu.some((d) => d.id === id));
    await request("group/add", { invite, dish_id: id }, guest, "POST", 409);
  }
  await request(
    "group/add",
    { invite, dish_id: "D0001", operation: "remove" },
    guest,
    "POST",
    400,
  );
  await request(
    "group/add",
    { invite, dish_id: "D0001", quantity: 3 },
    guest,
    "POST",
    409,
  );
  await request("group/add", { invite, dish_id: "D0001", name: "Riya" }, guest);
  assert.equal((await request("cart", undefined, host)).total, 343);
  assert.equal((await request("cart", undefined, guest)).total, 0);
  assert.equal(
    (await request("me", undefined, host)).group.recent[0].by,
    "Riya",
  );
  await request("orders/preview", {}, guest, "POST", 400);
  await request("group", undefined, host, "DELETE");
  await request("group/view", { invite }, guest, "POST", 410);
  await request("group/add", { invite, dish_id: "D0001" }, guest, "POST", 410);
  assert.equal(activeGroup({ group: { until: Date.now() - 1 } }), null);
});
test("new contributions invalidate both approval channels and checkout revokes the link", async () => {
  const host = await token({ budget: 2000 }),
    guest = await token({});
  const invite = await share(host);
  const add = () => request("group/add", { invite, dish_id: "D0001" }, guest);
  await add();
  const old = await request("orders/preview", {}, host);
  await add();
  await request(
    "orders",
    { confirmation_id: old.confirmation_id },
    host,
    "POST",
    409,
  );
  await request(
    "orders",
    { confirmation_id: old.confirmation_id },
    guest,
    "POST",
    409,
  );
  await turn(host, "review cart");
  await add();
  assert.equal((await turn(host, "yes")).state.orders.length, 0);
  const review = await turn(host, "review cart");
  assert.equal(review.state.cart.total, 1029);
  const yes = await turn(host, "yes");
  assert.equal(yes.state.orders.length, 1);
  assert.equal(yes.state.group, null);
  await request("group/view", { invite }, guest, "POST", 410);
});
test("group honours narrower chat limits and ends on a profile edit", async () => {
  const host = await token({ budget: 1000 }),
    guest = await token({});
  const invite = await share(host);
  const choice = await turn(host, "show me a meal without peanut under 400");
  assert.equal(choice.reply.kind, "suggest");
  const v = await request("group/view", { invite }, guest);
  assert.equal(v.remaining, 399);
  assert.ok(!v.menu.some((d) => d.id === "D0010"));
  await request("group/add", { invite, dish_id: "D0010" }, guest, "POST", 409);
  await request(
    "group/add",
    { invite, dish_id: "D0001", quantity: 2 },
    guest,
    "POST",
    409,
  );
  await request("profile", { diet: "jain" }, host, "PATCH");
  await request("group/view", { invite }, guest, "POST", 410);
});
test("weather preference changes ranking without creating new candidates", async () => {
  const r = (cuisine, name) => ({ cuisine, best_match: { name } });
  const items = [
    r("Healthy", "Sprouts Chaat"),
    r("Street Food", "Pav Bhaji"),
    r("North Indian", "Dal Makhani"),
  ];
  const picks = (code) =>
    rankWeather(items, { preference: code }, ["lunch", []]).sorted;
  assert.equal(picks("heat")[0], items[0]);
  assert.equal(picks("rain")[0], items[1]);
  assert.equal(picks("cool")[0], items[2]);
  const at = Math.floor(Date.now() / 1000);
  assert.equal(
    condition({
      temperature_2m: 35,
      weather_code: 61,
      precipitation: 0,
      time: at,
    }).preference,
    "rain",
  );
  const fallback = await cityWeather("Pune", async () => {
    throw new Error("offline");
  });
  assert.equal(fallback, null);
  assert.match(
    rankWeather(items, fallback, ["lunch", ["Healthy"]]).lead,
    /couldn’t get live weather/,
  );
});
test("model calls must be read-only, typed and limited to eligible restaurants", () => {
  const options = [{ id: "R001" }];
  const good = { name: "get_menu", arguments: { restaurant_id: "R001" } };
  assert.deepEqual(validateCall(good, options), good);
  for (const bad of [
    { name: "place_order", arguments: {} },
    { ...good, arguments: { restaurant_id: "R999" } },
    {
      name: "search_restaurants",
      arguments: { sort: "rating", diet: "nonveg" },
    },
  ])
    assert.throws(() => validateCall(bad, options));
});
