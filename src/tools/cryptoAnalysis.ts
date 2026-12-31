import { fetchText, parseObject } from "./publicData";

export class CryptoAnalysisInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CryptoAnalysisInputError";
  }
}
function fail(message: string): never {
  throw new CryptoAnalysisInputError(message);
}

type Obj = Record<string, any>;
interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const ASSETS = [
  "BTC","ETH","SOL","XRP","ADA","DOGE","AVAX","DOT","LINK","LTC","BCH",
  "XLM","ATOM","UNI","ARB","OP","SUI","SHIB","PEPE","BNB","TRX",
];
const ALIASES: Readonly<Record<string, string>> = {
  BITCOIN: "BTC", XBT: "BTC", ETHEREUM: "ETH", SOLANA: "SOL", RIPPLE: "XRP",
  CARDANO: "ADA", DOGECOIN: "DOGE", AVALANCHE: "AVAX", POLKADOT: "DOT",
  CHAINLINK: "LINK", LITECOIN: "LTC", BNB: "BNB",
};
const INTERVALS = {
  "1h": { minutes: 60, okx: "1H" },
  "4h": { minutes: 240, okx: "4H" },
  "1d": { minutes: 1440, okx: "1Dutc" },
} as const;
type Interval = keyof typeof INTERVALS;

function num(v: unknown): number | null {
  if (typeof v !== "number" && (typeof v !== "string" || v.trim() === "")) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function sig(n: number): number {
  return Number(n.toPrecision(10));
}
function r2(n: number): number {
  return Math.round(n * 100) / 100;
}
function iso(ms: unknown): string | null {
  const n = num(ms);
  if (n === null || n <= 0) return null;
  const d = new Date(n);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}
function pct(a: number, b: number): number {
  return r2(((a - b) / b) * 100);
}
function mean(xs: number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}
function last<T>(xs: T[], offset = 0): T {
  return xs[xs.length - 1 - offset]!;
}

function emaSeries(xs: number[], period: number): number[] {
  const out: number[] = [];
  if (xs.length < period) return out;
  let e = mean(xs.slice(0, period));
  out.push(e);
  const k = 2 / (period + 1);
  for (let i = period; i < xs.length; i++) {
    e = xs[i]! * k + e * (1 - k);
    out.push(e);
  }
  return out;
}

function rsi(closes: number[], period = 14): number {
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i]! - closes[i - 1]!;
    if (d > 0) gain += d;
    else loss -= d;
  }
  gain /= period;
  loss /= period;
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i]! - closes[i - 1]!;
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (gain === 0 && loss === 0) return 50;
  if (loss === 0) return 100;
  return 100 - 100 / (1 + gain / loss);
}

function atr(cs: Candle[], period = 14): number {
  let value = 0;
  for (let i = 1; i < cs.length; i++) {
    const c = cs[i]!;
    const prev = cs[i - 1]!.close;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - prev), Math.abs(c.low - prev));
    if (i <= period) {
      value += tr / period;
    } else {
      value = (value * (period - 1) + tr) / period;
    }
  }
  return value;
}

function normalizeCandles(rows: unknown, intervalSec: number): Candle[] {
  if (!Array.isArray(rows)) throw new Error("Invalid candle response");
  const map = new Map<number, Candle>();
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const vals = [row[0], row[1], row[2], row[3], row[4], row[5]].map(num);
    if (vals.some(v => v === null)) continue;
    const [time, open, high, low, close, volume] = vals as [number, number, number, number, number, number];
    if (open <= 0 || high <= 0 || low <= 0 || close <= 0 || volume < 0 || high < low) continue;
    if (time * 1000 > Date.now() + intervalSec * 1000) continue;
    map.set(time, { time, open, high, low, close, volume });
  }
  const cs = [...map.values()].sort((a, b) => a.time - b.time).slice(-120);
  if (cs.length < 50) throw new Error("Not enough historical candles");
  if (Date.now() - last(cs).time * 1000 > Math.max(3 * intervalSec * 1000, 2 * 3600_000)) {
    throw new Error("Market candle data is out of date");
  }
  return cs;
}

