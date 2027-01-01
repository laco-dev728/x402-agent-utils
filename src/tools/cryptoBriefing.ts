import { fetchText, parseObject } from "./publicData";
import { searchPredictionMarkets } from "./predictionMarkets";

export class CryptoBriefingInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CryptoBriefingInputError";
  }
}
function fail(message: string): never {
  throw new CryptoBriefingInputError(message);
}
type Obj = Record<string, any>;

interface AssetDef {
  name: string;
  id: string;
  match: RegExp;
  kraken: string;
}
const ASSETS: Readonly<Record<string, AssetDef>> = {
  BTC: { name: "Bitcoin", id: "bitcoin", match: /\b(bitcoin|btc|xbt)\b/i, kraken: "XXBTZUSD" },
  ETH: { name: "Ethereum", id: "ethereum", match: /\b(ethereum|ether|eth)\b/i, kraken: "XETHZUSD" },
  SOL: { name: "Solana", id: "solana", match: /\b(solana|sol)\b/i, kraken: "SOLUSD" },
  XRP: { name: "XRP", id: "ripple", match: /\b(xrp|ripple)\b/i, kraken: "XXRPZUSD" },
  ADA: { name: "Cardano", id: "cardano", match: /\b(cardano|ada)\b/i, kraken: "ADAUSD" },
  DOGE: { name: "Dogecoin", id: "dogecoin", match: /\b(dogecoin|doge)\b/i, kraken: "XDGUSD" },
  AVAX: { name: "Avalanche", id: "avalanche-2", match: /\b(avalanche|avax)\b/i, kraken: "AVAXUSD" },
  DOT: { name: "Polkadot", id: "polkadot", match: /\b(polkadot|dot)\b/i, kraken: "DOTUSD" },
  LINK: { name: "Chainlink", id: "chainlink", match: /\b(chainlink|link)\b/i, kraken: "LINKUSD" },
  LTC: { name: "Litecoin", id: "litecoin", match: /\b(litecoin|ltc)\b/i, kraken: "XLTCZUSD" },
  BNB: { name: "BNB", id: "binancecoin", match: /\bbnb\b/i, kraken: "BNBUSD" },
  SUI: { name: "Sui", id: "sui", match: /\bsui\b/i, kraken: "SUIUSD" },
};

function has(o: object, k: string) { return Object.prototype.hasOwnProperty.call(o, k); }
function num(v: unknown): number | null {
  if (typeof v !== "number" && (typeof v !== "string" || !v.trim())) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function r2(n: number) { return Math.round(n * 100) / 100; }
function pct(a: number, b: number) { return r2(((a - b) / b) * 100); }
function isoMs(v: unknown): string | null {
  const n = num(v);
  return n !== null && n > 0 && n < 8.64e15 ? new Date(n).toISOString() : null;
}
function integer(v: unknown, name: string, def: number, min: number, max: number): number {
  const n = v === undefined ? def : typeof v === "number" ? v
    : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;
  if (!Number.isInteger(n) || n < min || n > max) return fail('"' + name + '" must be an integer between ' + min + " and " + max + ".");
  return n;
}
function parseSymbols(v: unknown): string[] {
  const raw = v === undefined ? ["BTC", "ETH", "SOL"]
    : typeof v === "string" ? v.split(",")
    : Array.isArray(v) ? v : null;
  if (!raw || !raw.length || raw.length > 5) return fail('"symbols" must contain 1 to 5 cryptocurrency tickers, as a comma-separated string or an array.');
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") return fail('"symbols" must contain cryptocurrency ticker strings.');
    const s = item.trim().toUpperCase().replace(/[-/](USD|USDT|USDC)$/, "");
    let symbol = s === "XBT" ? "BTC" : s;
    if (!has(ASSETS, symbol)) {
      const found = Object.keys(ASSETS).find(k => ASSETS[k]!.name.toUpperCase() === s);
      if (found) symbol = found;
    }
    if (!has(ASSETS, symbol)) return fail("Unsupported symbol. Supported assets: " + Object.keys(ASSETS).join(", ") + ".");
    if (!out.includes(symbol)) out.push(symbol);
  }
  return out;
}

