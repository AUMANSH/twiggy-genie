import { api, start } from "./harness.js";
import assert from "node:assert/strict";
export async function simultaneous(base) {
  const server = await start(base);
  try {
    const { token, request, turn } = api(server.url);
    const t = await token({
      diet: "veg",
      city: "Bengaluru",
      budget: 4000,
      allergens: ["peanut"],
    });
    const preview = await turn(t, "Order 10 paneer butter masala");
    assert.equal(preview.reply.kind, "preview");
    const second = await turn(t, "yes");
    assert.equal(second.reply.kind, "reconfirm");
    assert.equal(second.state.orders.length, 0);
    const result = await Promise.allSettled([turn(t, "yes"), turn(t, "yes")]);
    const accepted = result.filter((x) => x.value?.reply.kind === "placed");
    assert.equal(accepted.length, 1);
    const { orders } = await request("orders", undefined, t);
    assert.equal(orders.length, 1);
    const usual = await turn(t, "reorder my usual");
    assert.equal(usual.reply.kind, "preview");
    assert.equal(usual.state.orders.length, 1);
    await turn(t, "no");
    console.log(
      "PASS Two-step approval, simultaneous yes, single order and reordering with fresh approval",
    );
  } finally {
    server.close();
  }
}
if (import.meta.main) await simultaneous(process.argv[2]);
