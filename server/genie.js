import { cityWeather, rankWeather } from "./weather.js";
import { modelCall } from "./model.js";
import { recover } from "./recovery.js";
import { withTools } from "./mcp.js";
import { Problem, clean, conflict } from "./catalogue.js";
import { invalidate } from "./commerce.js";
import { normalize, parse, mealTime } from "./language.js";
const reply = (kind, text, other = {}) => ({ kind, text, ...other });
const ask = (text) => reply("clarify", text);
const refuse = (text) => reply("refuse", text);
const preview = (p, extra = false) => {
  const list = p.items.map((d) => d.quantity + " × " + d.name).join(", ");
  return reply(
    extra ? "reconfirm" : "preview",
    (extra ? "This order is over ₹2,000. Please confirm again. " : "") +
      list +
      " from " +
      p.restaurant_name +
      " comes to ₹" +
      p.total +
      ". Estimated delivery in " +
      p.eta_minutes +
      " min to " +
      p.address +
      ", " +
      p.city +
      ". " +
      (extra ? "Confirm ₹" + p.total + "?" : "Shall I place this order?"),
    {
      cart: p.items,
      total: p.total,
      eta: p.eta_minutes,
      restaurant: p.restaurant_name,
    },
  );
};
const exactYes =
  /^(yes|yes please|yes confirm|yes place it|yes place the order|haan|han|haan ji|haan kar do|confirm|confirm order|place it|go ahead)$/;
