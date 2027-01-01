import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import app from "../src/index";
import type { Env, PaymentRequired } from "../src/types";
import { decodeBase64Json, encodeBase64Json } from "../src/x402";
import { searchPredictionMarkets } from "../src/tools/predictionMarkets";
import { getCryptoBriefing } from "../src/tools/cryptoBriefing";
import { clearPublicDataCache } from "../src/tools/publicData";

const origin = "https://x402-agent-utils.quantmesh.workers.dev";
const env: Env = {
  PAY_TO_ADDRESS: "0x1111111111111111111111111111111111111111",
  FACILITATOR_URL: "https://facilitator.payai.network",
  NETWORK: "eip155:8453",
};
const paid = {
  "PAYMENT-SIGNATURE": encodeBase64Json({ x402Version: 2, payload: { signature: "0xmock" } }),
  "Content-Type": "application/json",
};
let calls: string[];
let failed: Set<string>;
let settlements: number;
let empty: boolean;

function poly(id: string, question: string, extra: Record<string, unknown> = {}) {
  return {
    id, question, slug: "market-" + id,
    outcomes: '["Yes","No"]', outcomePrices: '["0.65","0.35"]',
    endDate: "2027-02-01T00:00:00Z", active: true, closed: false,
    volume24hr: 1000, volumeNum: 5000, liquidityNum: 2000,
    oneDayPriceChange: 0.1, oneWeekPriceChange: -0.05,
    bestBid: 0.64, bestAsk: 0.66, spread: 0.02,
    events: [{ slug: "event-" + id, title: "Event " + id }],
    ...extra,
  };
}
function mani(id: string, question: string, extra: Record<string, unknown> = {}) {
  return {
    id, question, slug: "market-" + id, creatorUsername: "alice",
    outcomeType: "BINARY", probability: 0.6, isResolved: false,
    closeTime: Date.parse("2027-01-10T00:00:00Z"),
    volume24Hours: 50, volume: 500, totalLiquidity: 100,
    ...extra,
  };
}
function item(title: string, link: string, date = "Thu, 31 Dec 2026 22:00:00 GMT", desc = "Short summary.") {
  return "<item><title><![CDATA[" + title + "]]></title><link>" + link.replace(/&/g, "&amp;") +
    "</link><description><![CDATA[" + desc + "]]></description><pubDate>" + date + "</pubDate></item>";
}
function rss(items: string[]) {
  return new Response('<?xml version="1.0"?><rss version="2.0"><channel>' + items.join("") + "</channel></rss>");
}

