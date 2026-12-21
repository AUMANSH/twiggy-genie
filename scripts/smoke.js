import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { start, api } from "./harness.js";
export async function connect(url, token) {
  const client = new Client({ name: "twiggy-acceptance", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("/mcp", url), {
      requestInit: { headers: { authorization: "Bearer " + token } },
    }),
  );
  const invoke = async (name, args = {}, error = false) => {
    const result = await client.callTool({ name, arguments: args });
    assert.equal(
      !!result.isError,
      error,
      name +
        " " +
        (result.isError
          ? result.content[0].text.slice(0, 220)
          : "unexpected success"),
    );
    return result.structuredContent;
  };
  return { client, invoke };
}
export async function smoke(base) {
  const server = await start(base);
  const { url } = server,
    { token } = api(url);
  const clients = [];
  try {
    assert.equal((await fetch(url + "/mcp")).status, 401);
    const a = await connect(
      url,
      await token({
        city: "Bengaluru",
        diet: "veg",
        budget: 500,
        allergens: ["peanut"],
      }),
    );
    clients.push(a.client);
    const b = await connect(url, await token({}));
    clients.push(b.client);
    const { tools } = await a.client.listTools();
    assert.equal(tools.length, 8);
    for (const t of tools)
      assert.ok(t.inputSchema.properties && t.outputSchema.properties);
    console.log("Authenticated. Found", tools.map((t) => t.name).join(", "));
    const search = await a.invoke("search_restaurants", {
      query: "dosa",
      max_price: 300,
      max_eta_minutes: 30,
      min_spice: 4,
    });
    const r = search.restaurants[0],
      dish_id = r.best_match.id;
    assert.ok(
      (await a.invoke("get_menu", { restaurant_id: r.id })).dishes.some(
        (d) => d.id === dish_id,
      ),
    );
    await a.invoke("add_to_cart", { dish_id: "D0002" }, true);
    await a.invoke("add_to_cart", { dish_id: "D0010" }, true);
    await a.invoke("add_to_cart", { dish_id });
    assert.equal((await b.invoke("view_cart")).total, 0);
    await a.invoke("place_order", {}, true);
    await a.invoke("place_order", { confirmation_id: "forged" }, true);
    const { confirmation_id } = await a.invoke("preview_order");
    await b.invoke("place_order", { confirmation_id }, true);
    const o = await a.invoke("place_order", { confirmation_id });
    assert.ok(o.placed && o.order_id);
    await a.invoke("place_order", { confirmation_id }, true);
    const params = { order_id: o.order_id };
    await b.invoke("track_order", params, true);
    assert.equal((await a.invoke("track_order", params)).total, o.total);
    assert.equal((await a.invoke("cancel_order", params)).status, "CANCELLED");
    console.log(
      "PASS",
      url,
      "authenticated Streamable HTTP, isolation, diet, allergens, preview, replay, track and cancel",
    );
  } finally {
    await Promise.all(clients.map((c) => c.close()));
    server.close();
  }
}
if (import.meta.main) await smoke(process.argv[2]);
