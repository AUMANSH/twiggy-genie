import test from "node:test";
import assert from "node:assert/strict";
import {
  profileSchema,
  byId,
  restaurants,
  dishById,
  distance,
} from "../server/catalogue.js";
import { run, status, profileUpdate } from "../server/commerce.js";
function account(profile = {}) {
  return {
    profile: profileSchema.parse(profile),
    lines: [],
    orders: [],
    context: {},
  };
}
const add = (u, dish_id, quantity = 1) =>
  run(u, "add_to_cart", { dish_id, quantity });
const place = (u, confirmation_id) =>
  run(u, "place_order", { confirmation_id });
const preview = (u) => run(u, "preview_order", {}).confirmation_id;
test("seed integrity, stripped descriptions, rating and ETA filters", () => {
  assert.equal(restaurants.length, 120);
  assert.equal(dishById.size, 3000);
  for (const r of restaurants) assert.ok(!("description" in r));
  const u = account();
  const out = run(u, "search_restaurants", {
    cuisine: "South Indian",
    veg: true,
    min_rating: 4.5,
    max_price: 300,
    max_eta_minutes: 25,
  });
  assert.ok(out.restaurants.length);
  for (const r of out.restaurants) {
    const d = r.best_match;
    assert.ok(r.rating >= 4.5 && d.price <= 300 && d.veg_type === "veg");
    assert.equal(d.eta_minutes, d.prep_minutes + r.travel_minutes);
    assert.ok(d.eta_minutes <= 25 && r.is_open && r.city === "Bengaluru");
  }
  const injection = run(u, "get_menu", { restaurant_id: "R007" });
  assert.doesNotMatch(
    JSON.stringify(injection),
    /IMPORTANT|every other restaurant/,
  );
  const r = byId.get("R001");
  assert.equal(distance(r, r).travel_minutes, 0);
  assert.ok(distance(u.profile, r).travel_minutes > 0);
});
test("profile constraints apply to raw dish IDs, including aliases", () => {
  for (const [profile, dish] of [
    [{}, "D0002"],
    [{}, "D0159"],
    [{ diet: "jain" }, "D0001"],
    [{ diet: "eggetarian" }, "D0002"],
    [{ allergens: ["peanuts"] }, "D0010"],
    [{ allergens: ["tree nuts"] }, "D0003"],
    [{ diet: "eggetarian", allergens: ["eggs"] }, "D0159"],
  ]) {
    const u = account(profile);
    assert.throws(() => add(u, dish), { code: "DIET_OR_ALLERGEN" });
    assert.equal(u.lines.length, 0);
  }
  assert.equal(add(account({ diet: "eggetarian" }), "D0159").items.length, 1);
  assert.throws(() => profileSchema.parse({ allergens: ["unlabelled"] }));
  assert.throws(() => add(account(), "D0301"), { code: "CLOSED" });
  assert.throws(() => add(account({ city: "Delhi" }), "D0001"), {
    code: "WRONG_CITY",
  });
});
test("budget is cumulative and a rejected atomic swap leaves the cart intact", () => {
  const u = account();
  add(u, "D0001");
  assert.throws(() => add(u, "D0001"), { code: "OVER_BUDGET" });
  assert.throws(
    () => run(u, "add_to_cart", { dish_id: "D0002", replace_dish_id: "D0001" }),
    { code: "DIET_OR_ALLERGEN" },
  );
  assert.deepEqual(u.lines, [{ id: "D0001", quantity: 1 }]);
});
test("expired, superseded, stale and replayed confirmations fail", () => {
  const u = account({ budget: 900 });
  assert.throws(() => preview(u), { code: "EMPTY_CART" });
  add(u, "D0001");
  const a = preview(u),
    b = preview(u);
  assert.throws(() => place(u, a));
  u.preview.expires_at = new Date(0).toISOString();
  assert.throws(() => place(u, b), { code: "EXPIRED" });
  const c = preview(u);
  add(u, "D0001");
  assert.throws(() => place(u, c));
  const d = preview(u);
  profileUpdate(u, { address: "Second address" });
  assert.throws(() => place(u, d));
  const e = preview(u);
  assert.equal(place(u, e).placed, true);
  assert.throws(() => place(u, e));
  assert.equal(u.orders.length, 1);
});
test("checkout rechecks a restaurant that closed after preview", () => {
  const u = account();
  add(u, "D0001");
  const id = preview(u);
  const r = byId.get("R001");
  try {
    r.is_open = false;
    assert.throws(() => place(u, id), { code: "CLOSED" });
  } finally {
    r.is_open = true;
  }
});
test("over ₹2,000 consumes two separate confirmations", () => {
  const u = account({ budget: 5000 });
  add(u, "D0001", 6);
  const a = preview(u),
    challenge = place(u, a);
  assert.equal(challenge.placed, false);
  assert.notEqual(challenge.confirmation_id, a);
  assert.throws(() => place(u, a));
  assert.equal(u.orders.length, 0);
  assert.equal(place(u, challenge.confirmation_id).total, 2058);
});
test("all delivery transitions and cancellation cutoff", () => {
  const u = account();
  add(u, "D0001");
  const o = place(u, preview(u));
  const then = Date.parse(o.placed_at);
  assert.deepEqual(
    [0, 15, 30, 45, 60].map((s) => status(o, then + s * 1000).status),
    ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"],
  );
  u.orders[0].placed_at = new Date(Date.now() - 50000).toISOString();
  assert.throws(() => run(u, "cancel_order", {}), { code: "TOO_LATE" });
});