interface Quote {
  price: number;
  changePercent: number | null;
  changePeriod: "24h" | "since UTC midnight";
  high: number | null;
  low: number | null;
  volume24hQuote: number | null;
  quoteCurrency: "USDT" | "USD";
  exchange: "Binance" | "Kraken";
  updatedAt: string | null;
}

async function json(url: string, ttl = 60_000, max = 600_000): Promise<any> {
  return JSON.parse((await fetchText(url, ttl, max)).text) as unknown;
}

async function marketData(symbols: string[]): Promise<{ quotes: Map<string, Quote>; fallback: boolean }> {
  const fetchSet = symbols.includes("BTC") ? symbols : ["BTC", ...symbols];
  try {
    const params = new URLSearchParams({
      symbols: JSON.stringify(fetchSet.map(s => s + "USDT")),
      type: "MINI",
    });
    const d = await json("https://data-api.binance.vision/api/v3/ticker/24hr?" + params);
    if (!Array.isArray(d)) throw new Error("Invalid ticker response");
    const quotes = new Map<string, Quote>();
    for (const row of d) {
      if (!row || typeof row.symbol !== "string") continue;
      const s = fetchSet.find(x => x + "USDT" === row.symbol);
      const price = num(row.lastPrice), open = num(row.openPrice);
      if (!s || price === null || price <= 0) continue;
      quotes.set(s, {
        price, changePercent: open && open > 0 ? pct(price, open) : null,
        changePeriod: "24h", high: num(row.highPrice), low: num(row.lowPrice),
        volume24hQuote: num(row.quoteVolume), quoteCurrency: "USDT", exchange: "Binance",
        updatedAt: isoMs(row.closeTime),
      });
    }
    if (!symbols.some(s => quotes.has(s))) throw new Error("Ticker data unavailable");
    if (symbols.every(s => quotes.has(s))) return { quotes, fallback: false };
    // Try the alternative exchange when some requested assets are missing.
    try {
      const alt = await krakenQuotes(symbols.filter(s => !quotes.has(s)));
      for (const [s, q] of alt) quotes.set(s, q);
    } catch { /* Keep available quotes */ }
    return { quotes, fallback: true };
  } catch {
    return { quotes: await krakenQuotes(fetchSet), fallback: true };
  }
}

async function krakenQuotes(symbols: string[]): Promise<Map<string, Quote>> {
  const pairs = symbols.map(s => (s === "BTC" ? "XBT" : s === "DOGE" ? "XDG" : s) + "USD");
  const d = parseObject((await fetchText("https://api.kraken.com/0/public/Ticker?pair=" + pairs.join(","), 60_000, 100_000)).text);
  if (!Array.isArray(d.error) || d.error.length || !d.result || typeof d.result !== "object") throw new Error("Cryptocurrency market data unavailable");
  const quotes = new Map<string, Quote>();
  for (const s of symbols) {
    const row = d.result[ASSETS[s]!.kraken] ?? d.result[s + "USD"];
    if (!row) continue;
    const price = num(row.c?.[0]), open = num(row.o);
    if (price === null || price <= 0) continue;
    const vwap = num(row.p?.[1]), volume = num(row.v?.[1]);
    quotes.set(s, {
      price, changePercent: open && open > 0 ? pct(price, open) : null,
      changePeriod: "since UTC midnight", high: num(row.h?.[1]), low: num(row.l?.[1]),
      volume24hQuote: vwap !== null && volume !== null ? r2(vwap * volume) : null,
      quoteCurrency: "USD", exchange: "Kraken", updatedAt: null,
    });
  }
  if (!quotes.size) throw new Error("Cryptocurrency market data unavailable");
  return quotes;
}

function decode(s: string): string {
  if (!s.includes("&")) return s;
  const named: Record<string, string> = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…",
    ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
  };
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : m;
    }
    return has(named, e.toLowerCase()) ? named[e.toLowerCase()]! : m;
  });
}
function tag(block: string, name: string): string {
  const start = block.indexOf("<" + name + ">");
  if (start < 0) return "";
  const from = start + name.length + 2;
  const end = block.indexOf("</" + name + ">", from);
  if (end < 0) return "";
  let t = block.slice(from, Math.min(end, from + 4000)).trim();
  if (t.startsWith("<![CDATA[")) {
    t = t.slice(9);
    if (t.endsWith("]]>")) t = t.slice(0, -3);
    return t.trim();
  }
  return decode(t);
}
function plain(s: string, max: number): string {
  let out = "";
  let pos = 0;
  while (pos < s.length) {
    const a = s.indexOf("<", pos);
    if (a < 0) { out += s.slice(pos); break; }
    const b = s.indexOf(">", a + 1);
    if (b < 0) { out += s.slice(pos); break; }
    out += s.slice(pos, a) + " ";
    pos = b + 1;
  }
  const t = decode(out).replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}
