import express from "express";
import { z } from "zod";
import { setTimeout as delay } from "node:timers/promises";
import { check, Problem, restaurants, dishById } from "../server/catalogue.js";
import {
  run,
  tools,
  cart,
  profileUpdate,
  status,
  invalidate,
} from "../server/commerce.js";
import {
  authenticate,
  create,
  login,
  save,
  session,
  manageToken,
} from "../server/store.js";
import { handleMcp, errorInfo } from "../server/mcp.js";
import { chat } from "../server/genie.js";
import {
  startGroup,
  endGroup,
  sharedView,
  contribute,
  hostInfo,
} from "../server/groups.js";

const app = express();
export default app;
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  if (!/^\/(api|mcp)(\/|$)/.test(req.path)) return next();
  res.set("Cache-Control", "private, no-store");
  const origin = req.get("origin");
  if (origin) {
    let host;
    try {
      host = new URL(origin).host;
    } catch {}
    const inspector =
      req.path === "/mcp" &&
      /^http:\/\/(localhost|127\.0\.0\.1):6274$/.test(origin);
    check(
      host && (host === req.get("host") || inspector),
      "Origin is not allowed.",
      "ORIGIN",
      403,
    );
    if (inspector)
      res.set({
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers":
          "Authorization, Content-Type, MCP-Protocol-Version, MCP-Session-Id",
        "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
      });
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  if (["PATCH", "POST", "PUT"].includes(req.method))
    check(
      req.is("application/json"),
      "Send a JSON request.",
      "CONTENT_TYPE",
      415,
    );
  next();
});
app.use(express.json({ limit: "24kb" }));
app.get("/api/health", (_, res) =>
  res.json({
    ok: true,
    restaurants: restaurants.length,
    dishes: dishById.size,
  }),
);
// Limit expensive password work and issuance within each warm instance.
const attempts = new Map();
function throttle(req, res, next) {
  const ip = process.env.VERCEL ? req.get("x-real-ip") || req.ip : req.ip;
  const key = ip + req.path;
  const now = Date.now();
  if (attempts.size > 5000) attempts.clear();
  const record = attempts.get(key);
  if (!record || now > record.until)
    attempts.set(key, { until: now + 60000, n: 1 });
  else
    check(
      ++record.n <= (req.path.includes("auth") ? 18 : 120),
      "Please wait a minute and try again.",
      "RATE_LIMIT",
      429,
    );
  next();
}
function state(u) {
  return {
    profile: u.profile,
    email: u.email ?? null,
    group: hostInfo(u),
    cart: cart(u),
    orders: u.orders.slice(0, 30).map(statusOne),
    awaiting:
      !!u.pending &&
      u.pending === u.preview?.confirmation_id &&
      Date.parse(u.preview.expires_at) > Date.now(),
    extra: u.preview?.extra ?? false,
  };
}
function statusOne(o) {
  return status(o);
}
app.post("/api/eval/token", throttle, async (req, res) => {
  const { token } = await create(req.body);
  res.json({ token });
});
app.post(
  ["/api/auth/signup", "/api/auth/login", "/api/guest"],
  throttle,
  async (req, res) => {
    const { user, token } = req.path.endsWith("login")
      ? await login(req.body)
      : await create(req.body, req.path.endsWith("signup"));
    session(res, token);
    res.json(state(user));
  },
);
app.all("/mcp", async (req, res) => {
  const ctx = await authenticate(req, true);
  if (req.method !== "POST") return res.set("Allow", "POST").status(405).end();
  check(!Array.isArray(req.body), "Send one JSON-RPC message per request.");
  await handleMcp(req, res, ctx);
});
app.use("/api", async (req, res, next) => {
  req.ctx = await authenticate(req);
  next();
});
app.post("/api/auth/token", async (req, res) =>
  res.json(await manageToken(req.ctx, false)),
);
app.delete("/api/auth/token", async (req, res) =>
  res.json(await manageToken(req.ctx, true)),
);
app.post("/api/auth/logout", async (req, res) => {
  const { user, digest } = req.ctx;
  user.sessions = user.sessions.filter((s) => s.digest !== digest);
  await save(req.ctx);
  session(res, null);
  res.json({ ok: true });
});
app.get("/api/me", (req, res) => res.json(state(req.ctx.user)));
app.post("/api/group", throttle, async (req, res) => {
  await startGroup(req.ctx, req.body);
  res.json(state(req.ctx.user));
});
app.delete("/api/group", async (req, res) => {
  await endGroup(req.ctx);
  res.json(state(req.ctx.user));
});
app.post("/api/group/view", throttle, async (req, res) =>
  res.json(await sharedView(req.ctx, req.body)),
);
app.post("/api/group/add", throttle, async (req, res) =>
  res.json(await contribute(req.ctx, req.body)),
);
app.get("/api/profile", (req, res) => res.json(req.ctx.user.profile));
app.patch("/api/profile", async (req, res) => {
  profileUpdate(
    req.ctx.user,
    z.record(z.string(), z.unknown()).parse(req.body),
  );
  await save(req.ctx);
  res.json(state(req.ctx.user));
});
app.get("/api/orders", (req, res) =>
  res.json({ orders: req.ctx.user.orders.map(statusOne) }),
);
app.delete("/api/cart", async (req, res) => {
  const u = req.ctx.user;
  u.lines = [];
  u.group = null;
  u.context = {};
  invalidate(u);
  await save(req.ctx);
  res.json(state(u));
});
function endpoint(name, params = (req) => req.body) {
  return async (req, res) => {
    const result = run(req.ctx.user, name, params(req));
    if (tools[name].write) await save(req.ctx);
    res.json(result);
  };
}
const filters = (req) => {
  // Vercel's /api/:path* rewrite forwards the matched route as query metadata.
  const { path, ...query } = req.query;
  return Object.fromEntries(
    Object.entries(query).map(([k, v]) => [
      k,
      k === "allergens"
        ? String(v).split(",")
        : ["open_only", "veg"].includes(k) && ["true", "false"].includes(v)
          ? v === "true"
          : /^(min_|max_|limit)/.test(k)
            ? Number(v)
            : v,
    ]),
  );
};
app.get("/api/restaurants", endpoint("search_restaurants", filters));
app.get(
  "/api/restaurants/:id/menu",
  endpoint("get_menu", (req) => ({
    ...filters(req),
    restaurant_id: req.params.id,
  })),
);
app.get(
  "/api/cart",
  endpoint("view_cart", () => ({})),
);
app.post("/api/cart", endpoint("add_to_cart"));
app.post("/api/orders/preview", endpoint("preview_order"));
app.post("/api/orders", endpoint("place_order"));
app.get(
  "/api/orders/:id",
  endpoint("track_order", (req) => ({ order_id: req.params.id })),
);
app.post(
  "/api/orders/:id/cancel",
  endpoint("cancel_order", (req) => ({ order_id: req.params.id })),
);
function stream(res) {
  res.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "private, no-cache, no-transform",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  return (obj) => {
    if (!res.destroyed) res.write("data: " + JSON.stringify(obj) + "\n\n");
  };
}
app.get("/api/orders/:id/events", async (req, res) => {
  const args = { order_id: req.params.id };
  let order = run(req.ctx.user, "track_order", args);
  const emit = stream(res);
  const start = Date.now();
  while (!res.destroyed && Date.now() - start < 42000) {
    emit({ type: "order", order });
    if (["CANCELLED", "DELIVERED"].includes(order.status)) break;
    const elapsed = Date.now() - Date.parse(order.placed_at);
    await delay(Math.max(200, Math.min(10000, 15020 - (elapsed % 15000))));
    if (res.destroyed) break;
    order = run((await authenticate(req)).user, "track_order", args);
  }
  res.end();
});
app.post("/api/chat", throttle, async (req, res) => {
  const { message } = z
    .strictObject({ message: z.string().trim().min(1).max(800) })
    .parse(req.body);
  const emit = stream(res);
  const u = req.ctx.user;
  // A cold CPU model can take several seconds to load. SSE comments keep
  // idle proxies active without inventing tool calls or replaying a turn.
  const heartbeat = setInterval(() => {
    if (!res.destroyed) res.write(": waiting\n\n");
  }, 5000);
  let reply;
  try {
    reply = await chat(u, message, emit);
    await save(req.ctx);
  } finally {
    clearInterval(heartbeat);
  }
  for (const part of reply.text.match(/\S+\s*/g) || []) {
    if (res.destroyed) break;
    emit({ type: "text", text: part });
    if (process.env.TWIGGY_FAST !== "1") await delay(19);
  }
  emit({ type: "done", reply, state: state(u) });
  res.end();
});
app.use("/api", (_, res) =>
  res.status(404).json({ message: "Unknown API endpoint." }),
);
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed" || err.type === "entity.too.large")
    err = new Problem("Invalid or oversized JSON.");
  const info = errorInfo(err);
  if (res.headersSent)
    return res.end(
      "data: " + JSON.stringify({ type: "error", ...info }) + "\n\n",
    );
  if (err.status === 401) res.set("WWW-Authenticate", 'Bearer realm="Twiggy"');
  res.status(err instanceof z.ZodError ? 400 : err.status || 500).json(info);
});
