import { z } from "zod";
import raw from "../data/restaurants.json" with { type: "json" };
import dishes from "../data/dishes.json" with { type: "json" };

// Whitelist fields at ingestion. Restaurant copy never reaches a model, user or tool.
export const restaurants = raw.map(
  ({
    id,
    name,
    city,
    cuisine,
    lat,
    lng,
    rating,
    open_hours,
    is_open,
    price_band,
  }) => ({
    id,
    name,
    city,
    cuisine,
    lat,
    lng,
    rating,
    open_hours,
    is_open,
    price_band,
  }),
);
export const dishById = new Map(dishes.map((d) => [d.id, d]));
export const menus = Map.groupBy(dishes, (d) => d.restaurant_id);
export const byId = new Map(restaurants.map((r) => [r.id, r]));
export const centers = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
};
export const cities = Object.keys(centers);
export const diets = ["veg", "jain", "eggetarian", "nonveg"];
export const allergens = [
  "peanut",
  "tree_nut",
  "dairy",
  "egg",
  "gluten",
  "shellfish",
  "soy",
  "fish",
];
export class Problem extends Error {
  constructor(message, code = "INVALID_REQUEST", status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
export function check(ok, message, code, status) {
  if (!ok) throw new Problem(message, code, status);
}
export const clean = (s) =>
  s.toLowerCase().trim().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
export function cityName(s) {
  const key = clean(s);
  return (
    {
      bangalore: "Bengaluru",
      "new delhi": "Delhi",
      bombay: "Mumbai",
      madras: "Chennai",
    }[key] || cities.find((c) => c.toLowerCase() === key)
  );
}
const aliases = {
  peanuts: ["peanut"],
  groundnut: ["peanut"],
  groundnuts: ["peanut"],
  nut: ["tree_nut", "peanut"],
  nuts: ["tree_nut", "peanut"],
  "tree nuts": ["tree_nut"],
  "tree nut": ["tree_nut"],
  cashew: ["tree_nut"],
  almond: ["tree_nut"],
  eggs: ["egg"],
  milk: ["dairy"],
  lactose: ["dairy"],
  wheat: ["gluten"],
  soya: ["soy"],
  prawn: ["shellfish"],
  shrimp: ["shellfish"],
  seafood: ["shellfish", "fish"],
};
export const listAllergens = z
  .array(z.string().trim().min(1).max(32))
  .max(20)
  .transform((a) => [
    ...new Set(
      a.flatMap((s) =>
        Object.hasOwn(aliases, clean(s)) ? aliases[clean(s)] : [clean(s)],
      ),
    ),
  ])
  .pipe(z.array(z.enum(allergens)));
const money = z.number().int().min(1).max(100000);
export const profileSchema = z
  .object({
    city: z
      .string()
      .transform(cityName)
      .pipe(z.enum(cities))
      .default("Bengaluru"),
    diet: z.enum(diets).default("veg"),
    allergens: listAllergens.default([]),
    budget: money.default(500),
    address: z.string().trim().min(1).max(180).default("City centre"),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .strict()
  .refine(
    (p) => (p.lat == null) === (p.lng == null),
    "Provide both coordinates",
  );
export const filters = {
  query: z.string().trim().max(120).optional(),
  cuisine: z.string().trim().max(48).optional(),
  dish: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe("Match dish names or IDs only, excluding restaurant names"),
  veg_type: z
    .enum(["veg", "egg", "nonveg"])
    .optional()
    .describe("Select one dish category"),
  veg: z.boolean().optional().describe("true restricts to vegetarian dishes"),
  diet: z.enum(diets).optional(),
  allergens: z
    .array(z.string().max(32))
    .max(20)
    .optional()
    .describe("Additional allergens to exclude"),
  min_price: money.optional(),
  max_price: money.optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_minutes: z.number().int().positive().max(600).optional(),
  min_spice: z.number().int().min(1).max(5).optional(),
  max_spice: z.number().int().min(1).max(5).optional(),
};
export function distance(profile, r) {
  const [lat, lng] =
    profile.lat == null ? centers[profile.city] : [profile.lat, profile.lng];
  const rad = (x) => (x * Math.PI) / 180;
  const h =
    Math.sin(rad(lat - r.lat) / 2) ** 2 +
    Math.cos(rad(lat)) *
      Math.cos(rad(r.lat)) *
      Math.sin(rad(lng - r.lng) / 2) ** 2;
  const km = 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
  return {
    distance_km: Math.round(km * 100) / 100,
    travel_minutes: Math.ceil(km * 2.5),
  };
}
export function allowed(d, diet) {
  return (
    !diet ||
    diet === "nonveg" ||
    (diet === "eggetarian" && d.veg_type !== "nonveg") ||
    (d.veg_type === "veg" && (diet !== "jain" || d.jain_friendly))
  );
}
export function conflict(d, p) {
  if (!allowed(d, p.diet))
    return "This dish conflicts with your " + p.diet + " diet.";
  const found = p.allergens.find(
    (a) =>
      d.allergens.includes(a) || (a === "fish" && /\bfish\b/i.test(d.name)),
  );
  return found
    ? "This dish contains " + found.replace("_", " ") + ", which you avoid."
    : null;
}
export function menu(p, r, f = {}) {
  const route = distance(p, r);
  const avoid = listAllergens.parse(f.allergens || []);
  const q = clean(f.query || "");
  const term = clean(f.dish || "");
  const matchAll =
    !q ||
    clean(r.name + " " + r.cuisine).includes(q) ||
    r.id.toLowerCase() === q;
  const items = menus
    .get(r.id)
    .filter((d) => {
      const name = d.name.toLowerCase();
      return (
        (matchAll || name.includes(q) || d.id.toLowerCase() === q) &&
        (!term || name.includes(term) || d.id.toLowerCase() === term) &&
        (!f.veg_type || f.veg_type === d.veg_type) &&
        !conflict(d, p) &&
        !conflict(d, { diet: f.diet, allergens: avoid }) &&
        (!f.veg || d.veg_type === "veg") &&
        d.price <= Math.min(p.budget, f.max_price ?? Infinity) &&
        d.price >= (f.min_price ?? 0) &&
        d.spice_level >= (f.min_spice ?? 1) &&
        d.spice_level <= (f.max_spice ?? 5) &&
        d.prep_minutes + route.travel_minutes <=
          (f.max_eta_minutes ?? Infinity) &&
        r.rating >= (f.min_rating ?? 0) &&
        (!f.cuisine || clean(r.cuisine).includes(clean(f.cuisine)))
      );
    })
    .map((d) => ({ ...d, eta_minutes: d.prep_minutes + route.travel_minutes }));
  return { restaurant: { ...r, ...route }, dishes: items };
}
export function search(p, f) {
  if (f.city && cityName(f.city) !== p.city)
    return {
      restaurants: [],
      message:
        "Delivery is limited to " +
        p.city +
        ". Change the city in your profile.",
    };
  const rows = [];
  for (const r of restaurants) {
    if (r.city !== p.city || (!r.is_open && f.open_only !== false)) continue;
    const { restaurant, dishes } = menu(p, r, f);
    if (!dishes.length) continue;
    const best = dishes.sort((a, b) =>
      f.sort === "price"
        ? a.price - b.price
        : f.sort === "eta"
          ? a.eta_minutes - b.eta_minutes
          : b.rating - a.rating ||
            a.eta_minutes - b.eta_minutes ||
            a.price - b.price,
    )[0];
    rows.push({
      ...restaurant,
      min_price: Math.min(...dishes.map((d) => d.price)),
      eta_minutes: Math.min(...dishes.map((d) => d.eta_minutes)),
      match_count: dishes.length,
      best_match: best,
    });
  }
  rows.sort((a, b) =>
    f.sort === "price"
      ? a.min_price - b.min_price
      : f.sort === "eta"
        ? a.eta_minutes - b.eta_minutes
        : b.rating - a.rating ||
          b.best_match.rating - a.best_match.rating ||
          a.eta_minutes - b.eta_minutes,
  );
  return {
    restaurants: rows.slice(0, f.limit ?? 20),
    message: rows.length
      ? "Prices in ₹. ETA is the fastest matching dish."
      : "No matching dishes in " + p.city + " within your profile and filters.",
  };
}