function safeUrl(s: string): string | null {
  try {
    let u = new URL(s.trim());
    if ((u.hostname === "www.bing.com" || u.hostname === "bing.com") && u.pathname.toLowerCase() === "/news/apiclick.aspx") {
      const target = u.searchParams.get("url");
      if (!target) return null;
      u = new URL(target);
    }
    if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password) return null;
    for (const k of [...u.searchParams.keys()]) if (k.startsWith("utm_")) u.searchParams.delete(k);
    return u.toString();
  } catch { return null; }
}

interface News {
  title: string;
  url: string;
  publisher: string;
  publishedAt: string;
  snippet: string;
}

function parseNews(xml: string, publisher: string | null, now: number, sinceHours: number): News[] {
  if (!/<rss[\s>]/i.test(xml.slice(0, 2000)) && !xml.includes("<channel>")) throw new Error("Invalid news feed");
  const out: News[] = [];
  let pos = 0;
  for (let count = 0; count < 50; count++) {
    const a = xml.indexOf("<item>", pos);
    if (a < 0) break;
    const b = xml.indexOf("</item>", a + 6);
    if (b < 0) break;
    pos = b + 7;
    const block = xml.slice(a + 6, b);
    const time = Date.parse(tag(block, "pubDate"));
    if (!Number.isFinite(time) || time < now - sinceHours * 3600_000 || time > now + 3600_000) continue;
    const title = plain(tag(block, "title"), 300);
    const url = safeUrl(tag(block, "link"));
    if (!title || !url) continue;
    const pub = publisher ?? (plain(tag(block, "News:Source"), 120) || new URL(url).hostname.replace(/^www\./, ""));
    out.push({
      title, url, publisher: pub, publishedAt: new Date(time).toISOString(),
      snippet: plain(tag(block, "description"), 320),
    });
  }
  return out;
}

const POSITIVE = new Set(["surge","surges","surged","rally","rallies","rallied","soar","soars","soared","gain","gains","gained","jump","jumps","jumped","rise","rises","rose","bullish","approval","approved","approves","adoption","inflow","inflows","record","growth","recovers","recovery","rebounds","rebound","wins","launches","upgrade","partnership","breaks"]);
const NEGATIVE = new Set(["fall","falls","fell","drop","drops","dropped","plunge","plunges","plunged","crash","crashes","crashed","slump","slumps","decline","declines","declined","loss","losses","bearish","hack","hacked","hacks","exploit","exploited","theft","stolen","outflow","outflows","lawsuit","ban","bans","banned","liquidation","liquidations","fraud","scam","fear","selloff","tumbles","slips","warning","attack","breach","sinks"]);
const NEGATIONS = new Set(["not","no","never","without","denies","failed","fails"]);

function sentimentOf(title: string): { label: "positive" | "negative" | "neutral"; score: number } {
  const words = title.toLowerCase().match(/[a-z]+/g) ?? [];
  let score = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    let v = POSITIVE.has(w) ? 1 : NEGATIVE.has(w) ? -1 : 0;
    if (w === "record") {
      if (words[i + 1] === "low" || words[i + 1] === "lows") v = -1;
      else if (words[i + 1] !== "high" && words[i + 1] !== "highs") v = 0;
    }
    if (w === "breaks") v = words[i + 1] === "record" || words[i + 1] === "out" ? 1 : 0;
    if (v && (NEGATIONS.has(words[i - 1] ?? "") || NEGATIONS.has(words[i - 2] ?? ""))) v = -v;
    score += v;
  }
  const normalized = score === 0 ? 0 : score > 0 ? 1 : -1;
  return { label: normalized > 0 ? "positive" : normalized < 0 ? "negative" : "neutral", score: normalized };
}

