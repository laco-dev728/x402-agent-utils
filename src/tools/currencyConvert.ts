import { fetchText, parseObject } from "./publicData";

export class CurrencyConvertInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CurrencyConvertInputError";
  }
}
function fail(message: string): never {
  throw new CurrencyConvertInputError(message);
}

const FIAT = new Set([
  "EUR","USD","JPY","CZK","DKK","GBP","HUF","PLN","RON","SEK","CHF","ISK","NOK","TRY",
  "AUD","BRL","CAD","CNY","HKD","IDR","ILS","INR","KRW","MXN","MYR","NZD","PHP","SGD",
  "THB","ZAR","BGN","HRK","RUB","CYP","MTL","SKK","EEK","LVL","LTL","SIT",
]);
const CRYPTO: Readonly<Record<string, string>> = {
  BTC: "bitcoin", ETH: "ethereum", SOL: "solana", USDC: "usd-coin", USDT: "tether",
  DAI: "dai", BNB: "binancecoin", XRP: "ripple", ADA: "cardano", DOGE: "dogecoin",
  AVAX: "avalanche-2", DOT: "polkadot", LINK: "chainlink", LTC: "litecoin",
  BCH: "bitcoin-cash", TRX: "tron", XLM: "stellar", ATOM: "cosmos", UNI: "uniswap",
  ARB: "arbitrum", OP: "optimism", SUI: "sui", SHIB: "shiba-inu", PEPE: "pepe",
};
type Obj = Record<string, any>;
interface Fiat {
  date: string;
  rates: Record<string, number>;
  source: string;
}
interface CryptoPrice {
  usd: number;
  timestamp: string;
  confidence: number | null;
}

function positive(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v > 0;
}
function code(v: unknown, name: string): string {
  if (typeof v !== "string") return fail('"' + name + '" must contain currency codes such as EUR, USD, BTC or USDC.');
  const c = v.trim().toUpperCase();
  if (!FIAT.has(c) && !Object.prototype.hasOwnProperty.call(CRYPTO, c)) {
    return fail("Unsupported currency " + JSON.stringify(c.slice(0, 20)) + " in \"" + name + "\". Use ECB fiat currencies or supported crypto tickers: " + Object.keys(CRYPTO).join(", ") + ".");
  }
  return c;
}
function cryptoId(c: string): string | null {
  return Object.prototype.hasOwnProperty.call(CRYPTO, c) ? CRYPTO[c]! : null;
}
function sig(n: number): number {
  return Number(n.toPrecision(10));
}

async function ecbDaily(): Promise<Fiat> {
  const { text } = await fetchText("https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml", 60 * 60_000, 100_000);
  const date = /<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(text)?.[1];
  const rates: Record<string, number> = { EUR: 1 };
  for (const m of text.matchAll(/<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]\s*\/?>/g)) {
    const n = Number(m[2]);
    if (positive(n)) rates[m[1]!] = n;
  }
  if (!date || Object.keys(rates).length < 2) throw new Error("Invalid ECB exchange rate response");
  return { date, rates, source: "European Central Bank" };
}

async function frankfurter(date: string | null): Promise<Fiat> {
  const url = "https://api.frankfurter.dev/v1/" + (date ?? "latest") + "?base=EUR";
  const today = new Date().toISOString().slice(0, 10);
  const ttl = date && Date.parse(today) - Date.parse(date) > 3 * 86400_000 ? 7 * 86400_000 : 60 * 60_000;
  const d = parseObject((await fetchText(url, ttl, 100_000)).text);
  if (typeof d.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d.date) || d.base !== "EUR" ||
      !d.rates || typeof d.rates !== "object" || Array.isArray(d.rates)) {
    throw new Error("Invalid historical exchange rate response");
  }
  if (date && (d.date > date || Date.parse(date) - Date.parse(d.date) > 10 * 86400_000)) {
    throw new Error("Unexpected date in exchange rate response");
  }
  const rates: Record<string, number> = { EUR: 1 };
  for (const [k, v] of Object.entries(d.rates as Obj)) {
    if (/^[A-Z]{3}$/.test(k) && positive(v)) rates[k] = v;
  }
  if (Object.keys(rates).length < 2) throw new Error("Invalid exchange rate response");
  return { date: d.date, rates, source: "European Central Bank via Frankfurter" };
}

async function fiatRates(date: string | null): Promise<Fiat> {
  if (date) return frankfurter(date);
  try {
    return await ecbDaily();
  } catch {
    return await frankfurter(null);
  }
}

