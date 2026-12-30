import { fetchText, parseObject } from "./publicData";
type Obj = Record<string, any>;

export class WeatherInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WeatherInputError";
  }
}

function fail(message: string): never {
  throw new WeatherInputError(message);
}

function numeric(v: unknown, name: string, min: number, max: number, integer = false): number {
  const n = typeof v === "number" ? v
    : typeof v === "string" && /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(v.trim()) ? Number(v.trim()) : NaN;
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
    fail('"' + name + '" must be ' + (integer ? "an integer" : "a number") + " between " + min + " and " + max + ".");
  }
  return n;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function round(n: number | null, digits = 1): number | null {
  if (n === null) return null;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
function norm(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
function contains(haystack: string, needle: string): boolean {
  return (" " + haystack + " ").includes(" " + needle + " ");
}
function truncate(n: number): string {
  const t = Math.trunc(n * 10000) / 10000;
  return String(Object.is(t, -0) ? 0 : t);
}

const ALIASES: Record<string, string[]> = {
  "us": ["united states", "us", "usa"],
  "usa": ["united states", "us", "usa"],
  "united states of america": ["united states", "us", "usa"],
  "uk": ["united kingdom", "england", "scotland", "wales", "northern ireland", "uk"],
  "uae": ["united arab emirates"],
  "czech republic": ["czechia", "czech republic"],
};

interface Location {
  name: string;
  description: string | null;
  latitude: number;
  longitude: number;
  source: string;
  url?: string;
}

async function geocode(city: string): Promise<Location> {
  const parts = city.split(",").map(s => s.trim()).filter(Boolean);
  const base = norm(parts[0] ?? "");
  if (!base || parts.length > 4) fail('"city" must name a city, optionally followed by a region or country.');
  const p = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: city,
    gsrlimit: "8",
    gsrnamespace: "0",
    prop: "coordinates|description",
    coprimary: "primary",
    redirects: "1",
    format: "json",
    formatversion: "2",
  });
  const d = parseObject((await fetchText("https://en.wikipedia.org/w/api.php?" + p.toString(), 24 * 3600_000, 200_000)).text);
  if (d.error) throw new Error("City lookup service returned an error");
  if (d.query !== undefined && (!d.query || typeof d.query !== "object")) throw new Error("Invalid city lookup response");
  const pages = d.query?.pages ?? [];
  if (!Array.isArray(pages)) throw new Error("Invalid city lookup response");

  const candidates: { loc: Location; score: number }[] = [];
  for (const page of pages as Obj[]) {
    if (!page || typeof page.title !== "string" || !Array.isArray(page.coordinates)) continue;
    const c = page.coordinates.find((x: Obj) => x && num(x.lat) !== null && num(x.lon) !== null &&
      Math.abs(x.lat) <= 90 && Math.abs(x.lon) <= 180 && (x.globe === undefined || x.globe === "earth"));
    if (!c) continue;
    const title = norm(page.title);
    const description = typeof page.description === "string" ? page.description.slice(0, 240) : "";
    const desc = norm(description);
    const combined = title + " " + desc;
    if (!contains(title, base) && title !== norm(city)) {
      // Allow redirects only when the requested name redirected to this article.
      const redirects = Array.isArray(d.query?.redirects) ? d.query.redirects as Obj[] : [];
      if (!redirects.some(r => norm(String(r.from ?? "")) === base && r.to === page.title)) continue;
    }
    const qualifiersMatch = parts.slice(1).every(part => {
      const q = norm(part);
      const choices = [...(Object.prototype.hasOwnProperty.call(ALIASES, q) ? ALIASES[q]! : [q])];
      if (/^[a-z]{2}$/.test(q) && !Object.prototype.hasOwnProperty.call(ALIASES, q)) {
        try {
          const country = new Intl.DisplayNames(["en"], { type: "region" }).of(q.toUpperCase());
          if (country && norm(country) !== q) choices.push(norm(country));
        } catch { /* Keep literal qualifier. */ }
      }
      return choices.some(choice => contains(combined, choice));
    });
    if (!qualifiersMatch) continue;
    let score = -Number(page.index ?? 10);
    if (title === norm(city)) score += 100;
    else if (title === base) score += 80;
    else if (title.startsWith(base + " ")) score += 35;
    if (/\b(city|capital|town|village|municipality|commune|settlement|borough|metropolis|island|state|region|country|district|county|parish|prefecture)\b/.test(desc)) score += 40;
    if (/\b(airport|club|university|church|diocese|station|stadium|battle|museum|building|hospital|wall)\b/.test(desc) &&
        !/\b(airport|club|university|church|diocese|station|stadium|battle|museum|building|hospital|wall)\b/.test(base)) score -= 50;
    candidates.push({
      score,
      loc: {
        name: page.title.slice(0, 200),
        description: description || null,
        latitude: c.lat,
        longitude: c.lon,
        source: "Wikipedia",
        url: "https://en.wikipedia.org/wiki/" + encodeURIComponent(page.title.replace(/ /g, "_")),
      },
    });
  }
  candidates.sort((a, b) => b.score - a.score);
  if (!candidates[0]) fail("Location not found. Try a city with its country (for example, Paris, France) or provide latitude and longitude.");
  return candidates[0].loc;
}