const STOP = new Set(["the","a","an","and","or","of","to","in","on","for","is","as","at","by","with","from","its","it","this","that","are"]);
function tokens(s: string): Set<string> {
  return new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(w => !STOP.has(w)));
}
function similar(a: Set<string>, b: Set<string>): boolean {
  if (a.size < 3 || b.size < 3) return false;
  let common = 0;
  for (const w of a) if (b.has(w)) common++;
  return common / (a.size + b.size - common) >= 0.7;
}

async function fearGreed() {
  const d = await json("https://api.alternative.me/fng/?limit=8", 3600_000, 50_000);
  const top = d?.data?.[0];
  const value = num(top?.value);
  if (value === null || value < 0 || value > 100) throw new Error("Fear and Greed unavailable");
  return {
    value,
    classification: typeof top.value_classification === "string" ? top.value_classification : "unknown",
    previousDay: num(d.data[1]?.value),
    sevenDaysAgo: num(d.data[7]?.value),
    updatedAt: isoMs(Number(top.timestamp) * 1000),
  };
}

async function funding(symbol: string) {
  try {
    const d = await json("https://api.bybit.com/v5/market/tickers?category=linear&symbol=" + symbol + "USDT", 60_000, 100_000);
    const row = d?.result?.list?.[0];
    const rate = num(row?.fundingRate);
    if (d?.retCode !== 0 || rate === null) throw new Error("Funding unavailable");
    return {
      symbol, exchange: "Bybit", fundingRatePercent: Number((rate * 100).toFixed(6)),
      openInterestUsd: num(row.openInterestValue),
    };
  } catch {
    const d = await json("https://www.okx.com/api/v5/public/funding-rate?instId=" + symbol + "-USDT-SWAP", 60_000, 100_000);
    const rate = num(d?.data?.[0]?.fundingRate);
    if (d?.code !== "0" || rate === null) throw new Error("Funding unavailable");
    return { symbol, exchange: "OKX", fundingRatePercent: Number((rate * 100).toFixed(6)), openInterestUsd: null };
  }
}

async function weekly(symbols: string[]): Promise<Map<string, number>> {
  const ids = symbols.map(s => "coingecko:" + ASSETS[s]!.id).join(",");
  const d = await json("https://coins.llama.fi/percentage/" + ids + "?period=7d", 300_000, 100_000);
  if (!d || !d.coins || typeof d.coins !== "object") throw new Error("Weekly data unavailable");
  const out = new Map<string, number>();
  for (const s of symbols) {
    const v = num(d.coins["coingecko:" + ASSETS[s]!.id]);
    if (v !== null) out.set(s, r2(v));
  }
  if (!out.size) throw new Error("Weekly data unavailable");
  return out;
}

