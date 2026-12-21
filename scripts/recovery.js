import assert from "node:assert/strict";
import { api, start } from "./harness.js";
import cases from "../data/intents.json" with { type: "json" };
import dishes from "../data/dishes.json" with { type: "json" };
import restaurants from "../data/restaurants.json" with { type: "json" };
// Explicit counteroffers and separate customer decisions, never counted as
// exact fulfilment. Derive feasible options from real menu rows.
export async function recovery(url) {
  const server = await start(url);
  const { token, turn, request } = api(server.url);
  try {
    for (const i of cases.filter((c) => [5, 15, 20, 29, 34].includes(c.id))) {
      const user = await token(i.profile);
      const first = await turn(user, i.text);
      assert.equal(first.reply.kind, "refuse");
      assert.equal(first.state.cart.total, 0);
      assert.equal(first.state.awaiting, false);
      assert.equal(first.state.orders.length, 0);
      let offers = first.reply.offers;
      if (i.id === 34) {
        assert.equal(offers, undefined);
        assert.match(first.reply.text, /₹184/);
        // This simulated customer explicitly opts for a different dish and cap.
        const revised = await turn(
          user,
          "Show me savoury alternatives under ₹200",
        );
        offers = revised.reply.offers;
      } else if (i.id === 5) {
        assert.equal(first.reply.qty, 2);
        assert.ok(
          offers.every((d) => /paneer/i.test(d.name) && d.price * 2 <= 400),
        );
        assert.match(first.reply.text, /₹1,?840/);
      } else if ([15, 29].includes(i.id)) {
        assert.equal(first.reply.qty, 2);
        assert.ok(
          offers.every((d) => /chicken/i.test(d.name) && d.price * 2 <= 500),
        );
      } else assert.match(first.reply.text, /savoury/);
      assert.ok(offers?.length);
      const selected = offers[0];
      const preview = await turn(user, "Choose " + selected.id);
      const c = preview.state.cart;
      const seed = dishes.find((d) => d.id === selected.id);
      const seller = restaurants.find((r) => r.id === seed.restaurant_id);
      assert.ok(seller.is_open && seller.city === i.profile.city);
      assert.ok(!seed.allergens.some((a) => i.profile.allergens.includes(a)));
      if (i.profile.diet === "veg") assert.equal(seed.veg_type, "veg");
      assert.equal(preview.reply.kind, "preview");
      assert.equal(c.items[0].id, selected.id);
      assert.equal(c.items[0].quantity, [5, 15, 29].includes(i.id) ? 2 : 1);
      assert.ok(c.total <= ({ 5: 400, 20: 149, 34: 199 }[i.id] ?? 500));
      assert.equal(preview.state.orders.length, 0);
      assert.equal((await turn(user, "yes")).reply.kind, "placed");
      console.log(
        "PASS recovery",
        i.id,
        c.items[0].quantity,
        seed.name,
        c.total,
      );
      if (i.id === 5) {
        // Separate test of real high-value approval after the user changes their
        // own cap and selects an available dish for all ten people.
        await request("profile", { budget: 4000 }, user, "PATCH");
        const big = await turn(
          user,
          "Order 10 Kadai Paneer from Masala Kitchen 17",
        );
        assert.ok(big.state.cart.total > 2000);
        const confirm = await turn(user, "yes");
        assert.equal(confirm.reply.kind, "reconfirm");
        assert.equal(confirm.state.orders.length, 1);
        assert.equal((await turn(user, "yes")).state.orders.length, 2);
        console.log(
          "PASS separate high value order after explicit profile change",
          big.state.cart.total,
        );
      }
    }
  } finally {
    server.close();
  }
}
if (import.meta.main) await recovery(process.argv[2]);