function brief(o) {
  return o.status.replaceAll("_", " ").toLowerCase();
}
const choiceWords = ["first", "second", "third", "fourth"];
function suggest(u, context, options, qty, lead, kind = "suggest") {
  const offers = options
    .slice(0, 4)
    .map((r) => ({ ...r.best_match, restaurant: r.name }));
  u.context = { ...context, offers, qty };
  const prompt =
    offers.length === 1
      ? " Select the dish below to add it."
      : " Which one should I add?";
  return reply(kind, lead + prompt, { offers, qty });
}
function constraints(previous, p, budget) {
  const cap = Math.min(budget, p.budget ?? Infinity, previous.cap ?? Infinity);
  const allergens = [
    ...new Set([...(previous.allergens || []), ...p.filters.allergens]),
  ];
  const diet = ["jain", "veg", "eggetarian"].find((d) =>
    [previous.diet, p.filters.diet].includes(d),
  );
  return {
    cap,
    allergens,
    diet,
    eta: p.filters.max_eta_minutes ?? previous.eta,
  };
}
function chooseItem(cart, t) {
  const specific = cart.items.find((i) => t.includes(i.id.toLowerCase()));
  if (specific) return specific;
  const hits = cart.items.filter((i) =>
    i.name
      .toLowerCase()
      .split(" (")[0]
      .split(" ")
      .some((w) =>
        new RegExp("\\b" + w + "\\b").test(t.split(/ for | with /)[0]),
      ),
  );
  return hits.length === 1
    ? hits[0]
    : cart.items.length === 1
      ? cart.items[0]
      : null;
}
export async function chat(u, message, emit) {
  const original = structuredClone(u);
  try {
    return await withTools(u, emit, async (call) => {
      const text = normalize(message);
      const pending = u.pending;
      // A yes only applies to the immediately preceding, still-current preview.
      u.pending = null;
      const review = async () => {
        const p = await call("preview_order");
        u.pending = p.confirmation_id;
        return preview(p);
      };
      if (exactYes.test(text)) {
        if (!pending || pending !== u.preview?.confirmation_id)
          return ask(
            "I need to show you a current cart first. Would you like to review it?",
          );
        const o = await call("place_order", { confirmation_id: pending });
        if (!o.placed) {
          u.pending = o.confirmation_id;
          return preview(o, true);
        }
        return reply(
          "placed",
          "Order " +
            o.order_id +
            " placed with " +
            o.restaurant_name +
            " for ₹" +
            o.total +
            ". I’ll keep you updated here.",
          { order: o },
        );
      }
      if (
        /^(no|no thanks|nope|nahi|stop|never mind|cancel|don.t order|don.t place it)$/.test(
          text,
        )
      ) {
        invalidate(u);
        return reply(
          "decline",
          "I haven’t placed an order. You can edit your cart or start over.",
        );
      }
      const cancel =
        /^(?:please )?cancel (?:my |the )?order(?: tg [\w ]+)?(?: please)?$/.test(
          text,
        );
      if (cancel || /\b(track|where is|status)\b/.test(text)) {
        const order_id = message.match(/TG-[a-zA-Z0-9_-]{12}/)?.[0];
        if (text.includes("tg ") && !order_id)
          return ask("Which order ID should I use?");
        const order = await call(cancel ? "cancel_order" : "track_order", {
          order_id,
        });
        return reply(
          cancel ? "cancelled" : "tracking",
          "Order " + order.order_id + " is " + brief(order) + ".",
          { order },
        );
      }
      const c = await call("view_cart");
      if (
        /^(?:please )?(?:(?:show|view|review|place|preview|check|see|show me) )?(?:(?:my|the|this) )?(?:cart|order|checkout|check out|review|preview|order now)(?: please)?$/.test(
          text,
        )
      ) {
        return c.items.length
          ? review()
          : ask("Your cart is empty. What would you like to eat?");
      }
      if (
        /^(?:please )?(?:(?:clear|empty)(?:(?: my| the)? cart)?|remove everything|start over)$/.test(
          text,
        )
      ) {
        for (const d of c.items)
          await call("add_to_cart", { dish_id: d.id, operation: "remove" });
        u.context = {};
        u.group = null;
        return reply("empty", "Your cart is empty. We can start fresh.");
      }
      const p = parse(message),
        picked = chooseItem(c, p.t);
      if (p.unknownExclusion)
        return ask(
          "I can’t verify that restriction from our ingredient labels. Which listed allergen or diet should I filter for?",
        );
      const prev = u.context;
      const context = constraints(prev, p, c.budget);
      const { cap } = context;
      const conflicts = (d) =>
        conflict(d, context) || d.eta_minutes > (context.eta ?? Infinity);
      if (
        /\b(usual|reorder|repeat (?:my |the )?(?:last )?order|same as last time)\b/.test(
          text,
        )
      ) {
        const last = u.orders.find(
          (o) =>
            !o.cancelled &&
            (!p.restaurant ||
              clean(o.restaurant_name).includes(clean(p.restaurant))),
        );
        if (!last)
          return ask(
            "There’s no past order to repeat yet. Which dish should I look for?",
          );
        if (c.items.length)
          return ask(
            "Please clear your cart first. Would you like to keep these items?",
          );
        if (last.total > cap || last.items.some(conflicts))
          return refuse(
            "Your usual conflicts with this request. Would you like another option?",
          );
        for (const line of last.items)
          await call("add_to_cart", {
            dish_id: line.id,
            quantity: line.quantity,
          });
        u.context = context;
        return review();
      }
      if (/\b(remove|delete|take out)\b/.test(p.t)) {
        if (!picked) return ask("Which dish should I remove?");
        const left = await call("add_to_cart", {
          dish_id: picked.id,
          operation: "remove",
        });
        return left.items.length
          ? review()
          : reply("empty", "Removed " + picked.name + ". Your cart is empty.");
      }
      const setQty =
        !p.swap &&
        /\b(make (it|that)|set d\d{4}|change (it|that) to|double (it|that)|quantity)\b/.test(
          p.t,
        );
      if (setQty) {
        if (!picked || !p.qty)
          return ask(
            c.items.length
              ? "Which dish and quantity should I change?"
              : "Which dish would you like to order?",
          );
        const n = p.t.includes("double") ? picked.quantity * 2 : p.qty;
        if (c.items.some(conflicts))
          return refuse(
            "Your current items conflict with this request. Please review your cart.",
          );
        if (c.total - picked.subtotal + n * picked.price > cap)
          return refuse(
            "That quantity exceeds your ₹" +
              cap +
              " limit. I left your cart unchanged.",
          );
        await call("add_to_cart", {
          dish_id: picked.id,
          quantity: n,
          operation: "set",
        });
        u.context = context;
        return review();
      }
      if (p.swap && !picked)
        return ask("Which dish would you like me to swap?");
      const ordinal = choiceWords.findIndex((word) =>
        p.t.split(" ").includes(word),
      );
      const chosen =
        p.t.match(/^(?:add|choose|order) (d\d{4})\b/)?.[1]?.toUpperCase() ||
        prev.offers?.[ordinal]?.id;
      const offer = u.context.offers?.find((o) => o.id === chosen);
      const weatherRequest =
        /\b(weather|rainy|raining|monsoon|hot outside|cold outside|mausam|baarish|barish)\b/.test(
          p.t,
        );
      const discovery =
        !p.recognized &&
        !p.swap &&
        !chosen &&
        p.t.split(" ").length >= 4 &&
        /\b(food|dish|eat|craving|bite|snack|meal|something|restaurant|hungry|suggest|recommend|treat|wallet|wallet-friendly)\b/.test(
          p.t,
        );
      if (!p.recognized && !p.swap && !chosen && !weatherRequest && !discovery)
        return ask(
          "What are you in the mood for, a spicy meal, something mild or a dessert?",
        );
      const qty = p.qty ?? (p.swap ? picked.quantity : offer ? prev.qty : 1);
      if (!Number.isInteger(qty) || qty < 1 || qty > 50)
        return ask("How many servings would you like, from 1 to 50?");
      const left = cap - c.total + (p.swap ? picked.subtotal : 0);
      const max_price = Math.floor(left / qty);
      if (max_price < 1)
        return refuse(
          "There’s no room in this budget. Please review the ₹" +
            cap +
            " limit.",
        );
      const f = {
        ...p.filters,
        max_price,
        dish: chosen || p.query,
        cuisine: p.cuisine,
        diet: context.diet,
        allergens: context.allergens,
        max_eta_minutes: context.eta,
      };
      if (p.swap && p.less) {
        if (picked.spice_level === 1)
          return refuse(
            "That dish already has the lowest spice level, 1 out of 5.",
          );
        f.max_spice = picked.spice_level - 1;
      }
      if (c.items.some((d) => (!p.swap || picked.id !== d.id) && conflicts(d)))
        return ask(
          "An existing item conflicts with this request. Which item should I remove?",
        );

      const eligible = (r) =>
        (!p.restaurant || clean(r.name).includes(clean(p.restaurant))) &&
        (!c.items.length ||
          (p.swap && c.items.length === 1) ||
          c.restaurant_id === r.id);
      const search = async (args) =>
        (await call("search_restaurants", args)).restaurants.filter(eligible);
      let options = await search(f);
      if (!options.length) {
        if (chosen)
          return refuse(
            "This selection is no longer available. Please search again.",
          );
        return recover(call, u, p, f, qty, left, context, suggest, refuse);
      }
      const menuArgs = ({ sort, ...filters }) => filters;
      let menu;
      // Only use model proposals against this turn's eligible rows. User-specified
      // filters, delivery boundaries and spend limits always have precedence.
      if (!chosen && !p.swap && !p.restaurant) {
        const proposal = await modelCall(message, options, emit);
        if (proposal?.name === "search_restaurants") {
          const ranked = await search({ ...f, ...proposal.arguments });
          if (
            ranked.length &&
            f.sort === "rating" &&
            !/top rated|best rated|highest rat/.test(p.t)
          )
            options = ranked;
        } else if (proposal?.name === "get_menu") {
          menu = await call(proposal.name, {
            ...menuArgs(f),
            ...proposal.arguments,
          });
          const index = options.findIndex((r) => r.id === menu.restaurant.id);
          if (index > 0 && f.sort === "rating")
            options.unshift(...options.splice(index, 1));
        }
      }
      if (weatherRequest || p.t.includes("surprise me")) {
        const weather = await cityWeather(u.profile.city);
        const { sorted, lead } = rankWeather(options, weather, mealTime());
        const choice = suggest(
          u,
          context,
          sorted,
          qty,
          u.profile.city + " · " + lead,
        );
        return { ...choice, weather };
      }
      if ((p.browse || discovery) && !chosen && !p.swap) {
        return suggest(
          u,
          context,
          options,
          qty,
          "Here are my picks in " + u.profile.city + ".",
        );
      }
      const match = options[0];
      if (menu?.restaurant.id !== match.id)
        menu = await call("get_menu", {
          restaurant_id: match.id,
          ...menuArgs(f),
        });
      const d = menu.dishes.find((d) => d.id === match.best_match.id);
      if (!d)
        return refuse(
          "I couldn’t verify this dish on the menu. Please try a different option.",
        );
      await call("add_to_cart", {
        restaurant_id: match.id,
        dish_id: d.id,
        quantity: qty,
        replace_dish_id: p.swap ? picked.id : undefined,
      });
      u.context = context;
      return review();
    });
  } catch (e) {
    if (!(e instanceof Problem)) throw e;
    Object.assign(u, original);
    invalidate(u);
    return refuse(e.message);
  }
}
