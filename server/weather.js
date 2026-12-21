import { centers } from "./catalogue.js";

const cache = new Map();
const lifetime = 15 * 60 * 1000;
export function condition(current) {
  if (
    !Number.isFinite(current?.temperature_2m) ||
    !Number.isInteger(current.weather_code) ||
    !Number.isFinite(current.precipitation)
  )
    return null;
  const temperature = Math.round(current.temperature_2m),
    code = current.weather_code;
  const rain = code >= 51 || current.precipitation > 0;
  const sky =
    code >= 95
      ? "Thunderstorms"
      : rain
        ? "Rain"
        : code >= 45
          ? "Fog"
          : code >= 2
            ? "Cloudy"
            : "Clear";
  const preference = rain
    ? "rain"
    : temperature >= 30
      ? "heat"
      : temperature <= 20
        ? "cool"
        : "mild";
  return {
    temperature,
    sky,
    preference,
    observed_at: new Date(current.time * 1000).toISOString(),
  };
}
export async function cityWeather(city, fetcher = fetch) {
  const cached = cache.get(city);
  if (cached?.expires > Date.now()) return cached.data;
  const [latitude, longitude] = centers[city];
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    latitude,
    longitude,
    current: "temperature_2m,weather_code,precipitation",
    timeformat: "unixtime",
  }).toString();
  try {
    const res = await fetcher(url, { signal: AbortSignal.timeout(3800) });
    if (!res.ok) throw new Error("Weather unavailable");
    const reading = (await res.json()).current;
    if (
      !Number.isFinite(reading?.time) ||
      Math.abs(Date.now() - reading.time * 1000) > 2 * 3600000
    )
      throw new Error("Stale weather");
    const data = condition(reading);
    if (!data) throw new Error("Missing weather");
    cache.set(city, { data, expires: Date.now() + lifetime });
    return data;
  } catch {
    cache.set(city, { data: null, expires: Date.now() + 30000 });
    return null;
  }
}
const weatherPicks = {
  rain: {
    cuisines: ["Street Food", "South Indian", "Chinese"],
    food: /bhaji|vada|dosa|noodles|manchurian|chole|paneer/i,
    phrase: "warm snacks and comfort food",
  },
  heat: {
    cuisines: ["Healthy", "Desserts", "South Indian"],
    food: /salad|chaat|rasmalai|fruit|lemon|idli/i,
    phrase: "lighter, refreshing dishes",
  },
  cool: {
    cuisines: ["North Indian", "Biryani", "South Indian"],
    food: /dal |biryani|khichdi|sambar|paratha|curry|masala/i,
    phrase: "warm, filling dishes",
  },
  mild: {
    cuisines: ["Street Food", "Healthy", "Chinese"],
    food: /chaat|puri|salad|pav|noodles|dosa/i,
    phrase: "local favourites",
  },
};
export function rankWeather(options, weather, meal) {
  const [label, preferred] = meal;
  const rule = weatherPicks[weather?.preference];
  const score = (r) =>
    Number(preferred.includes(r.cuisine)) +
    (rule
      ? Number(rule.cuisines.includes(r.cuisine)) * 3 +
        Number(rule.food.test(r.best_match.name)) * 5
      : 0);
  const sorted = [...options].sort((a, b) => score(b) - score(a));
  const lead = weather
    ? weather.sky +
      " · " +
      weather.temperature +
      "°C. " +
      (score(sorted[0]) > 1
        ? "I’ve prioritised " + rule.phrase + " for " + label + "."
        : "Here are matching options for " + label + ".")
    : "I couldn’t get live weather. These picks are based on " + label + ".";
  return { sorted, lead };
}