beforeEach(() => {
  clearPublicDataCache();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-01T08:30:00Z"));
  calls = [];
  failed = new Set();
  settlements = 0;
  empty = false;
  vi.stubGlobal("caches", undefined);
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/verify")) return Response.json({ isValid: true, payer: env.PAY_TO_ADDRESS });
    if (url.endsWith("/settle")) {
      settlements++;
      return Response.json({ success: true, transaction: "0x123", network: "eip155:8453" });
    }
    for (const f of failed) if (url.includes(f)) return new Response("unavailable", { status: 503 });
    const u = new URL(url);
    if (u.hostname === "gamma-api.polymarket.com") {
      if (empty) return Response.json(u.pathname === "/public-search" ? { events: [] } : []);
      if (u.searchParams.has("slug")) {
        return Response.json(u.searchParams.get("closed") === "true"
          ? [poly("closed", "Closed Bitcoin market", { closed: true })] : []);
      }
      const markets = [
        poly("1", "Will Bitcoin rise in 2027?"),
        poly("2", "Will Ethereum rise in 2027?", { volume24hr: 2000, liquidityNum: 100, oneDayPriceChange: -0.3, endDate: "2027-01-05T00:00:00Z" }),
        poly("expired", "Expired market", { endDate: "2027-01-01T08:00:00Z" }),
        poly("closed", "Closed market", { closed: true }),
        poly("bad", "Invalid prices", { outcomePrices: "not json" }),
      ];
      if (u.pathname === "/public-search") {
        return Response.json({ events: [{ slug: "bitcoin-event", title: "Bitcoin event", markets }, { slug: "dup", markets: [markets[0]] }] });
      }
      return Response.json(markets);
    }
    if (u.hostname === "api.manifold.markets") {
      if (empty) return Response.json([]);
      if (u.pathname.endsWith("/answers")) {
        return Response.json([{ text: "First", prob: 0.2 }, { text: "Second", prob: 0.8 }]);
      }
      if (u.searchParams.get("contractType") === "MULTIPLE_CHOICE") {
        return Response.json([mani("multi", "Which crypto will perform best?", { outcomeType: "MULTIPLE_CHOICE", probability: undefined })]);
      }
      return Response.json([
        mani("m1", "Will Bitcoin rise in 2027?"),
        mani("resolved", "Resolved market", { isResolved: true }),
      ]);
    }
    if (u.hostname === "data-api.binance.vision") {
      const symbols = JSON.parse(u.searchParams.get("symbols") ?? "[]") as string[];
      return Response.json(symbols.map(symbol => ({
        symbol,
        openPrice: symbol === "ETHUSDT" ? "2000" : "100",
        lastPrice: symbol === "ETHUSDT" ? "1900" : "110",
        highPrice: "2100", lowPrice: "90", quoteVolume: "100000",
        closeTime: Date.now(),
      })));
    }
    if (u.hostname === "api.kraken.com") {
      const result: Record<string, unknown> = {};
      const requested = (u.searchParams.get("pair") ?? "").split(",");
      const map: Record<string, string> = { XBTUSD: "XXBTZUSD", ETHUSD: "XETHZUSD", SOLUSD: "SOLUSD" };
      for (const p of requested) result[map[p] ?? p] = {
        c: ["105"], o: "100", h: ["106", "107"], l: ["99", "98"], p: ["102", "103"], v: ["10", "20"],
      };
      return Response.json({ error: [], result });
    }
    if (u.hostname === "coins.llama.fi") {
      const ids = u.pathname.split("/").pop()!.split(",");
      return Response.json({ coins: Object.fromEntries(ids.map(id => [decodeURIComponent(id), 4.567])) });
    }
    if (u.hostname === "api.alternative.me") {
      return Response.json({ data: [{ value: "30", value_classification: "Fear", timestamp: "1798761600" }, { value: "28" }] });
    }
    if (u.hostname === "api.bybit.com") {
      return Response.json({ retCode: 0, result: { list: [{ fundingRate: "0.0001", openInterestValue: "50000" }] } });
    }
    if (u.hostname === "www.okx.com") {
      return Response.json({ code: "0", data: [{ fundingRate: "-0.0002" }] });
    }
    if (u.hostname === "decrypt.co") {
      return rss(empty ? [] : [
        item("Bitcoin surges after ETF approval", "https://decrypt.co/1?utm_source=rss", undefined, "<p>Bitcoin &amp; funds rally.</p>"),
        item("Ethereum drops amid heavy outflows", "https://decrypt.co/2"),
        item("Old Bitcoin news", "https://decrypt.co/old", "Mon, 01 Nov 2026 00:00:00 GMT"),
        item("Unsafe Bitcoin link", "javascript:alert(1)"),
      ]);
    }
    if (u.hostname === "cointelegraph.com") {
      return rss(empty ? [] : [item("Bitcoin surges after ETF approval", "https://cointelegraph.com/1")]);
    }
    if (u.hostname === "www.bing.com") {
      const link = "http://www.bing.com/news/apiclick.aspx?url=" + encodeURIComponent("https://example.com/solana");
      return rss(empty ? [] : [
        item("Solana developers publish network report", link) .replace("</item>", "<News:Source>Example News</News:Source></item>"),
      ]);
    }
    if (u.hostname === "cryptoslate.com") {
      return rss(empty ? [] : [item("XRP rallies on strong adoption", "https://cryptoslate.com/xrp")]);
    }
    throw new Error("Unexpected fetch " + url);
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  clearPublicDataCache();
});