function condition(entry: Obj | undefined): string | null {
  const symbol = entry?.data?.next_1_hours?.summary?.symbol_code ??
    entry?.data?.next_6_hours?.summary?.symbol_code ??
    entry?.data?.next_12_hours?.summary?.symbol_code;
  return typeof symbol === "string" ? symbol.replace(/_(day|night|polartwilight)$/, "") : null;
}

export async function getWeather(input: Record<string, unknown>) {
  const hasCity = input.city !== undefined;
  const hasLat = input.latitude !== undefined;
  const hasLon = input.longitude !== undefined;
  if (hasCity && (hasLat || hasLon)) fail('Provide either "city" or both "latitude" and "longitude", not both.');
  if (!hasCity && !(hasLat && hasLon)) fail('Provide "city" or both "latitude" and "longitude".');
  let city = "";
  let latitude = 0;
  let longitude = 0;
  if (hasCity) {
    if (typeof input.city !== "string" || input.city.trim().length < 2 || input.city.trim().length > 100 ||
        !/^[\p{L}\p{M}\p{N} ,.'’()-]+$/u.test(input.city.trim())) {
      fail('"city" must be a place name between 2 and 100 characters, e.g. "London" or "Paris, France".');
    }
    city = input.city.trim();
  } else {
    latitude = numeric(input.latitude, "latitude", -90, 90);
    longitude = numeric(input.longitude, "longitude", -180, 180);
  }
  const days = input.days === undefined ? 3 : numeric(input.days, "days", 1, 7, true);
  const hours = input.hours === undefined ? 6 : numeric(input.hours, "hours", 0, 24, true);
  const units = input.units === undefined ? "metric" : input.units;
  if (units !== "metric" && units !== "imperial") fail('"units" must be "metric" or "imperial".');
  const timezone = input.timezone === undefined ? "UTC" : input.timezone;
  if (typeof timezone !== "string" || timezone.length < 1 || timezone.length > 64 || !/^[A-Za-z0-9_+/.-]+$/.test(timezone)) {
    fail('"timezone" must be an IANA time zone, e.g. "Europe/Bratislava" or "UTC".');
  }
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
  } catch {
    return fail('"timezone" must be an IANA time zone, e.g. "Europe/Bratislava" or "UTC".');
  }
  const dateOf = (ms: number): string => {
    const parts = formatter.formatToParts(new Date(ms));
    const get = (type: string) => parts.find(p => p.type === type)?.value ?? "";
    return get("year") + "-" + get("month") + "-" + get("day");
  };

  const location: Location = hasCity ? await geocode(city) : {
    name: truncate(latitude) + ", " + truncate(longitude),
    description: null, latitude, longitude, source: "coordinates",
  };
  const params = new URLSearchParams({ lat: truncate(location.latitude), lon: truncate(location.longitude) });
  const response = await fetchText("https://api.met.no/weatherapi/locationforecast/2.0/compact?" + params.toString(), 30 * 60_000);
  const d = parseObject(response.text);
  const raw = d.properties?.timeseries;
  if (!Array.isArray(raw) || raw.length === 0) throw new Error("Invalid weather forecast response");
  const series = (raw as Obj[])
    .filter(e => e && typeof e.time === "string" && Number.isFinite(Date.parse(e.time)) && num(e.data?.instant?.details?.air_temperature) !== null)
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  if (series.length === 0) throw new Error("Invalid weather forecast response");

  const now = Date.now();
  let start = 0;
  for (let i = 0; i < series.length; i++) {
    if (Date.parse(series[i]!.time) <= now) start = i;
    else break;
  }
  const upcoming = series.slice(start);
  if (now - Date.parse(upcoming[0]!.time) > 12 * 3600_000 || Date.parse(upcoming[0]!.time) - now > 12 * 3600_000) {
    throw new Error("Weather forecast is out of date");
  }

  const imperial = units === "imperial";
  const temp = (v: number | null) => v === null ? null : round(imperial ? v * 9 / 5 + 32 : v);
  const wind = (v: number | null) => v === null ? null : round(imperial ? v * 2.236936 : v * 3.6);
  const rain = (v: number | null) => v === null ? null : round(imperial ? v / 25.4 : v, 2);

  function point(e: Obj) {
    const x: Obj = e.data.instant.details;
    const one = num(e.data.next_1_hours?.details?.precipitation_amount);
    return {
      time: e.time as string,
      temperature: temp(num(x.air_temperature)),
      condition: condition(e),
      humidityPercent: num(x.relative_humidity),
      windSpeed: wind(num(x.wind_speed)),
      windFromDegrees: num(x.wind_from_direction),
      cloudCoverPercent: num(x.cloud_area_fraction),
      pressureHpa: num(x.air_pressure_at_sea_level),
      precipitationNextHour: rain(one),
    };
  }

  const firstDate = dateOf(now);
  const wanted = Array.from({ length: days }, (_, i) =>
    new Date(Date.parse(firstDate + "T12:00:00Z") + i * 86400_000).toISOString().slice(0, 10));

  interface Day {
    date: string;
    temps: number[];
    winds: number[];
    precipitation: number;
    precipitationHours: number;
    symbols: string[];
  }
  const daily = new Map<string, Day>(wanted.map(date => [date, {
    date, temps: [], winds: [], precipitation: 0, precipitationHours: 0, symbols: [],
  }]));
  let coveredUntil = 0;
  let maxWind = 0;
  let totalRain = 0;
  let totalRainHours = 0;
  let minTemp = Infinity;
  let maxTemp = -Infinity;

  for (let i = 0; i < upcoming.length; i++) {
    const e = upcoming[i]!;
    const ms = Date.parse(e.time);
    const day = daily.get(dateOf(ms));
    if (!day) continue;
    const x: Obj = e.data.instant.details;
    const t = x.air_temperature as number;
    day.temps.push(t);
    minTemp = Math.min(minTemp, t);
    maxTemp = Math.max(maxTemp, t);
    const w = num(x.wind_speed);
    if (w !== null) {
      day.winds.push(w);
      maxWind = Math.max(maxWind, w);
    }
    const sym = condition(e);
    if (sym) day.symbols.push(sym);

    if (ms < coveredUntil) continue;
    const next = upcoming[i + 1];
    const delta = next ? (Date.parse(next.time) - ms) / 3600_000 : 1;
    let amount: number | null = null;
    let span = 0;
    if (delta <= 1 && num(e.data.next_1_hours?.details?.precipitation_amount) !== null) {
      amount = e.data.next_1_hours.details.precipitation_amount;
      span = 1;
    } else if (num(e.data.next_6_hours?.details?.precipitation_amount) !== null) {
      amount = e.data.next_6_hours.details.precipitation_amount;
      span = 6;
    } else if (num(e.data.next_1_hours?.details?.precipitation_amount) !== null) {
      amount = e.data.next_1_hours.details.precipitation_amount;
      span = 1;
    }
    if (amount !== null) {
      day.precipitation += amount;
      day.precipitationHours += span;
      totalRain += amount;
      totalRainHours += span;
      coveredUntil = ms + span * 3600_000;
    }
  }

  const forecast = [...daily.values()].filter(day => day.temps.length > 0).map(day => {
    const counts = new Map<string, number>();
    for (const s of day.symbols) counts.set(s, (counts.get(s) ?? 0) + 1);
    const dominant = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return {
      date: day.date,
      temperatureMin: temp(Math.min(...day.temps)),
      temperatureMax: temp(Math.max(...day.temps)),
      condition: dominant,
      precipitation: day.precipitationHours ? rain(day.precipitation) : null,
      precipitationCoverageHours: day.precipitationHours,
      windSpeedMax: day.winds.length ? wind(Math.max(...day.winds)) : null,
    };
  });

  const advisories: string[] = [];
  if (minTemp <= 0) advisories.push("Freezing temperatures are forecast during the requested period.");
  if (maxTemp >= 32) advisories.push("High temperatures (32 °C or more) are forecast during the requested period.");
  if (maxWind >= 15) advisories.push("Strong winds (54 km/h or more) are forecast during the requested period.");
  const thunderstorm = [...daily.values()].some(day => day.symbols.some(s => s.includes("thunder")));
  if (thunderstorm) advisories.push("Thunderstorms are included in the forecast.");
  if (totalRainHours > 0 && totalRain >= 0.5) advisories.push("Precipitation is expected during the requested period.");

  return {
    location,
    updatedAt: typeof d.properties?.meta?.updated_at === "string" ? d.properties.meta.updated_at : null,
    timezone,
    units: imperial
      ? { system: "imperial", temperature: "°F", windSpeed: "mph", precipitation: "in" }
      : { system: "metric", temperature: "°C", windSpeed: "km/h", precipitation: "mm" },
    current: point(upcoming[0]!),
    hourly: upcoming.slice(0, hours).map(point),
    daily: forecast,
    advisories,
    source: { name: "MET Norway", url: "https://api.met.no/", license: "CC BY 4.0", licenseUrl: "https://creativecommons.org/licenses/by/4.0/" },
    note: "Current conditions are model estimates. Daily values cover only remaining forecast intervals; the first day is partial and later intervals may cross midnight. Advisories are informational, not official weather warnings. Data aggregated and converted from MET Norway." +
      (response.status === 203 ? " The upstream weather API reported that this endpoint is deprecated." : ""),
  };
}