async function kraken(symbol: string, interval: Interval): Promise<Candle[]> {
  const seconds = INTERVALS[interval].minutes * 60;
  const current = Math.floor(Date.now() / 1000 / seconds) * seconds;
  const since = current - 100 * seconds;
  const pair = (symbol === "BTC" ? "XBT" : symbol === "DOGE" ? "XDG" : symbol) + "USD";
  const url = "https://api.kraken.com/0/public/OHLC?pair=" + pair + "&interval=" + INTERVALS[interval].minutes + "&since=" + since;
  const d = parseObject((await fetchText(url, 60_000, 200_000)).text);
  if (!Array.isArray(d.error) || d.error.length || !d.result || typeof d.result !== "object") {
    throw new Error("Kraken candle data unavailable");
  }
  const entry = Object.entries(d.result as Obj).find(([k]) => k !== "last");
  if (!entry || !Array.isArray(entry[1])) throw new Error("Invalid Kraken candle response");
  return normalizeCandles(entry[1].map((c: any) => Array.isArray(c) ? [c[0], c[1], c[2], c[3], c[4], c[6]] : null), seconds);
}

async function okx(symbol: string, interval: Interval): Promise<Candle[]> {
  const url = "https://www.okx.com/api/v5/market/candles?instId=" + symbol + "-USDT&bar=" + INTERVALS[interval].okx + "&limit=100";
  const d = parseObject((await fetchText(url, 60_000, 200_000)).text);
  if (d.code !== "0" || !Array.isArray(d.data)) throw new Error("OKX candle data unavailable");
  return normalizeCandles(
    d.data.map((c: any) => Array.isArray(c) ? [Number(c[0]) / 1000, c[1], c[2], c[3], c[4], c[5]] : null),
    INTERVALS[interval].minutes * 60,
  );
}

interface Derivatives {
  exchange: string;
  instrument: string;
  markPrice: number | null;
  fundingRatePercent: number;
  fundingIntervalHours: number | null;
  annualizedFundingPercent: number | null;
  nextFundingTime: string | null;
  openInterestUsd: number | null;
}

async function bybit(symbol: string): Promise<Derivatives> {
  const instrument = symbol + "USDT";
  const url = "https://api.bybit.com/v5/market/tickers?category=linear&symbol=" + instrument;
  const d = parseObject((await fetchText(url, 60_000, 100_000)).text);
  const x = d.result?.list?.[0];
  const funding = num(x?.fundingRate);
  if (d.retCode !== 0 || !x || x.symbol !== instrument || funding === null) throw new Error("Bybit derivatives unavailable");
  const hours = num(x.fundingIntervalHour);
  const validHours = hours !== null && hours > 0 ? hours : null;
  return {
    exchange: "Bybit",
    instrument,
    markPrice: num(x.markPrice),
    fundingRatePercent: Number((funding * 100).toFixed(6)),
    fundingIntervalHours: validHours,
    annualizedFundingPercent: validHours ? r2(funding * 100 * 24 / validHours * 365) : null,
    nextFundingTime: iso(x.nextFundingTime),
    openInterestUsd: num(x.openInterestValue),
  };
}

async function okxDerivatives(symbol: string): Promise<Derivatives> {
  const instrument = symbol + "-USDT-SWAP";
  const [fr, oi] = await Promise.allSettled([
    fetchText("https://www.okx.com/api/v5/public/funding-rate?instId=" + instrument, 60_000, 100_000),
    fetchText("https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=" + instrument, 60_000, 100_000),
  ]);
  if (fr.status !== "fulfilled") throw fr.reason;
  const d = parseObject(fr.value.text);
  const x = d.data?.[0];
  const funding = num(x?.fundingRate);
  if (d.code !== "0" || funding === null) throw new Error("OKX derivatives unavailable");
  const t1 = num(x.fundingTime);
  const t2 = num(x.nextFundingTime);
  const hours = t1 !== null && t2 !== null && t2 > t1 ? r2((t2 - t1) / 3600_000) : null;
  let openInterestUsd: number | null = null;
  if (oi.status === "fulfilled") {
    try {
      const o = parseObject(oi.value.text);
      if (o.code === "0") openInterestUsd = num(o.data?.[0]?.openInterestUsd);
    } catch {
      // Funding data alone is still useful.
    }
  }
  return {
    exchange: "OKX",
    instrument,
    markPrice: null,
    fundingRatePercent: Number((funding * 100).toFixed(6)),
    fundingIntervalHours: hours,
    annualizedFundingPercent: hours ? r2(funding * 100 * 24 / hours * 365) : null,
    nextFundingTime: iso(x.fundingTime),
    openInterestUsd,
  };
}

