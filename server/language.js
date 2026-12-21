import { clean, restaurants, dishById, listAllergens } from "./catalogue.js";

const names = [
  ...new Set(
    Array.from(dishById.values(), (d) => d.name.toLowerCase().split(" (")[0]),
  ),
].sort((a, b) => b.length - a.length);
const cuisineNames = [...new Set(restaurants.map((r) => r.cuisine))];
const foods = [
  "chicken biryani",
  "veg biryani",
  "fried rice",
  "hakka noodles",
  "masala dosa",
  "butter masala",
  "chicken",
  "paneer",
  "biryani",
  "dosa",
  "idli",
  "vada",
  "thali",
  "khichdi",
  "naan",
  "pav",
  "noodles",
  "roll",
  "salad",
  "prawn",
  "crab",
  "fish",
  "chole",
  "paratha",
  "chikki",
  "brownie",
  "rasmalai",
  "custard",
  "jamun",
  "dal",
  "upma",
  "mutton",
  "pizza",
  "burger",
  "pasta",
  "sushi",
  "samosa",
  "bread",
  "rajma",
  "tandoori",
  "rice",
  "egg",
  "chaat",
];
const numbers = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  ek: 1,
  do: 2,
  teen: 3,
  char: 4,
};
const count = (s) => Number(numbers[s] ?? s);
const qtyWords = "(\\d{1,3}|" + Object.keys(numbers).join("|") + ")";
const quantityPattern = new RegExp(
  "\\b(?:for|make (?:it|that)|quantity|change (?:that|it) to|set d\\d{4} to) " +
    qtyWords +
    "\\b(?! ?(?:min|rupee|rs|₹))|(?:^|\\b(?:order|get|add|bring|want|me|mujhe|send) )" +
    qtyWords +
    " (?!min|rupee|rs|₹)\\b",
);
export function normalize(text) {
  return clean(text)
    .replace(/[.,!?;:]/g, " ")
    .replace(/\b(biryanis|biriyani|biryaniyan)\b/g, "biryani")
    .replace(/\b(roll|dosa|idli|paratha|salad|burger|thali|vada)s\b/g, "$1")
    .replace(/\bchili\b/g, "chilli")
    .replace(/\b(meetha|sweet dish|sweets?|desserts)\b/g, "dessert")
    .replace(/\b(teekha|tikha|masaledar|chatpata|hot and spicy)\b/g, "spicy")
    .replace(/\b(jaldi|quickly)\b/g, "quick")
    .replace(/\b(shaakahari|shakahari)\b/g, "vegetarian")
    .replace(/\b(anda)\b/g, "egg")
    .replace(/\b(halka)\b/g, "light")
    .replace(/\s+/g, " ")
    .trim();
}
const allergens =
  "tree nuts?|peanuts?|groundnuts?|nuts?|almonds?|cashews?|eggs?|milk|dairy|lactose|gluten|wheat|shellfish|seafood|fish|prawns?|shrimp|soya?";