async function cryptoPrices(codes: string[], date: string | null): Promise<Record<string, CryptoPrice>> {
  if (!codes.length) return {};
  const ids = codes.map(c => "coingecko:" + cryptoId(c)!).join(",");
  const url = date
    ? "https://coins.llama.fi/prices/historical/" + Math.floor(Date.parse(date + "T00:00:00Z") / 1000) + "/" + ids
    : "https://coins.llama.fi/prices/current/" + ids;
  const ttl = date && Date.now() - Date.parse(date + "T00:00:00Z") > 3 * 86400_000 ? 7 * 86400_000 : 60_000;
  const d = parseObject((await fetchText(url, ttl, 200_000)).text);
  if (!d.coins || typeof d.coins !== "object" || Array.isArray(d.coins)) throw new Error("Invalid cryptocurrency price response");
  const out: Record<string, CryptoPrice> = {};
  for (const c of codes) {
    const p = d.coins["coingecko:" + cryptoId(c)!];
    if (!p || !positive(p.price)) throw new Error("Price unavailable for " + c + (date ? " on " + date : "") + ".");
    if (!positive(p.timestamp)) throw new Error("Invalid cryptocurrency price timestamp for " + c);
    const expected = date ? Date.parse(date + "T00:00:00Z") : Date.now();
    const delta = Math.abs(p.timestamp * 1000 - expected);
    if (delta > (date ? 2 * 86400_000 : 6 * 3600_000)) throw new Error("Cryptocurrency price for " + c + " is out of date");
    out[c] = {
      usd: p.price,
      timestamp: new Date(p.timestamp * 1000).toISOString(),
      confidence: typeof p.confidence === "number" ? p.confidence : null,
    };
  }
  return out;
}

export async function convertCurrency(input: Record<string, unknown>) {
  const amount = input.amount === undefined ? 1
    : typeof input.amount === "number" ? input.amount
    : typeof input.amount === "string" && /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(input.amount.trim()) ? Number(input.amount.trim()) : NaN;
  if (!Number.isFinite(amount) || amount < 0 || amount > 1e12) {
    fail('"amount" must be a number between 0 and 1000000000000.');
  }
  const from = code(input.from === undefined ? "EUR" : input.from, "from");
  let rawTo: unknown[] = input.to === undefined ? ["USD"] : [];
  if (typeof input.to === "string") rawTo = input.to.split(",");
  else if (Array.isArray(input.to)) rawTo = input.to;
  else if (input.to !== undefined) fail('"to" must be a currency code or a list of up to 10 currency codes.');
  if (rawTo.length < 1 || rawTo.length > 10) fail('"to" must contain between 1 and 10 currency codes.');
  const to = [...new Set(rawTo.map(c => code(c, "to")))];

  let date: string | null = null;
  const today = new Date().toISOString().slice(0, 10);
  if (input.date !== undefined) {
    if (typeof input.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
      return fail('"date" must be a valid YYYY-MM-DD date.');
    }
    const parsed = new Date(input.date + "T00:00:00Z");
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== input.date) {
      return fail('"date" must be a valid YYYY-MM-DD date.');
    }
    if (input.date < "1999-01-04" || input.date > today) {
      return fail('"date" must be between 1999-01-04 and today (UTC).');
    }
    if (input.date !== today) date = input.date;
  }

  const all = [...new Set([from, ...to])];
  const cryptos = all.filter(c => cryptoId(c) !== null);
  const hasFiat = all.some(c => cryptoId(c) === null);
  const onlyUsd = all.every(c => cryptoId(c) !== null || c === "USD");
  const needFiat = all.length > 1 && hasFiat && !onlyUsd;
  const [fiat, prices] = await Promise.all([
    needFiat ? fiatRates(date) : Promise.resolve(null),
    cryptoPrices(all.length > 1 ? cryptos : [], date),
  ]);

  // Express every currency in EUR when fiat data is needed, otherwise in USD.
  function value(c: string): number {
    const cp = prices[c];
    if (fiat) {
      if (cp) {
        const usd = fiat.rates.USD;
        if (!positive(usd)) throw new Error("USD exchange rate unavailable");
        return cp.usd / usd;
      }
      const rate = fiat.rates[c];
      if (!positive(rate)) return fail("No ECB exchange rate is available for " + c + " on " + fiat.date + ".");
      return 1 / rate;
    }
    if (cp) return cp.usd;
    if (c === "USD" || all.length === 1) return 1;
    throw new Error("Exchange rate unavailable for " + c);
  }

  const sourceValue = value(from);
  const conversions = to.map(c => {
    const rate = c === from ? 1 : sourceValue / value(c);
    return { currency: c, rate: sig(rate), amount: sig(amount * rate) };
  });
  const sources: Obj[] = [];
  if (fiat) sources.push({ name: fiat.source, url: "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html", date: fiat.date });
  if (Object.keys(prices).length) sources.push({ name: "DefiLlama", url: "https://defillama.com/", prices });

  return {
    from,
    amount,
    requestedDate: date,
    conversions,
    sources,
    note: "Indicative reference rates, not a trading quote; fees and spreads are excluded. ECB publishes on working days; weekends and holidays use the previous published rate. " +
      (date && cryptos.length ? "Historical cryptocurrency prices are from 00:00 UTC on the requested date. " : "") +
      "Stablecoins use market prices rather than an assumed 1:1 peg.",
  };
}
