import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  byId,
  dishById,
  check,
  conflict,
  distance,
  search,
  menu,
  filters,
  profileSchema,
} from "./catalogue.js";

const id = () => randomBytes(24).toString("base64url");
const dishId = z.string().regex(/^D\d{4}$/);
const restaurantId = z.string().regex(/^R\d{3}$/);
const int = z.number().int(),
  str = z.string(),
  num = z.number(),
  bool = z.boolean();
const dish = z.object({
  id: dishId,
  restaurant_id: restaurantId,
  name: str,
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: bool,
  spice_level: int,
  allergens: z.array(str),
  price: int,
  prep_minutes: int,
  rating: num,
  eta_minutes: int,
});
const restaurant = z.object({
  id: restaurantId,
  name: str,
  city: str,
  cuisine: str,
  lat: num,
  lng: num,
  rating: num,
  open_hours: str,
  is_open: bool,
  price_band: int,
  distance_km: num,
  travel_minutes: int,
});
const cartSchema = z.object({
  restaurant_id: restaurantId.nullable(),
  restaurant_name: str.nullable(),
  items: z.array(dish.extend({ quantity: int, subtotal: int })),
  total: int,
  eta_minutes: int,
  budget: int,
  currency: z.literal("INR"),
  requires_extra_confirmation: bool,
});
const stages = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];
const orderSchema = cartSchema.extend({
  order_id: str,
  placed_at: str,
  status: z.enum([...stages, "CANCELLED"]),
  address: str,
  city: str,
});
const previewSchema = cartSchema.extend({
  confirmation_id: str,
  expires_at: str,
  address: str,
  city: str,
  message: str,
});
const orderInput = {
  order_id: str
    .min(1)
    .max(100)
    .optional()
    .describe("Defaults to your most recent order"),
};
export function status(o, now = Date.now()) {
  const elapsed = Math.max(0, now - Date.parse(o.placed_at));
  return {
    ...o,
    status: o.cancelled
      ? "CANCELLED"
      : stages[Math.min(4, Math.floor(elapsed / 15000))],
  };
}
export function cart(u, lines = u.lines) {
  const p = u.profile,
    r = byId.get(dishById.get(lines[0]?.id)?.restaurant_id);
  const travel = r ? distance(p, r).travel_minutes : 0;
  const items = lines.map(({ id, quantity }) => {
    const d = dishById.get(id);
    check(
      d && d.restaurant_id === r.id,
      "Choose dishes from one restaurant at a time.",
      "RESTAURANT_MISMATCH",
    );
    check(r.is_open, "This restaurant is closed.", "CLOSED");
    check(
      r.city === p.city,
      "That restaurant is outside your delivery city.",
      "WRONG_CITY",
    );
    const reason = conflict(d, p);
    check(!reason, reason, "DIET_OR_ALLERGEN");
    check(
      Number.isInteger(quantity) && quantity >= 1 && quantity <= 50,
      "Use a quantity from 1 to 50.",
    );
    return {
      ...d,
      quantity,
      subtotal: d.price * quantity,
      eta_minutes: d.prep_minutes + travel,
    };
  });
  const total = items.reduce((a, d) => a + d.subtotal, 0);
  check(
    total <= p.budget,
    "That would cost ₹" +
      total +
      ", above your ₹" +
      p.budget +
      " budget. Remove an item or change your budget in Preferences.",
    "OVER_BUDGET",
  );
  return {
    restaurant_id: r?.id ?? null,
    restaurant_name: r?.name ?? null,
    items,
    total,
    eta_minutes: Math.max(0, ...items.map((i) => i.eta_minutes)),
    budget: p.budget,
    currency: "INR",
    requires_extra_confirmation: total > 2000,
  };
}
export function invalidate(u) {
  u.preview = null;
  u.pending = null;
}
export function activeGroup(u) {
  return u.group?.until > Date.now() ? u.group : null;
}
export function profileUpdate(u, changes) {
  const p = { ...u.profile, ...changes };
  if (changes.city && changes.city !== u.profile.city && !("lat" in changes)) {
    delete p.lat;
    delete p.lng;
  }
  if (changes.lat === null && changes.lng === null) {
    delete p.lat;
    delete p.lng;
  }
  const profile = profileSchema.parse(p);
  try {
    cart({ ...u, profile });
  } catch {
    u.lines = [];
  }
  u.profile = profile;
  u.group = null;
  invalidate(u);
  u.context = {};
}
export function edit(u, args) {
  let lines = structuredClone(u.lines);
  const { dish_id, quantity = 1, operation = "add", replace_dish_id } = args;
  const d = dishById.get(dish_id);
  check(d, "Unknown dish.", "NOT_FOUND", 404);
  check(
    !args.restaurant_id || d.restaurant_id === args.restaurant_id,
    "Dish does not belong to this restaurant.",
  );
  if (replace_dish_id) {
    check(
      lines.some((l) => l.id === replace_dish_id),
      "The dish you want to replace is not in your cart.",
    );
    lines = lines.filter((l) => l.id !== replace_dish_id);
  }
  const line = lines.find((l) => l.id === dish_id);
  if (operation === "remove" || quantity === 0) {
    check(line, "That dish is not in your cart.");
    lines = lines.filter((l) => l !== line);
  } else if (line) {
    line.quantity = operation === "set" ? quantity : line.quantity + quantity;
  } else lines.push({ id: dish_id, quantity });
  const result = cart(u, lines);
  const group = activeGroup(u);
  if (group && result.items.length) {
    check(
      result.restaurant_id === group.restaurant_id,
      "Your group is ordering from one restaurant. End sharing to change it.",
      "GROUP_RESTAURANT",
    );
  }
  u.lines = lines;
  invalidate(u);
  if (!lines.length) {
    u.context = {};
    u.group = null;
  }
  return result;
}
function snapshot(u, c) {
  return JSON.stringify([c, u.profile]);
}
function preview(u, extra = false) {
  const c = cart(u);
  check(c.items.length, "Your cart is empty.", "EMPTY_CART");
  const confirmation_id = id(),
    expires_at = new Date(Date.now() + 300000).toISOString();
  u.preview = { confirmation_id, expires_at, extra, snapshot: snapshot(u, c) };
  u.pending = null;
  return {
    ...c,
    confirmation_id,
    expires_at,
    address: u.profile.address,
    city: u.profile.city,
    message: extra
      ? "Ask again for explicit approval of ₹" +
        c.total +
        ". Use this new ID only after another yes."
      : "Show this cart and ask for confirmation before calling place_order.",
  };
}
function place(u, { confirmation_id }) {
  const p = u.preview;
  check(
    p && confirmation_id === p.confirmation_id,
    "Missing, used or invalid confirmation. Preview this cart again.",
    "INVALID_CONFIRMATION",
    409,
  );
  check(
    Date.parse(p.expires_at) > Date.now(),
    "This preview expired. Preview the cart again.",
    "EXPIRED",
    409,
  );
  const c = cart(u);
  check(
    snapshot(u, c) === p.snapshot,
    "Your cart changed. Preview it again.",
    "CART_CHANGED",
    409,
  );
  if (c.requires_extra_confirmation && !p.extra)
    return { placed: false, ...preview(u, true) };
  const order = {
    ...c,
    order_id: "TG-" + id().slice(0, 12),
    placed_at: new Date().toISOString(),
    address: u.profile.address,
    city: u.profile.city,
  };
  u.orders.unshift(order);
  u.group = null;
  u.lines = [];
  invalidate(u);
  u.context = {};
  return { placed: true, ...status(order) };
}
function lookup(u, a) {
  const o = a.order_id
    ? u.orders.find((x) => x.order_id === a.order_id)
    : u.orders[0];
  check(o, "No matching order found.", "NOT_FOUND", 404);
  return o;
}
function define(description, input, output, run, write = false) {
  return { description, input: z.strictObject(input), output, run, write };
}
export const tools = {
  search_restaurants: define(
    "Search your city for safe, affordable dishes. min_rating applies to restaurants. Set query to a dish, cuisine or restaurant. max_price is per serving. Prices in INR.",
    {
      ...filters,
      city: str.max(60).optional(),
      open_only: bool.optional().describe("Defaults true"),
      limit: int.min(1).max(20).optional(),
      sort: z.enum(["rating", "eta", "price"]).optional(),
    },
    z.object({
      restaurants: z.array(
        restaurant.extend({
          min_price: int,
          eta_minutes: int,
          match_count: int,
          best_match: dish,
        }),
      ),
      message: str,
    }),
    (u, a) => {
      const group = activeGroup(u);
      const results = search(u.profile, group ? { ...a, limit: 20 } : a);
      if (group)
        results.restaurants = results.restaurants.filter(
          (r) => r.id === group.restaurant_id,
        );
      return results;
    },
  ),
  get_menu: define(
    "Read a restaurant menu filtered for your diet, allergens and budget. Only open restaurants in your city can deliver.",
    { restaurant_id: restaurantId, ...filters },
    z.object({ restaurant, dishes: z.array(dish) }),
    (u, a) => {
      const r = byId.get(a.restaurant_id);
      check(r, "Unknown restaurant.", "NOT_FOUND", 404);
      return menu(u.profile, r, a);
    },
  ),
  add_to_cart: define(
    "Add a dish. Set operation=set for absolute quantity, remove to delete, or replace_dish_id for an atomic swap. Invalidates old previews.",
    {
      dish_id: dishId,
      quantity: int.min(0).max(50).optional(),
      restaurant_id: restaurantId.optional(),
      operation: z.enum(["add", "set", "remove"]).optional(),
      replace_dish_id: dishId.optional(),
    },
    cartSchema,
    edit,
    true,
  ),
  view_cart: define(
    "View your items, total, budget and ETA.",
    {},
    cartSchema,
    (u) => cart(u),
  ),
  preview_order: define(
    "Preview the entire cart. Show it to the user and ask for a yes. Single-use confirmation expires in five minutes.",
    {},
    previewSchema,
    (u) => preview(u),
    true,
  ),
  place_order: define(
    "Only after an explicit yes to the preview. If placed is false, ask again for the high total and use the new confirmation_id on a second yes.",
    { confirmation_id: str.min(1).max(128) },
    z.object({
      placed: bool,
      ...cartSchema.shape,
      order_id: str.optional(),
      placed_at: str.optional(),
      status: orderSchema.shape.status.optional(),
      address: str,
      city: str,
      confirmation_id: str.optional(),
      expires_at: str.optional(),
      message: str.optional(),
    }),
    place,
    true,
  ),
  track_order: define(
    "Track one of your orders.",
    orderInput,
    orderSchema,
    (u, a) => status(lookup(u, a)),
  ),
  cancel_order: define(
    "Cancel your order before it goes out for delivery.",
    orderInput,
    orderSchema,
    (u, a) => {
      const o = lookup(u, a);
      check(
        !["DELIVERED", "OUT_FOR_DELIVERY"].includes(status(o).status),
        "This order is too far along to cancel.",
        "TOO_LATE",
        409,
      );
      o.cancelled = true;
      return status(o);
    },
    true,
  ),
};
export function run(u, name, input) {
  const t = tools[name];
  return t.output.parse(t.run(u, t.input.parse(input)));
}