async function sentiment() {
  const d = parseObject((await fetchText("https://api.alternative.me/fng/?limit=8", 60 * 60_000, 50_000)).text);
  if (!Array.isArray(d.data) || !d.data.length) throw new Error("Fear and Greed data unavailable");
  const top = d.data[0];
  const value = num(top?.value);
  if (value === null || value < 0 || value > 100) throw new Error("Invalid Fear and Greed data");
  const previous = num(d.data[1]?.value);
  const week = num(d.data[7]?.value);
  return {
    value,
    classification: typeof top.value_classification === "string" ? top.value_classification : "unknown",
    updatedAt: iso(Number(top.timestamp) * 1000),
    previousDay: previous,
    sevenDaysAgo: week,
    scope: "Overall cryptocurrency market",
  };
}

function range(cs: Candle[]) {
  let high = cs[0]!.high;
  let low = cs[0]!.low;
  for (const c of cs) {
    if (c.high > high) high = c.high;
    if (c.low < low) low = c.low;
  }
  return { high: sig(high), low: sig(low) };
}

export async function analyzeCrypto(input: Record<string, unknown>) {
  const raw = input.symbol === undefined ? "BTC" : input.symbol;
  if (typeof raw !== "string") return fail('"symbol" must be a cryptocurrency ticker such as BTC, ETH or SOL.');
  let s = raw.trim().toUpperCase();
  s = s.replace(/[-/](USD|USDT|USDC)$/, "");
  const symbol = Object.prototype.hasOwnProperty.call(ALIASES, s) ? ALIASES[s]! : s;
  if (!ASSETS.includes(symbol)) {
    return fail("Unsupported symbol. Supported assets: " + ASSETS.join(", ") + ".");
  }
  const intervalRaw = input.interval === undefined ? "1d" : input.interval;
  if (typeof intervalRaw !== "string" || !Object.prototype.hasOwnProperty.call(INTERVALS, intervalRaw)) {
    return fail('"interval" must be one of 1h, 4h or 1d.');
  }
  const interval = intervalRaw as Interval;
  const candleRaw = input.candles === undefined ? 0
    : typeof input.candles === "number" ? input.candles
    : typeof input.candles === "string" && /^\d+$/.test(input.candles.trim()) ? Number(input.candles.trim()) : NaN;
  if (!Number.isInteger(candleRaw) || candleRaw < 0 || candleRaw > 30) {
    return fail('"candles" must be an integer between 0 and 30.');
  }

  const warnings: string[] = [];
  const candlePromise = (async () => {
    try {
      return { candles: await kraken(symbol, interval), exchange: "Kraken", quote: "USD" };
    } catch {
      const candles = await okx(symbol, interval);
      warnings.push("Kraken was unavailable; candles are from OKX and quoted in USDT.");
      return { candles, exchange: "OKX", quote: "USDT" };
    }
  })();
  const derivativesPromise = (async () => {
    try {
      return await bybit(symbol);
    } catch {
      return await okxDerivatives(symbol);
    }
  })();

  const [marketResult, derivResult, sentimentResult] = await Promise.allSettled([
    candlePromise, derivativesPromise, sentiment(),
  ]);
  if (marketResult.status !== "fulfilled") throw new Error("Cryptocurrency market data unavailable for " + symbol);
  const { candles: cs, exchange, quote } = marketResult.value;
  let derivatives: Derivatives | null = null;
  if (derivResult.status === "fulfilled") derivatives = derivResult.value;
  else warnings.push("Derivatives data is temporarily unavailable.");
  let fearGreed: Awaited<ReturnType<typeof sentiment>> | null = null;
  if (sentimentResult.status === "fulfilled") fearGreed = sentimentResult.value;
  else warnings.push("Fear and Greed index is temporarily unavailable.");

  const seconds = INTERVALS[interval].minutes * 60;
  const closes = cs.map(c => c.close);
  const current = last(cs);
  const price = current.close;
  const sma20 = mean(closes.slice(-20));
  const sma50 = mean(closes.slice(-50));
  const ema12 = emaSeries(closes, 12);
  const ema26 = emaSeries(closes, 26);
  const e20 = last(emaSeries(closes, 20));
  const e50 = last(emaSeries(closes, 50));
  const offset = ema12.length - ema26.length;
  const macdSeries = ema26.map((v, i) => ema12[i + offset]! - v);
  const signalSeries = emaSeries(macdSeries, 9);
  const macd = last(macdSeries);
  const macdSignal = last(signalSeries);
  const rawHistogram = macd - macdSignal;
  const histogram = Math.abs(rawHistogram) <= price * 1e-10 ? 0 : rawHistogram;
  const prevHistogram = macdSeries.length > 1 && signalSeries.length > 1
    ? last(macdSeries, 1) - last(signalSeries, 1) : histogram;
  const rsi14 = rsi(closes);
  const atr14 = atr(cs);
  let variance = 0;
  for (const c of closes.slice(-20)) variance += (c - sma20) ** 2;
  const sd = Math.sqrt(variance / 20);
  const upper = sma20 + 2 * sd;
  const lower = sma20 - 2 * sd;

  const logs: number[] = [];
  const volCs = cs.slice(-31);
  for (let i = 1; i < volCs.length; i++) logs.push(Math.log(volCs[i]!.close / volCs[i - 1]!.close));
  const avgLog = mean(logs);
  let lv = 0;
  for (const x of logs) lv += (x - avgLog) ** 2;
  const volatility = Math.sqrt(lv / (logs.length - 1));
  const annualized = volatility * Math.sqrt(365 * 86400 / seconds) * 100;

  let peak = cs[0]!.close;
  let maxDrawdown = 0;
  for (const c of closes) {
    if (c > peak) peak = c;
    maxDrawdown = Math.min(maxDrawdown, (c - peak) / peak);
  }

  const returns: Record<string, number | null> = {};
  for (const [label, hours] of [["24h", 24], ["7d", 168], ["30d", 720]] as const) {
    const steps = hours * 60 / INTERVALS[interval].minutes;
    const target = current.time - steps * seconds;
    const ref = cs.find(c => c.time === target);
    returns[label] = ref ? pct(price, ref.close) : null;
  }

  const completed = Date.now() >= (current.time + seconds) * 1000;
  const prev = completed ? current : last(cs, 1);
  const pivot = (prev.high + prev.low + prev.close) / 3;
  const completedCandles = completed ? cs : cs.slice(0, -1);
  const latestCompleted = last(completedCandles);
  const previousVolume = completedCandles.slice(-21, -1).map(c => c.volume);
  const avgVolume = mean(previousVolume);
  const volumeRatio = avgVolume > 0 ? r2(latestCompleted.volume / avgVolume) : null;

  const signals: { indicator: string; bias: "bullish" | "bearish" | "neutral"; detail: string }[] = [];
  function add(indicator: string, score: number, detail: string) {
    signals.push({ indicator, bias: score > 0 ? "bullish" : score < 0 ? "bearish" : "neutral", detail });
  }
  add("EMA 20/50", Math.sign(e20 - e50), "EMA 20 is " + (e20 > e50 ? "above" : e20 < e50 ? "below" : "equal to") + " EMA 50.");
  add("Price vs SMA 50", Math.sign(price - sma50), "Price is " + pct(price, sma50) + "% relative to SMA 50.");
  const macdBias = Math.sign(histogram) || (Math.abs(macd) <= price * 1e-10 ? 0 : Math.sign(macd));
  add("MACD", macdBias, "MACD histogram is " + (histogram > 0 ? "positive" : histogram < 0 ? "negative" : "zero") +
    (histogram > prevHistogram ? " and rising." : histogram < prevHistogram ? " and falling." : "."));
  add("RSI 14", rsi14 >= 55 ? 1 : rsi14 <= 45 ? -1 : 0, "RSI is " + r2(rsi14) +
    (rsi14 >= 70 ? " (overbought)." : rsi14 <= 30 ? " (oversold)." : "."));
  const score = signals.reduce((sum, x) => sum + (x.bias === "bullish" ? 1 : x.bias === "bearish" ? -1 : 0), 0);
  const trend = score >= 3 ? "bullish" : score >= 1 ? "leaning_bullish" : score <= -3 ? "bearish" : score <= -1 ? "leaning_bearish" : "neutral";

  const riskFlags: string[] = [];
  if (rsi14 >= 70) riskFlags.push("RSI indicates overbought conditions.");
  if (rsi14 <= 30) riskFlags.push("RSI indicates oversold conditions.");
  if (price > upper || price < lower) riskFlags.push("Price is outside the 20-period Bollinger Bands.");
  if (annualized >= 100) riskFlags.push("High annualized volatility (100% or more).");
  if (derivatives && derivatives.fundingRatePercent >= 0.05) riskFlags.push("Elevated positive funding suggests crowded long positions.");
  if (derivatives && derivatives.fundingRatePercent <= -0.05) riskFlags.push("Strongly negative funding suggests crowded short positions.");
  if (fearGreed && fearGreed.value <= 20) riskFlags.push("Overall crypto market sentiment is extreme fear.");
  if (fearGreed && fearGreed.value >= 80) riskFlags.push("Overall crypto market sentiment is extreme greed.");

  const sources = [{ name: exchange, url: exchange === "Kraken" ? "https://docs.kraken.com/api/docs/rest-api/get-ohlc-data" : "https://www.okx.com/docs-v5/en/#order-book-trading-market-data-get-candlesticks" }];
  if (derivatives) sources.push({ name: derivatives.exchange + " perpetuals", url: derivatives.exchange === "Bybit" ? "https://www.bybit.com/" : "https://www.okx.com/" });
  if (fearGreed) sources.push({ name: "Alternative.me Crypto Fear and Greed Index", url: "https://alternative.me/crypto/fear-and-greed-index/" });

  const recent = cs.slice(-30);
  return {
    symbol,
    interval,
    quoteCurrency: quote,
    generatedAt: new Date().toISOString(),
    market: {
      price: sig(price),
      candleTime: new Date(current.time * 1000).toISOString(),
      currentCandleOpen: !completed,
      returnsPercent: returns,
      range30: range(recent),
      rangeAll: { candles: cs.length, ...range(cs) },
      maxDrawdownPercent: r2(maxDrawdown * 100),
    },
    indicators: {
      sma20: sig(sma20),
      sma50: sig(sma50),
      ema20: sig(e20),
      ema50: sig(e50),
      rsi14: r2(rsi14),
      macd: { line: sig(macd), signal: sig(macdSignal), histogram: sig(histogram) },
      bollinger20: {
        upper: sig(upper), middle: sig(sma20), lower: sig(lower),
        percentB: upper > lower ? r2((price - lower) / (upper - lower)) : 0.5,
      },
      atr14: sig(atr14),
      atrPercent: r2(atr14 / price * 100),
      annualizedVolatilityPercent: r2(annualized),
      volume: {
        lastCompletedCandle: sig(latestCompleted.volume),
        averagePrevious20: sig(avgVolume),
        ratio: volumeRatio,
      },
    },
    levels: {
      range20: range(cs.slice(-20)),
      range50: range(cs.slice(-50)),
      pivot: sig(pivot),
      resistance1: sig(2 * pivot - prev.low),
      support1: sig(2 * pivot - prev.high),
    },
    trend: { bias: trend, score, minScore: -4, maxScore: 4, signals },
    derivatives,
    fearGreed,
    riskFlags,
    ...(candleRaw > 0 ? {
      candles: cs.slice(-candleRaw).map(c => ({
        time: new Date(c.time * 1000).toISOString(),
        open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume,
      })),
    } : {}),
    partial: !derivatives || !fearGreed,
    warnings,
    sources,
    disclaimer: "Informational technical analysis only; not financial advice. The latest candle may still be open. Returns are measured from the close of the corresponding earlier interval, which may differ from an exact rolling-time change.",
  };
}