describe("v2.4.0 payments and discovery", () => {
  it("returns x402 v2 requirements over REST and MCP without charging", async () => {
    for (const [path, amount] of [["/api/prediction-markets", "6000"], ["/api/crypto-briefing", "20000"]]) {
      for (const method of ["GET", "POST"]) {
        const res = await app.request(origin + path, { method }, env);
        expect(res.status).toBe(402);
        const data = decodeBase64Json<PaymentRequired>(res.headers.get("PAYMENT-REQUIRED")!);
        expect(data.x402Version).toBe(2);
        expect(data.accepts[0]).toMatchObject({
          scheme: "exact", network: "eip155:8453", amount, payTo: env.PAY_TO_ADDRESS,
          asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        });
        expect(data.extensions.bazaar.info.input.type).toBe("http");
      }
    }
    const list = await (await app.request(origin + "/mcp", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    }, env)).json() as any;
    expect(list.result.tools).toHaveLength(43);
    for (const name of ["search_prediction_markets", "get_crypto_briefing"]) {
      expect(list.result.tools.map((t: any) => t.name)).toContain(name);
      const res = await app.request(origin + "/mcp", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: {} } }),
      }, env);
      expect(res.status).toBe(402);
    }
    expect(calls).toHaveLength(0);
  });

  it("lists both tools in all discovery documents", async () => {
    for (const path of ["/", "/health", "/.well-known/x402", "/openapi.json", "/llms.txt", "/.well-known/agent.json"]) {
      const res = await app.request(origin + path, {}, env);
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain("/api/prediction-markets");
      expect(text).toContain("/api/crypto-briefing");
    }
    const html = await (await app.request(origin + "/", { headers: { Accept: "text/html" } }, env)).text();
    expect(html).toContain("/api/prediction-markets");
    expect(html).toContain("/api/crypto-briefing");
    const spec = await (await app.request(origin + "/openapi.json", {}, env)).json() as any;
    expect(spec.info.version).toBe("2.4.0");
    for (const path of ["/api/prediction-markets", "/api/crypto-briefing"]) {
      expect(spec.paths[path].get).toBeTruthy();
      expect(spec.paths[path].post).toBeTruthy();
    }
  });

  it("settles successful REST and MCP calls but not invalid or failed ones", async () => {
    const p = await app.request(origin + "/api/prediction-markets?q=bitcoin&limit=2", { headers: paid }, env);
    expect(p.status).toBe(200);
    expect(p.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    expect((await p.json() as any).markets).toHaveLength(2);
    const b = await app.request(origin + "/api/crypto-briefing", {
      method: "POST", headers: paid, body: JSON.stringify({ symbols: ["BTC", "ETH"] }),
    }, env);
    expect(b.status).toBe(200);
    for (const [name, args] of [
      ["search_prediction_markets", { source: "manifold" }],
      ["get_crypto_briefing", { symbols: "SOL" }],
    ] as const) {
      const res = await app.request(origin + "/mcp", {
        method: "POST", headers: paid,
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } }),
      }, env);
      expect(res.status).toBe(200);
      expect((await res.json() as any).result.isError).toBe(false);
    }
    expect(settlements).toBe(4);

    clearPublicDataCache();
    expect((await app.request(origin + "/api/prediction-markets?limit=99", { headers: paid }, env)).status).toBe(400);
    expect((await app.request(origin + "/api/crypto-briefing?symbols=UNKNOWN", { headers: paid }, env)).status).toBe(400);
    expect((await app.request(origin + "/api/crypto-briefing", { method: "POST", headers: paid, body: "[]" }, env)).status).toBe(400);
    failed.add("gamma-api.polymarket.com");
    failed.add("api.manifold.markets");
    failed.add("data-api.binance.vision");
    failed.add("api.kraken.com");
    expect((await app.request(origin + "/api/prediction-markets", { headers: paid }, env)).status).toBe(502);
    expect((await app.request(origin + "/api/crypto-briefing", { headers: paid }, env)).status).toBe(502);
    for (const [name, args] of [
      ["search_prediction_markets", { source: "other" }],
      ["get_crypto_briefing", { symbols: [] }],
    ] as const) {
      const bad = await app.request(origin + "/mcp", {
        method: "POST", headers: paid,
        body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name, arguments: args } }),
      }, env);
      expect((await bad.json() as any).error.code).toBe(-32602);
    }
    expect(settlements).toBe(4);
  });
});