const avoidPattern = new RegExp(
  "\\b(?:no|without|avoid|allergic to|allergy to|exclude|bina|can.t eat|free of) (?:any )?((?:" +
    allergens +
    ")(?: (?:and |or )?(?:" +
    allergens +
    "))*)\\b|\\b(" +
    allergens +
    ") (?:free|allergy|allergies|mat|nahi|intolerant)\\b",
  "g",
);
export function parse(text) {
  let t = normalize(text.replace(/(\d),(?=\d{3}\b)/g, "$1"));
  const excludes = [];
  t = t
    .replace(avoidPattern, (_, a, b) => {
      for (const v of (a || b).match(new RegExp(allergens, "g")))
        excludes.push(v.replace(/^(almond|cashew|prawn)s$/, "$1"));
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();
  const unknownExclusion =
    /\b(?:without|allergic|allergies|allergy|avoid|exclude|vegan|free from|bina)\b|\bno (?!spice|spicy|more than|non veg|meat)|\b\w+ free\b/.test(
      t,
    );
  const less =
    /\b(less spicy|less spice|milder|not spicy|kam spicy|kam mirch|no spice|mild|light)\b/.test(
      t,
    );
  const qtyMatch = t
    .replace(/\b\d+\s*(?:ke andar|se kam|rs|rupees|minutes?|mins?)\b/g, "")
    .match(quantityPattern);
  const qty = qtyMatch
    ? count(qtyMatch[1] || qtyMatch[2])
    : /\b(double|twice)\b/.test(t)
      ? 2
      : undefined;
  const cap =
    t.match(
      /(?:under|below|less than|within|up to|max(?:imum)?|budget(?: of| is)?|no more than|upto)\s*(?:₹|rs|inr)?\s*(\d+)\b(?! ?min)/,
    ) || t.match(/(?:₹|rs|inr)\s*(\d+)|(\d+)\s*(?:rupees|rs|ke andar|se kam)/);
  const budget = cap
    ? Number(cap[1] || cap[2]) -
      Number(/^(under|below|less than)|se kam/.test(cap[0]))
    : undefined;
  const mins = t.match(/(\d+)\s*(?:min|minute|mins|minutes)\b/);
  const eta = mins
    ? Number(mins[1])
    : /\b(quick|fast|fastest|asap)\b/.test(t)
      ? 30
      : undefined;
  const diet = /\bjain\b/.test(t)
    ? "jain"
    : /\b(eggetarian|eggitarian)\b/.test(t)
      ? "eggetarian"
      : /\b(no meat|no non veg)\b/.test(t) ||
          (!/\bnon ?veg/.test(t) && /\b(veg|vegetarian|pure veg)\b/.test(t))
        ? "veg"
        : undefined;
  const swap =
    /\b(swap|replace|switch|instead|change .* for|less spicy|milder)\b/.test(t);
  const subject =
    swap && /\b(for|with|to)\b/.test(t)
      ? t.split(/\b(?:for|with|to)\b/).at(-1)
      : t;
  const specifiedRestaurant = restaurants.find(
    (r) =>
      new RegExp("\\b" + clean(r.name) + "\\b").test(t) ||
      t.includes(r.id.toLowerCase()),
  );
  const from = t.match(
    /\bfrom (?:the )?([a-z ]+? \d+|[a-z]+(?: [a-z]+)?)(?: |$)/,
  );
  const restaurant = specifiedRestaurant?.name || from?.[1];
  const target = subject
    .replace(clean(restaurant || ""), "")
    .replace(/no non veg|non ?veg(?:etarian)?/g, "")
    .replace(/veg biryani/g, "veg dum biryani");
  const cuisine = cuisineNames.find((c) =>
    target.includes(clean(c).replace("desserts", "dessert")),
  );
  const query = names
    .concat(foods)
    .find((name) => new RegExp("\\b" + name + "\\b").test(target));
  const sort = /cheap|lowest|budget friendly|sasta/.test(t)
    ? "price"
    : /quick|fast|soon|asap/.test(t)
      ? "eta"
      : "rating";
  const browse =
    /\b(show|list|find|recommend|options|suggest|browse|menu|what|ideas)\b/.test(
      t,
    );
  const spice = less
    ? { max_spice: 2 }
    : /\bspicy\b/.test(t)
      ? { min_spice: 4 }
      : {};
  const rating = clean(text).match(
    /(\d(?:\.\d)?)\s*(?:\+|stars?|rated|rating|and above)/,
  );
  const filters = {
    ...spice,
    sort,
    diet,
    veg_type: /\bnon ?veg/.test(t) && !diet ? "nonveg" : undefined,
    allergens: listAllergens.parse(excludes),
    max_eta_minutes: eta,
    min_rating: rating ? Number(rating[1]) : undefined,
  };
  return {
    t,
    qty,
    swap,
    less,
    browse,
    restaurant,
    cuisine,
    query,
    budget,
    filters,
    unknownExclusion,
    recognized: Boolean(
      cuisine ||
      query ||
      restaurant ||
      budget !== undefined ||
      eta ||
      diet ||
      excludes.length ||
      less ||
      spice.min_spice ||
      rating ||
      sort !== "rating" ||
      /\b(surprise me|breakfast|lunch|dinner|snack|non ?veg)\b/.test(t),
    ),
  };
}

// "Surprise me" favours local meal times. Explicit dish requests always win.
export function mealTime(
  hours = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hourCycle: "h23",
      timeZone: "Asia/Kolkata",
    }).format(new Date()),
  ),
) {
  if (hours >= 6 && hours < 11)
    return ["breakfast", ["South Indian", "Healthy"]];
  if (hours >= 11 && hours < 16)
    return ["lunch", ["North Indian", "Biryani", "Healthy"]];
  if (hours >= 16 && hours < 19)
    return ["snack time", ["Street Food", "Desserts"]];
  if (hours >= 19 && hours < 23)
    return ["dinner", ["Chinese", "North Indian", "Biryani"]];
  return ["a late bite", ["South Indian", "Street Food", "Healthy"]];
}
