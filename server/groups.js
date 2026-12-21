import { randomBytes } from "node:crypto";
import { z } from "zod";
import { check, byId, conflict } from "./catalogue.js";
import { activeGroup, run, invalidate } from "./commerce.js";
import { inviteOwner, save } from "./store.js";

const duration = 2 * 60 * 60 * 1000;
const invitation = z.string().regex(/^[A-Za-z0-9_-]{32}$/);
const restaurantId = z.string().regex(/^R\d{3}$/);
const entry = z.strictObject({
  invite: invitation,
  dish_id: z.string().regex(/^D\d{4}$/),
  quantity: z.number().int().min(1).max(10).default(1),
  name: z
    .string()
    .trim()
    .min(1)
    .max(24)
    .regex(/^[\p{L}\p{M}\p{N} .'-]+$/u)
    .default("Guest"),
});
export function hostInfo(u) {
  const g = activeGroup(u);
  if (!g) return null;
  return {
    invite: g.invite,
    restaurant_id: g.restaurant_id,
    restaurant: byId.get(g.restaurant_id).name,
    until: g.until,
    recent: g.recent,
  };
}

export async function startGroup(ctx, input) {
  const { restaurant_id } = z
    .strictObject({ restaurant_id: restaurantId })
    .parse(input);
  const u = ctx.user;
  const r = byId.get(restaurant_id);
  check(
    r?.is_open && r.city === u.profile.city,
    "Choose an open restaurant in your city.",
  );
  const c = run(u, "view_cart", {});
  check(
    !c.items.length || c.restaurant_id === restaurant_id,
    "Use the current restaurant or clear the cart first.",
  );
  check(
    !activeGroup(u),
    "You are already sharing this cart.",
    "GROUP_ACTIVE",
    409,
  );
  const invite = randomBytes(24).toString("base64url");
  u.group = { invite, restaurant_id, until: Date.now() + duration, recent: [] };
  invalidate(u);
  await inviteOwner(invite, ctx.key);
  await save(ctx);
}
export async function endGroup(ctx) {
  ctx.user.group = null;
  invalidate(ctx.user);
  await save(ctx);
}
async function access(invite) {
  const owner = await inviteOwner(invitation.parse(invite));
  check(
    owner && activeGroup(owner.user)?.invite === invite,
    "This group link has expired or the host has ended sharing.",
    "GROUP_CLOSED",
    410,
  );
  return owner;
}
function summary(owner, visitor) {
  const u = owner.user;
  const { restaurant_id, until, recent } = u.group;
  const c = run(u, "view_cart", {});
  const remaining =
    Math.min(u.profile.budget, u.context.cap ?? Infinity) - c.total;
  // Only offer dishes that both the host and the person adding can eat.
  const { restaurant, dishes } = run(u, "get_menu", {
    restaurant_id,
    diet: u.context.diet,
    allergens: u.context.allergens,
    max_eta_minutes: u.context.eta,
  });
  const choices = dishes.filter(
    (d) => !conflict(d, visitor.user.profile) && d.price <= remaining,
  );
  return {
    owner: owner.key === visitor.key,
    restaurant: restaurant.name,
    city: restaurant.city,
    until,
    remaining,
    total: c.total,
    recent,
    items: c.items.map(({ name, quantity, subtotal }) => ({
      name,
      quantity,
      subtotal,
    })),
    menu: choices.map(
      ({
        id,
        name,
        price,
        allergens,
        spice_level,
        veg_type,
        jain_friendly,
      }) => ({
        id,
        name,
        price,
        allergens,
        spice_level,
        veg_type,
        jain_friendly,
      }),
    ),
  };
}
export async function sharedView(viewer, input) {
  const { invite } = z.strictObject({ invite: invitation }).parse(input);
  return summary(await access(invite), viewer);
}
export async function contribute(viewer, input) {
  const { invite, quantity, dish_id, name } = entry.parse(input);
  const owner = await access(invite);
  const u = owner.user;
  const view = summary(owner, viewer);
  const d = view.menu.find((d) => d.id === dish_id);
  check(
    d && quantity * d.price <= view.remaining,
    "That dish or quantity no longer fits the shared cart and preferences.",
    "GROUP_LIMIT",
    409,
  );
  run(u, "add_to_cart", {
    restaurant_id: u.group.restaurant_id,
    dish_id,
    quantity,
  });
  u.group.recent = [
    { by: view.owner ? "Host" : name, dish: d.name, quantity },
    ...u.group.recent,
  ].slice(0, 10);
  await save(owner);
  return summary(owner, viewer);
}