describe("prediction markets", () => {
  it("combines providers, excludes closed and expired markets and matches identical questions", async () => {
    const r = await searchPredictionMarkets({});
    expect(r.partial).toBe(false);
    expect(r.totalMatches).toBe(3);
    expect(r.markets.map(m => m.id)).toEqual(["2", "m1", "1"]);
    expect(r.markets[1]).toMatchObject({
      provider: "manifold", currency: "MANA",
      outcomes: [{ name: "Yes", probability: 0.6 }, { name: "No", probability: 0.4 }],
      url: "https://manifold.markets/alice/market-m1",
    });
    expect(r.matchedMarkets).toEqual([
      { polymarketId: "1", manifoldId: "m1", question: "Will Bitcoin rise in 2027?", difference: 0.05 },
    ]);
  });

  it("supports search, sorting, liquidity filters and multiple-choice markets", async () => {
    const search = await searchPredictionMarkets({ q: "bitcoin", source: "polymarket", sort: "movers" });
    expect(search.totalMatches).toBe(2);
    expect(search.markets[0]!.id).toBe("2");
    expect(search.markets[0]!.url).toBe("https://polymarket.com/event/bitcoin-event");
    const ending = await searchPredictionMarkets({ sort: "ending" });
    expect(ending.markets.map(m => m.id)).toEqual(["2", "m1", "1"]);
    const liquid = await searchPredictionMarkets({ minLiquidity: "500", sort: "liquidity" });
    expect(liquid.markets.map(m => m.id)).toEqual(["1"]);
    const multi = await searchPredictionMarkets({ source: "manifold", includeMultipleChoice: "true" });
    expect(multi.markets.find(m => m.id === "multi")!.outcomes).toEqual([
      { name: "Second", probability: 0.8 }, { name: "First", probability: 0.2 },
    ]);
  });

  it("looks up closed market slugs and returns empty search results", async () => {
    const r = await searchPredictionMarkets({ slug: "market-closed" });
    expect(r.source).toBe("polymarket");
    expect(r.markets[0]).toMatchObject({ id: "closed", closed: true });
    clearPublicDataCache();
    empty = true;
    const none = await searchPredictionMarkets({ q: "nothing matches" });
    expect(none.markets).toEqual([]);
    expect(none.partial).toBe(false);
  });

  it("returns partial results when one provider fails and caches repeated requests", async () => {
    await searchPredictionMarkets({ source: "polymarket" });
    const count = calls.length;
    await searchPredictionMarkets({ source: "polymarket" });
    expect(calls).toHaveLength(count);
    failed.add("api.manifold.markets");
    const r = await searchPredictionMarkets({});
    expect(r.partial).toBe(true);
    expect(r.markets.every(m => m.provider === "polymarket")).toBe(true);
    expect(r.warnings[0]).toContain("Manifold");
  });

  it("rejects invalid inputs before fetching", async () => {
    for (const input of [
      { q: "" }, { q: "x" }, { q: 5 }, { q: "x".repeat(121) }, { source: "kalshi" },
      { limit: 0 }, { limit: 1.5 }, { sort: "random" }, { minLiquidity: -1 },
      { includeMultipleChoice: "yes" }, { slug: "../bad" }, { slug: "abc", q: "bitcoin" },
      { slug: "abc", source: "manifold" },
    ]) {
      await expect(searchPredictionMarkets(input)).rejects.toThrow();
    }
    expect(calls).toHaveLength(0);
  });
});

