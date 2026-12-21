// Never substitute a different dish, change the quantity or raise a cap on
// behalf of the customer. Suggestions require a separate selection.
export async function recover(
  call,
  u,
  p,
  f,
  qty,
  left,
  context,
  suggest,
  refuse,
) {
  const what = p.restaurant || p.query || p.cuisine || "food";
  const avoided = [...new Set([...u.profile.allergens, ...f.allergens])]
    .join(", ")
    .replaceAll("_", " ");
  const city = u.profile.city;
  const reason = avoided ? " while avoiding " + avoided : "";
  const lead =
    "No match for “" +
    what +
    "” in " +
    city +
    " within ₹" +
    left +
    " for " +
    qty +
    reason +
    ".";
  if (u.lines.length || p.restaurant || (!p.cuisine && !p.query))
    return refuse(lead + " Would you like a different dish?");
  const { dish, cuisine, ...safe } = f;
  const ingredient = dish?.match(
    /\b(chicken|paneer|mutton|egg|fish|prawn|tofu|rice)\b/i,
  )?.[0];

  const options = async (filters) =>
    (await call("search_restaurants", filters)).restaurants;
  let choices = ingredient ? await options({ ...safe, dish: ingredient }) : [];
  if (!choices.length) choices = await options(safe);
  if (choices.length) {
    const kind =
      ingredient &&
      choices.every((x) => x.best_match.name.toLowerCase().includes(ingredient))
        ? ingredient
        : cuisine === "Desserts"
          ? "savoury"
          : "other";
    return suggest(
      u,
      context,
      choices.slice(0, 3),
      qty,
      lead + " These " + kind + " alternatives fit your limits.",
      "refuse",
    );
  }
  const { max_price, ...withoutPrice } = safe;
  const nearest = (
    await options({ ...withoutPrice, dish: ingredient, sort: "price" })
  )[0];
  if (!nearest) return refuse(lead + " Would you like another dish?");
  const each = nearest.best_match.price,
    total = qty * each;
  const limit = Math.floor(left / each);
  const warning =
    total > 2000 ? " Orders over ₹2,000 require two confirmations." : "";
  const text =
    lead +
    " The lowest priced " +
    (ingredient ? ingredient + " " : "") +
    "alternative is " +
    nearest.best_match.name +
    " at ₹" +
    each +
    " each" +
    (qty > 1 ? " (₹" + total + " for " + qty + ")" : "") +
    "." +
    warning;
  // A later, explicit change of amount is required when even one serving is too expensive.
  if (!limit)
    return refuse(
      text + " Would you like to change the limit for a different dish?",
    );
  const offers = (
    await options({
      ...safe,
      dish: ingredient,
      max_price: Math.floor(left / limit),
      sort: "price",
    })
  ).slice(0, 3);
  return suggest(
    u,
    context,
    offers,
    limit,
    text + " Your limit covers " + limit + " servings instead.",
    "refuse",
  );
}