export async function getCryptoBriefing(input: Record<string, unknown>) {
  const symbols = parseSymbols(input.symbols);
  const limit = integer(input.limit, "limit", 8, 1, 15);
  const sinceHours = integer(input.sinceHours, "sinceHours", 48, 1, 168);
  const now = Date.now();
  const primary = symbols[0]!;
  const isDefault = input.symbols === undefined;
  const bing = (s: string) => ({
    name: symbols.length > 1 && !isDefault ? "Bing News " + s : "Bing News",
    publisher: null,
    url: "https://www.bing.com/news/search?" + new URLSearchParams({
      q: isDefault ? "cryptocurrency" : ASSETS[s]!.name + " crypto",
      format: "rss", setlang: "en", cc: "US",
    }),
  });
  // Bing does not reliably support OR queries, so search requested assets individually.
  const feeds: { name: string; publisher: string | null; url: string }[] = isDefault
    ? [
        { name: "Decrypt", publisher: "Decrypt", url: "https://decrypt.co/feed" },
        { name: "Cointelegraph", publisher: "Cointelegraph", url: "https://cointelegraph.com/rss" },
        bing(primary),
      ]
    : [
        { name: "Decrypt", publisher: "Decrypt", url: "https://decrypt.co/feed" },
        { name: "Cointelegraph", publisher: "Cointelegraph", url: "https://cointelegraph.com/rss" },
        ...symbols.map(bing),
      ];

  const newsPromises = feeds.map(async f =>
    parseNews((await fetchText(f.url, 300_000, 600_000)).text, f.publisher, now, sinceHours));
  const newsAll = Promise.allSettled(newsPromises);
  const [marketR, weekR, fearR, fundingR, predictionsR] = await Promise.allSettled([
    marketData(symbols),
    weekly(symbols),
    fearGreed(),
    funding(primary),
    searchPredictionMarkets({ q: ASSETS[primary]!.name, source: "polymarket", limit: 4 }),
  ]);
  const newsResults = await newsAll;
  const sources: { name: string; ok: boolean }[] = feeds.map((f, i) => ({
    name: f.name, ok: newsResults[i]?.status === "fulfilled",
  }));

  // Use another publisher if the main feeds failed or returned no matching asset coverage.
  let articles = newsResults.flatMap(r => r.status === "fulfilled" ? r.value : []);
  const mentions = (a: News) => symbols.filter(s => ASSETS[s]!.match.test(a.title + " " + a.snippet));
  if (marketR.status === "fulfilled" && (!newsResults.some(r => r.status === "fulfilled") || !articles.some(a => mentions(a).length))) {
    try {
      const f = await fetchText("https://cryptoslate.com/feed/", 300_000, 600_000);
      const extra = parseNews(f.text, "CryptoSlate", now, sinceHours);
      articles = [...articles, ...extra];
      sources.push({ name: "CryptoSlate", ok: true });
    } catch {
      sources.push({ name: "CryptoSlate", ok: false });
    }
  }

  if (marketR.status !== "fulfilled") throw new Error("Cryptocurrency market data unavailable");
  if (!sources.some(s => s.ok)) throw new Error("Cryptocurrency news unavailable");

  const warnings: string[] = [];
  const quotes = marketR.value.quotes;
  if (marketR.value.fallback) warnings.push("Kraken supplied some or all market quotes. Kraken percentage changes are measured since UTC midnight; high and low values cover 24 hours.");
  for (const s of symbols) if (!quotes.has(s)) warnings.push("Market data unavailable for " + s + ".");
  if (weekR.status === "rejected") warnings.push("Seven-day price changes are temporarily unavailable.");
  if (fearR.status === "rejected") warnings.push("Fear and Greed index is temporarily unavailable.");
  if (fundingR.status === "rejected") warnings.push("Perpetual funding data is temporarily unavailable.");
  if (predictionsR.status === "rejected") warnings.push("Prediction market data is temporarily unavailable.");
  for (const s of sources) if (!s.ok) warnings.push(s.name + " news is temporarily unavailable.");

  interface Story extends News {
    assets: string[];
    sentiment: "positive" | "negative" | "neutral";
    related: { title: string; url: string; publisher: string }[];
  }
  articles.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const clusters: { story: Story; words: Set<string>; score: number }[] = [];
  const urls = new Map<string, Story>();
  for (const a of articles) {
    const assets = mentions(a);
    const words = tokens(a.title);
    const existing = urls.get(a.url) ?? clusters.find(c => similar(c.words, words))?.story;
    if (existing) {
      if (existing.related.length < 3 && !existing.related.some(r => r.url === a.url) && existing.url !== a.url) {
        existing.related.push({ title: a.title, url: a.url, publisher: a.publisher });
      }
      for (const s of assets) if (!existing.assets.includes(s)) existing.assets.push(s);
      continue;
    }
    const story: Story = { ...a, assets, sentiment: sentimentOf(a.title).label, related: [] };
    const age = Math.max(0, now - Date.parse(a.publishedAt)) / 3600_000;
    const titleMatch = symbols.some(s => ASSETS[s]!.match.test(a.title));
    const score = (titleMatch ? 3 : assets.length ? 2 : 0) + 1 / (1 + age / 24);
    clusters.push({ story, words, score });
    urls.set(a.url, story);
  }
  clusters.sort((a, b) => b.score - a.score);
  const news = clusters.slice(0, limit).map(c => c.story);
  if (!news.length) warnings.push("No news articles were found within the requested time window.");

  const btc = quotes.get("BTC");
  const markets = symbols.map(symbol => {
    const q = quotes.get(symbol) ?? null;
    const coverage = clusters.map(c => c.story).filter(a => a.assets.includes(symbol));
    const positive = coverage.filter(a => a.sentiment === "positive").length;
    const negative = coverage.filter(a => a.sentiment === "negative").length;
    return {
      symbol,
      name: ASSETS[symbol]!.name,
      market: q,
      change7dPercent: weekR.status === "fulfilled" ? weekR.value.get(symbol) ?? null : null,
      relativeToBtcPercentagePoints: symbol !== "BTC" && q && btc &&
        q.changePercent !== null && btc.changePercent !== null && q.changePeriod === btc.changePeriod
        ? r2(q.changePercent - btc.changePercent) : null,
      newsCoverage: {
        total: coverage.length, positive, negative,
        neutral: coverage.length - positive - negative,
      },
    };
  });
  const available = markets.filter(m => m.market?.changePercent !== null && m.market?.changePercent !== undefined);
  const rising = available.filter(m => m.market!.changePercent! > 0).length;
  const falling = available.filter(m => m.market!.changePercent! < 0).length;
  const targeted = !isDefault && clusters.some(c => c.story.assets.length > 0);
  const sentimentStories = targeted ? clusters.filter(c => c.story.assets.length > 0) : clusters;
  const positive = sentimentStories.filter(c => c.story.sentiment === "positive").length;
  const negative = sentimentStories.filter(c => c.story.sentiment === "negative").length;
  const newsSentiment = {
    total: sentimentStories.length,
    positive,
    negative,
    neutral: sentimentStories.length - positive - negative,
    score: sentimentStories.length ? r2((positive - negative) / sentimentStories.length) : null,
    scope: targeted ? "Stories mentioning the requested assets" : "All retrieved crypto stories",
    method: "Keyword-based classification of headlines; score ranges from -1 to 1.",
  };
  const fear = fearR.status === "fulfilled" ? fearR.value : null;
  const derivatives = fundingR.status === "fulfilled" ? fundingR.value : null;
  const predictions = predictionsR.status === "fulfilled" ? predictionsR.value.markets : [];

  const highlights: string[] = [];
  for (const m of markets) {
    if (!m.market) continue;
    const ch = m.market.changePercent;
    highlights.push(m.name + " is trading at " + m.market.price + " " + m.market.quoteCurrency +
      (ch !== null ? " (" + (ch > 0 ? "+" : "") + ch + "% " + (m.market.changePeriod === "24h" ? "over 24 hours" : "since UTC midnight") + ")" : "") + ".");
  }
  if (fear) highlights.push("Crypto Fear and Greed Index: " + fear.value + " (" + fear.classification + ").");
  if (sentimentStories.length) highlights.push("Headline tone across " + sentimentStories.length + " stories: " + positive + " positive, " + negative + " negative and " + (sentimentStories.length - positive - negative) + " neutral.");
  const direct = news.find(n => n.assets.length) ?? news[0];
  if (direct) highlights.push("Notable headline: " + direct.title + " (" + direct.publisher + ").");
  const pred = predictions[0];
  if (pred?.outcomes[0]) highlights.push("Polymarket: " + pred.question + " " + pred.outcomes[0].name + " " + r2(pred.outcomes[0].probability * 100) + "%.");

  return {
    symbols,
    sinceHours,
    generatedAt: new Date().toISOString(),
    highlights,
    breadth: {
      rising, falling, unchanged: available.length - rising - falling,
      direction: !available.length ? "unknown" : rising > falling ? "mostly rising" : falling > rising ? "mostly falling" : "mixed",
    },
    assets: markets,
    news,
    newsSentiment,
    fearGreed: fear,
    derivatives,
    predictionMarkets: predictions,
    sources: [
      { name: "Market data", ok: true },
      { name: "DefiLlama", ok: weekR.status === "fulfilled" },
      { name: "Alternative.me", ok: fearR.status === "fulfilled" },
      { name: derivatives ? derivatives.exchange + " perpetuals" : "Perpetual funding", ok: !!derivatives },
      { name: "Polymarket", ok: predictionsR.status === "fulfilled" },
      ...sources,
    ],
    partial: warnings.length > 0,
    warnings,
    note: "Generated deterministically from third-party market data and headlines. News sentiment is a simple lexical estimate. Informational only; not financial advice.",
  };
}