describe("crypto briefing", () => {
  it("combines market data, deduplicated news, sentiment and predictions", async () => {
    const r = await getCryptoBriefing({});
    expect(r.symbols).toEqual(["BTC", "ETH", "SOL"]);
    expect(r.partial).toBe(false);
    expect(r.assets[0]).toMatchObject({
      symbol: "BTC", change7dPercent: 4.57,
      market: { price: 110, changePercent: 10, changePeriod: "24h", exchange: "Binance" },
      newsCoverage: { total: 1, positive: 1, negative: 0, neutral: 0 },
    });
    expect(r.assets[1]!.relativeToBtcPercentagePoints).toBe(-15);
    expect(r.breadth).toEqual({ rising: 2, falling: 1, unchanged: 0, direction: "mostly rising" });
    expect(r.news).toHaveLength(3);
    const btc = r.news.find(n => n.assets.includes("BTC"))!;
    expect(btc.url).toBe("https://decrypt.co/1");
    expect(btc.snippet).toBe("Bitcoin & funds rally.");
    expect(btc.related).toHaveLength(1);
    expect(r.news.find(n => n.assets.includes("SOL"))).toMatchObject({
      url: "https://example.com/solana", publisher: "Example News", sentiment: "neutral",
    });
    expect(r.newsSentiment).toMatchObject({ total: 3, positive: 1, negative: 1, neutral: 1, score: 0 });
    expect(r.fearGreed).toMatchObject({ value: 30, classification: "Fear", previousDay: 28 });
    expect(r.derivatives).toMatchObject({ exchange: "Bybit", fundingRatePercent: 0.01, openInterestUsd: 50000 });
    expect(r.predictionMarkets.length).toBeGreaterThan(0);
    expect(r.highlights.length).toBeGreaterThan(3);
  });

  it("accepts names, deduplicates assets and searches custom assets individually", async () => {
    const r = await getCryptoBriefing({ symbols: "bitcoin,ETH/USD,BTC", limit: "1" });
    expect(r.symbols).toEqual(["BTC", "ETH"]);
    expect(r.news).toHaveLength(1);
    const queries = calls.filter(c => c.includes("www.bing.com")).map(c => new URL(c).searchParams.get("q"));
    expect(queries).toEqual(["Bitcoin crypto", "Ethereum crypto"]);
    const xrp = await getCryptoBriefing({ symbols: ["XRP"] });
    expect(xrp.news[0]).toMatchObject({ publisher: "CryptoSlate", assets: ["XRP"], sentiment: "positive" });
    expect(xrp.newsSentiment.scope).toBe("Stories mentioning the requested assets");
    expect(xrp.assets[0]!.relativeToBtcPercentagePoints).toBe(0);
  });

  it("uses fallback exchanges and marks unavailable optional sources", async () => {
    for (const f of ["data-api.binance.vision", "api.bybit.com", "coins.llama.fi", "api.alternative.me", "gamma-api.polymarket.com"]) failed.add(f);
    const r = await getCryptoBriefing({});
    expect(r.partial).toBe(true);
    expect(r.assets[0]!.market).toMatchObject({
      exchange: "Kraken", price: 105, changePercent: 5, changePeriod: "since UTC midnight", quoteCurrency: "USD",
    });
    expect(r.derivatives).toMatchObject({ exchange: "OKX", fundingRatePercent: -0.02 });
    expect(r.fearGreed).toBeNull();
    expect(r.assets[0]!.change7dPercent).toBeNull();
    expect(r.predictionMarkets).toEqual([]);
  });

  it("fails when every news source fails and reports an empty news window", async () => {
    empty = true;
    const r = await getCryptoBriefing({ sinceHours: 1 });
    expect(r.news).toEqual([]);
    expect(r.partial).toBe(true);
    expect(r.newsSentiment.score).toBeNull();
    clearPublicDataCache();
    for (const f of ["decrypt.co", "cointelegraph.com", "www.bing.com", "cryptoslate.com"]) failed.add(f);
    const res = await app.request(origin + "/api/crypto-briefing", { headers: paid }, env);
    expect(res.status).toBe(502);
    expect(settlements).toBe(0);
  });

  it("rejects invalid briefing inputs before fetching", async () => {
    for (const input of [
      { symbols: "" }, { symbols: 3 }, { symbols: [] }, { symbols: [1] },
      { symbols: "BTC,ETH,SOL,XRP,ADA,DOGE" }, { symbols: "__proto__" },
      { limit: 16 }, { limit: 0 }, { sinceHours: 169 }, { sinceHours: "abc" },
    ]) {
      await expect(getCryptoBriefing(input)).rejects.toThrow();
    }
    expect(calls).toHaveLength(0);
  });
});
