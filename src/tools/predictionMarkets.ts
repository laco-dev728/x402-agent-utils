import { fetchText } from "./publicData";

export class PredictionMarketsInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PredictionMarketsInputError";
  }
}
function fail(message: string): never {
  throw new PredictionMarketsInputError(message);
}
type Obj = Record<string, any>;
type Provider = "polymarket" | "manifold";

export interface PredictionMarket {
  provider: Provider;
  id: string;
  question: string;
  event: string | null;
  url: string | null;
  outcomes: { name: string; probability: number }[];
  endDate: string | null;
  volume24h: number | null;
  volumeTotal: number | null;
  liquidity: number | null;
  currency: "USD" | "MANA";
  oneDayChange: number | null;
  oneWeekChange: number | null;
  bestBid: number | null;
  bestAsk: number | null;
  spread: number | null;
  closed: boolean;
}

function obj(v: unknown): v is Obj {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function num(v: unknown): number | null {
  if (typeof v !== "number" && (typeof v !== "string" || v.trim() === "")) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function round(n: number | null, digits = 4): number | null {
  if (n === null) return null;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
function prob(v: unknown): number | null {
  const n = num(v);
  return n !== null && n >= 0 && n <= 1 ? round(n)! : null;
}
function text(v: unknown, max = 300): string {
  return typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "";
}
function date(v: unknown): string | null {
  const t = typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) && Math.abs(t) < 8.64e15 ? new Date(t).toISOString() : null;
}
function arr(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") {
    try {
      const p = JSON.parse(v) as unknown;
      if (Array.isArray(p)) return p;
    } catch { /* Invalid upstream field */ }
  }
  return [];
}
function choice<T extends string>(v: unknown, name: string, options: readonly T[], def: T): T {
  if (v === undefined) return def;
  if (typeof v === "string" && options.includes(v as T)) return v as T;
  return fail('"' + name + '" must be one of ' + options.join(", ") + ".");
}
function integer(v: unknown, name: string, def: number, min: number, max: number): number {
  const n = v === undefined ? def : typeof v === "number" ? v
    : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;
  if (!Number.isInteger(n) || n < min || n > max) return fail('"' + name + '" must be an integer between ' + min + " and " + max + ".");
  return n;
}

async function getJson(url: string, maxBytes = 1_000_000): Promise<unknown> {
  return JSON.parse((await fetchText(url, 60_000, maxBytes)).text) as unknown;
}

function polymarket(m: unknown, parent?: Obj): PredictionMarket | null {
  if (!obj(m)) return null;
  const question = text(m.question);
  const id = text(m.id, 80);
  const names = arr(m.outcomes);
  const prices = arr(m.outcomePrices);
  if (!question || !id) return null;
  const outcomes: { name: string; probability: number }[] = [];
  for (let i = 0; i < Math.min(names.length, prices.length, 20); i++) {
    const p = prob(prices[i]);
    if (p !== null) outcomes.push({ name: text(names[i], 120), probability: p });
  }
  if (!outcomes.length) return null;
  const event = parent ?? (Array.isArray(m.events) && obj(m.events[0]) ? m.events[0] : undefined);
  const eventSlug = text(event?.slug, 250);
  const slug = text(m.slug, 250);
  let url: string | null = null;
  if (eventSlug) url = "https://polymarket.com/event/" + encodeURIComponent(eventSlug);
  else if (slug) url = "https://polymarket.com/market/" + encodeURIComponent(slug);
  return {
    provider: "polymarket", id, question,
    event: event ? text(event.title) || null : null,
    url, outcomes,
    endDate: date(m.endDate),
    volume24h: round(num(m.volume24hr), 2),
    volumeTotal: round(num(m.volumeNum ?? m.volume), 2),
    liquidity: round(num(m.liquidityNum ?? m.liquidity), 2),
    currency: "USD",
    oneDayChange: round(num(m.oneDayPriceChange)),
    oneWeekChange: round(num(m.oneWeekPriceChange)),
    bestBid: prob(m.bestBid),
    bestAsk: prob(m.bestAsk),
    spread: prob(m.spread),
    closed: m.closed === true || m.archived === true || m.active === false,
  };
}

function manifold(m: unknown, now: number): PredictionMarket | null {
  if (!obj(m) || m.isResolved === true) return null;
  const question = text(m.question);
  const id = text(m.id, 80);
  if (!question || !id) return null;
  const endDate = date(m.closeTime);
  if (endDate && Date.parse(endDate) <= now) return null;
  const outcomes: { name: string; probability: number }[] = [];
  if (m.outcomeType === "BINARY") {
    const p = prob(m.probability);
    if (p === null) return null;
    outcomes.push({ name: "Yes", probability: p }, { name: "No", probability: round(1 - p)! });
  } else if (m.outcomeType !== "MULTIPLE_CHOICE") {
    return null;
  }
  const user = text(m.creatorUsername, 150);
  const slug = text(m.slug, 250);
  return {
    provider: "manifold", id, question, event: null,
    url: user && slug ? "https://manifold.markets/" + encodeURIComponent(user) + "/" + encodeURIComponent(slug) : null,
    outcomes, endDate,
    volume24h: round(num(m.volume24Hours), 2),
    volumeTotal: round(num(m.volume), 2),
    liquidity: round(num(m.totalLiquidity), 2),
    currency: "MANA",
    oneDayChange: null, oneWeekChange: null,
    bestBid: null, bestAsk: null, spread: null,
    closed: false,
  };
}

type Sort = "volume24h" | "liquidity" | "ending" | "movers";
function sorter(sort: Sort) {
  return (a: PredictionMarket, b: PredictionMarket): number => {
    if (sort === "ending") {
      const x = a.endDate ? Date.parse(a.endDate) : Infinity;
      const y = b.endDate ? Date.parse(b.endDate) : Infinity;
      return x === y ? 0 : x < y ? -1 : 1;
    }
    if (sort === "liquidity") return (b.liquidity ?? -1) - (a.liquidity ?? -1);
    if (sort === "movers") return Math.abs(b.oneDayChange ?? 0) - Math.abs(a.oneDayChange ?? 0) || (b.volume24h ?? 0) - (a.volume24h ?? 0);
    return (b.volume24h ?? 0) - (a.volume24h ?? 0);
  };
}

function open(m: PredictionMarket | null, now: number): m is PredictionMarket {
  return !!m && !m.closed && (!m.endDate || Date.parse(m.endDate) > now);
}

async function fetchPolymarket(q: string, slug: string, limit: number, sort: Sort, now: number): Promise<PredictionMarket[]> {
  const params = new URLSearchParams();
  let url: string;
  if (slug) {
    params.set("slug", slug);
    let data = await getJson("https://gamma-api.polymarket.com/markets?" + params);
    if (!Array.isArray(data)) throw new Error("Invalid Polymarket response");
    // Gamma omits closed markets unless explicitly requested.
    if (!data.length) {
      params.set("closed", "true");
      data = await getJson("https://gamma-api.polymarket.com/markets?" + params);
      if (!Array.isArray(data)) throw new Error("Invalid Polymarket response");
    }
    return data.map(m => polymarket(m)).filter((m): m is PredictionMarket => m !== null);
  }
  if (q) {
    params.set("q", q);
    params.set("limit_per_type", String(limit <= 5 ? 2 : limit <= 10 ? 3 : 5));
    params.set("events_status", "active");
    params.set("search_profiles", "false");
    params.set("search_tags", "false");
    url = "https://gamma-api.polymarket.com/public-search?" + params;
    const data = await getJson(url, 1_500_000);
    if (!obj(data)) throw new Error("Invalid Polymarket response");
    if (data.events == null) return [];
    if (!Array.isArray(data.events)) throw new Error("Invalid Polymarket response");
    const out: PredictionMarket[] = [];
    for (const e of data.events) {
      if (!obj(e) || !Array.isArray(e.markets)) continue;
      for (const m of e.markets) {
        const p = polymarket(m, e);
        if (open(p, now)) out.push(p);
      }
    }
    return out;
  }
  // Round to the minute to improve cache reuse; exact expiry is checked below.
  const hour = new Date(Math.floor(now / 60_000) * 60_000).toISOString();
  params.set("limit", String(Math.min(20, limit + (sort === "ending" ? 3 : 1))));
  params.set("active", "true");
  params.set("closed", "false");
  params.set("end_date_min", hour);
  params.set("order", sort === "liquidity" ? "liquidityNum" : sort === "ending" ? "endDate" : "volume24hr");
  params.set("ascending", sort === "ending" ? "true" : "false");
  if (sort === "movers") params.set("limit", "20");
  const data = await getJson("https://gamma-api.polymarket.com/markets?" + params, 1_500_000);
  if (!Array.isArray(data)) throw new Error("Invalid Polymarket response");
  return data.map(m => polymarket(m)).filter((m): m is PredictionMarket => open(m, now));
}

async function fetchManifold(q: string, limit: number, sort: Sort, now: number, multi: boolean): Promise<PredictionMarket[]> {
  const load = async (contractType: string): Promise<PredictionMarket[]> => {
    const params = new URLSearchParams({
      term: q,
      limit: String(Math.min(20, limit + 2)),
      filter: "open",
      contractType,
      sort: sort === "liquidity" ? "liquidity" : sort === "ending" ? "close-date" : q ? "score" : "24-hour-vol",
    });
    if (!q) params.delete("term");
    const data = await getJson("https://api.manifold.markets/v0/search-markets?" + params);
    if (!Array.isArray(data)) throw new Error("Invalid Manifold response");
    return data.map(m => manifold(m, now)).filter((m): m is PredictionMarket => open(m, now));
  };
  if (!multi) return load("BINARY");
  const [binary, multiple] = await Promise.allSettled([
    load("BINARY"),
    load("MULTIPLE_CHOICE").then(async ms => {
      const top = ms.sort(sorter(sort === "movers" ? "volume24h" : sort)).slice(0, Math.min(limit, 4));
      const details = await Promise.allSettled(top.map(async m => {
        const answers = await getJson("https://api.manifold.markets/v0/market/" + encodeURIComponent(m.id) + "/answers", 300_000);
        if (!Array.isArray(answers)) throw new Error("Invalid Manifold answers");
        m.outcomes = answers.filter(obj).flatMap(a => {
          const p = prob(a.prob ?? a.probability);
          return p === null ? [] : [{ name: text(a.text, 120), probability: p }];
        }).sort((a, b) => b.probability - a.probability).slice(0, 10);
        return m;
      }));
      const ok = details.flatMap(d => d.status === "fulfilled" && d.value.outcomes.length ? [d.value] : []);
      if (top.length && !ok.length) throw new Error("Manifold multiple-choice answers unavailable");
      return ok;
    }),
  ]);
  if (binary.status === "rejected" && multiple.status === "rejected") throw binary.reason;
  if (binary.status === "rejected") throw binary.reason;
  if (multiple.status === "rejected") throw multiple.reason;
  return [...binary.value, ...multiple.value];
}

function dedupe(ms: PredictionMarket[]): PredictionMarket[] {
  const seen = new Set<string>();
  return ms.filter(m => {
    const k = m.provider + ":" + m.id;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export async function searchPredictionMarkets(input: Record<string, unknown>) {
  if (input.q !== undefined && typeof input.q !== "string") return fail('"q" must be a search string.');
  const q = typeof input.q === "string" ? input.q.trim().replace(/\s+/g, " ") : "";
  if (input.q !== undefined && (q.length < 2 || q.length > 120 || /[\u0000-\u001f\u007f]/.test(q))) {
    return fail('"q" must contain between 2 and 120 characters.');
  }
  const source = choice(input.source, "source", ["all", "polymarket", "manifold"] as const, "all");
  const sort = choice<Sort>(input.sort, "sort", ["volume24h", "liquidity", "ending", "movers"], "volume24h");
  const limit = integer(input.limit, "limit", 6, 1, 20);
  let multi = false;
  if (input.includeMultipleChoice !== undefined) {
    const v = input.includeMultipleChoice;
    if (v === true || v === "true") multi = true;
    else if (v !== false && v !== "false") return fail('"includeMultipleChoice" must be a boolean.');
  }
  let slug = "";
  if (input.slug !== undefined) {
    if (typeof input.slug !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/.test(input.slug)) {
      return fail('"slug" must be a Polymarket market slug.');
    }
    slug = input.slug;
    if (q) return fail('Use either "q" or "slug", not both.');
    if (source === "manifold") return fail('"slug" can only be used with Polymarket.');
  }

  let minLiquidity: number | null = null;
  if (input.minLiquidity !== undefined) {
    const n = typeof input.minLiquidity === "string" && /^\d+(\.\d+)?$/.test(input.minLiquidity.trim())
      ? Number(input.minLiquidity) : typeof input.minLiquidity === "number" ? input.minLiquidity : NaN;
    if (!Number.isFinite(n) || n < 0 || n > 1_000_000_000) {
      return fail('"minLiquidity" must be a number between 0 and 1000000000.');
    }
    minLiquidity = n;
  }

  const now = Date.now();
  const providers: Provider[] = slug || source === "polymarket" ? ["polymarket"]
    : source === "manifold" ? ["manifold"] : ["polymarket", "manifold"];
  const results = await Promise.allSettled(providers.map(async p => {
    const ms = dedupe(p === "polymarket"
      ? await fetchPolymarket(q, slug, limit, sort, now)
      : await fetchManifold(q, limit, sort, now, multi));
    const filtered = minLiquidity === null ? ms : ms.filter(m => (m.liquidity ?? 0) >= minLiquidity);
    return filtered.sort((a, b) => {
      if (p === "manifold" && q && sort === "volume24h") return 0;
      return sorter(sort)(a, b);
    });
  }));

  const warnings: string[] = [];
  const sources: { name: Provider; ok: boolean; count: number }[] = [];
  const lists: PredictionMarket[][] = [];
  results.forEach((r, i) => {
    const name = providers[i]!;
    if (r.status === "fulfilled") {
      sources.push({ name, ok: true, count: r.value.length });
      lists.push(r.value);
    } else {
      sources.push({ name, ok: false, count: 0 });
      lists.push([]);
      warnings.push((name === "polymarket" ? "Polymarket" : "Manifold") + " data is temporarily unavailable.");
    }
  });
  if (!sources.some(s => s.ok)) throw new Error("Prediction market data unavailable");

  let markets: PredictionMarket[] = [];
  if (lists.length === 2 && sort !== "ending") {
    // Volumes are in different currencies (USD and Manifold play money), so alternate providers.
    const max = Math.max(...lists.map(l => l.length));
    for (let i = 0; i < max && markets.length < limit; i++) {
      for (const l of lists) {
        if (l[i] && markets.length < limit) markets.push(l[i]!);
      }
    }
  } else {
    markets = lists.flat().sort(sorter(sort)).slice(0, limit);
  }
  if (sort === "movers" && providers.includes("manifold")) {
    warnings.push("Manifold search results do not include 24-hour probability changes; movers are ordered using available Polymarket changes.");
  }

  // Link only markets whose question wording is identical; do not treat different questions as equivalent.
  const matchedMarkets: { polymarketId: string; manifoldId: string; question: string; difference: number }[] = [];
  if (lists.length === 2) {
    const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const poly = new Map<string, PredictionMarket>();
    for (const m of lists[0]!) poly.set(normalize(m.question), m);
    for (const m of lists[1]!) {
      const p = poly.get(normalize(m.question));
      if (!p) continue;
      const a = p.outcomes.find(o => o.name.toLowerCase() === "yes");
      const b = m.outcomes.find(o => o.name.toLowerCase() === "yes");
      if (a && b) matchedMarkets.push({
        polymarketId: p.id, manifoldId: m.id, question: p.question,
        difference: round(a.probability - b.probability)!,
      });
    }
  }

  return {
    query: q || null,
    slug: slug || null,
    source: slug ? "polymarket" : source,
    sort,
    generatedAt: new Date().toISOString(),
    totalMatches: lists.reduce((n, l) => n + l.length, 0),
    markets,
    matchedMarkets: matchedMarkets.slice(0, 10),
    sources,
    partial: warnings.some(w => w.includes("temporarily unavailable")),
    warnings,
    note: "Outcome probabilities range from 0 to 1 and reflect market prices, not guaranteed outcomes. Price changes refer to the first outcome. Polymarket volumes and liquidity are in USD; Manifold uses MANA play money. Results are a selection of upstream search results. Read-only data, not financial advice.",
  };
}
