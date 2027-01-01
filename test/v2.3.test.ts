import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import app from "../src/index";
import type { Env, PaymentRequired } from "../src/types";
import { decodeBase64Json, encodeBase64Json } from "../src/x402";
import { analyzeCrypto } from "../src/tools/cryptoAnalysis";
import { searchNews } from "../src/tools/newsSearch";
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
let fail: Set<string>;
let settlements: number;
let trend: "up" | "down" | "flat";
let newsMode: "normal" | "invalid" | "empty";

function series(seconds: number) {
  const current = Math.floor(Date.now() / 1000 / seconds) * seconds;
  return Array.from({ length: 101 }, (_, i) => {
    const close = trend === "flat" ? 100 : trend === "up" ? 100 + i : 300 - i;
    return { time: current - (100 - i) * seconds, open: close, high: close + 2, low: close - 2, close, volume: i === 99 ? 200 : 100 };
  });
}

function item(title: string, link: string, date: string, publisher: string, kind: "google" | "bing") {
  const source = kind === "google" ? "<source url=\"https://example.com\">" + publisher + "</source>" : "<News:Source>" + publisher + "</News:Source>";
  const t = kind === "google" ? title + " - " + publisher : title;
  const desc = kind === "google" ? "&lt;a href=&quot;https://example.com&quot;&gt;headline&lt;/a&gt;" : "<![CDATA[<p>Short &amp; useful summary.</p>]]>".replace("&amp;", "&");
  return "<item><title>" + t + "</title><link>" + link.replace(/&/g, "&amp;") + "</link><description>" + desc + "</description><pubDate>" + date + "</pubDate>" + source + "</item>";
}
function rss(items: string[]) {
  return '<?xml version="1.0"?><rss version="2.0"><channel><title>News</title>' + items.join("") + "</channel></rss>";
}

beforeEach(() => {
  clearPublicDataCache();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-31T08:30:00Z"));
  calls = [];
  fail = new Set();
  settlements = 0;
  trend = "up";
  newsMode = "normal";
  vi.stubGlobal("caches", undefined);
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/verify")) return Response.json({ isValid: true, payer: env.PAY_TO_ADDRESS });
    if (url.endsWith("/settle")) {
      settlements++;
      return Response.json({ success: true, transaction: "0x123", network: "eip155:8453" });
    }
    for (const f of fail) if (url.includes(f)) return new Response("unavailable", { status: 503 });
    const u = new URL(url);
    if (u.hostname === "api.kraken.com") {
      const cs = series(Number(u.searchParams.get("interval")) * 60);
      return Response.json({ error: [], result: { XXBTZUSD: cs.map(c => [c.time, String(c.open), String(c.high), String(c.low), String(c.close), String(c.close), String(c.volume), 10]), last: 1 } });
    }
    if (u.hostname === "www.okx.com" && u.pathname.endsWith("/candles")) {
      const bar = u.searchParams.get("bar");
      const cs = series(bar === "1H" ? 3600 : bar === "4H" ? 14400 : 86400).reverse();
      return Response.json({ code: "0", data: cs.map(c => [String(c.time * 1000), String(c.open), String(c.high), String(c.low), String(c.close), String(c.volume)]) });
    }
    if (u.hostname === "api.bybit.com") {
      return Response.json({ retCode: 0, result: { list: [{
        symbol: u.searchParams.get("symbol"), markPrice: "200", fundingRate: "0.0006",
        fundingIntervalHour: "8", nextFundingTime: String(Date.parse("2026-12-31T16:00:00Z")), openInterestValue: "5000000",
      }] } });
    }
    if (u.hostname === "www.okx.com" && u.pathname.endsWith("/funding-rate")) {
      return Response.json({ code: "0", data: [{ fundingRate: "-0.0001", fundingTime: "1798732800000", nextFundingTime: "1798761600000" }] });
    }
    if (u.hostname === "www.okx.com" && u.pathname.endsWith("/open-interest")) {
      return Response.json({ code: "0", data: [{ openInterestUsd: "123456" }] });
    }
    if (u.hostname === "api.alternative.me") {
      return Response.json({ data: Array.from({ length: 8 }, (_, i) => ({
        value: String(19 + i), value_classification: "Extreme Fear", timestamp: String(Date.parse("2026-12-31T00:00:00Z") / 1000 - i * 86400),
      })) });
    }
    if (["news.google.com", "www.bing.com", "feeds.bbci.co.uk", "decrypt.co"].includes(u.hostname)) {
      if (newsMode === "invalid") return new Response("<html>blocked</html>");
      if (newsMode === "empty") return new Response(rss([]));
      if (u.hostname === "news.google.com") {
        return new Response(rss([
          item("Central bank announces major interest rate decision", "https://news.google.com/rss/articles/abc", "Thu, 31 Dec 2026 06:00:00 GMT", "Example News", "google"),
          item("VIDEO: Slovakia wins hockey match against Sweden", "https://news.google.com/rss/articles/sweden", "Thu, 31 Dec 2026 07:00:00 GMT", "Sport", "google"),
          item("VIDEO: Slovakia wins hockey match against Germany", "https://news.google.com/rss/articles/germany", "Thu, 31 Dec 2026 08:00:00 GMT", "Sport", "google"),
          item("Old article about central bank", "https://example.com/old", "Mon, 01 Dec 2026 08:00:00 GMT", "Example News", "google"),
          item("Unsafe link", "javascript:alert(1)", "Thu, 31 Dec 2026 08:00:00 GMT", "Bad", "google"),
        ]));
      }
      if (u.hostname === "www.bing.com") {
        const direct = "https://www.bing.com/news/apiclick.aspx?url=" + encodeURIComponent("https://example.com/rate?utm_source=bing");
        return new Response(rss([
          item("Central bank announces major interest rate decision", direct, "Thu, 31 Dec 2026 06:00:00 GMT", "Example News", "bing"),
        ]));
      }
      return new Response(rss([
        "<item><title><![CDATA[Bratislava & Ko&#269;ice: &#352;tart]]></title><link>https://www.bbc.co.uk/news/one?at_medium=RSS&amp;at_campaign=rss</link><description><![CDATA[<b>Regional</b> update]]></description><pubDate>Thu, 31 Dec 2026 08:10:00 GMT</pubDate></item>",
      ]));
    }
    throw new Error("Unexpected fetch " + url);
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  clearPublicDataCache();
});

describe("v2.3.0 payments and discovery", () => {
  it("returns x402 v2 requirements over REST and MCP without charging", async () => {
    for (const [path, amount] of [["/api/crypto-analysis", "12000"], ["/api/news-search", "6000"]]) {
      for (const method of ["GET", "POST"]) {
        const res = await app.request(origin + path, { method }, env);
        expect(res.status).toBe(402);
        const data = decodeBase64Json<PaymentRequired>(res.headers.get("PAYMENT-REQUIRED")!);
        expect(data.x402Version).toBe(2);
        expect(data.accepts[0]).toMatchObject({
          scheme: "exact", network: "eip155:8453", amount, payTo: env.PAY_TO_ADDRESS,
          asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        });
        expect(data.extensions.bazaar).toBeTruthy();
      }
    }
    const list = await (await app.request(origin + "/mcp", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }, env)).json() as any;
    expect(list.result.tools).toHaveLength(43);
    for (const name of ["analyze_crypto_market", "search_news"]) {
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
    for (const path of ["/", "/health", "/openapi.json", "/.well-known/x402", "/.well-known/agent.json", "/llms.txt"]) {
      const res = await app.request(origin + path, {}, env);
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain("/api/crypto-analysis");
      expect(text).toContain("/api/news-search");
    }
    const html = await (await app.request(origin + "/", { headers: { Accept: "text/html" } }, env)).text();
    expect(html).toContain("/api/crypto-analysis");
    expect(html).toContain("/api/news-search");
    const spec = await (await app.request(origin + "/openapi.json", {}, env)).json() as any;
    expect(spec.info.version).toBe("2.4.0");
    expect(spec.paths["/api/news-search"].post).toBeTruthy();
    expect((await app.request(origin + "/sitemap.xml", {}, env)).status).toBe(200);
  });

  it("settles successful REST and MCP calls and not failed ones", async () => {
    const c = await app.request(origin + "/api/crypto-analysis?symbol=ETH", { headers: paid }, env);
    expect(c.status).toBe(200);
    expect(c.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    const n = await app.request(origin + "/api/news-search", {
      method: "POST", headers: paid, body: JSON.stringify({ q: "central bank", limit: 2 }),
    }, env);
    expect(n.status).toBe(200);
    expect((await n.json() as any).articles).toHaveLength(2);
    for (const [name, args] of [
      ["analyze_crypto_market", { symbol: "BTC", interval: "4h" }],
      ["search_news", { category: "crypto" }],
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
    expect((await app.request(origin + "/api/crypto-analysis?symbol=UNKNOWN", { headers: paid }, env)).status).toBe(400);
    expect((await app.request(origin + "/api/news-search?limit=99", { headers: paid }, env)).status).toBe(400);
    expect((await app.request(origin + "/api/news-search", { method: "POST", headers: paid, body: "[]" }, env)).status).toBe(400);
    for (const host of ["api.kraken.com", "www.okx.com", "news.google.com", "www.bing.com"]) fail.add(host);
    expect((await app.request(origin + "/api/crypto-analysis", { headers: paid }, env)).status).toBe(502);
    expect((await app.request(origin + "/api/news-search?q=bitcoin", { headers: paid }, env)).status).toBe(502);
    const bad = await app.request(origin + "/mcp", {
      method: "POST", headers: paid,
      body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "search_news", arguments: { lang: "xx" } } }),
    }, env);
    expect((await bad.json() as any).error.code).toBe(-32602);
    expect(settlements).toBe(4);
  });
});

describe("crypto analysis", () => {
  it("calculates bullish indicators, derivatives and sentiment", async () => {
    const r = await analyzeCrypto({ symbol: "bitcoin", candles: "3" });
    expect(r.symbol).toBe("BTC");
    expect(r.market.price).toBe(200);
    expect(r.indicators.rsi14).toBe(100);
    expect(r.indicators.sma20).toBe(190.5);
    expect(r.indicators.atr14).toBe(4);
    expect(r.indicators.volume.ratio).toBe(2);
    expect(r.market.returnsPercent["24h"]).toBeCloseTo(0.5, 2);
    expect(r.trend.bias).toBe("bullish");
    expect(r.candles).toHaveLength(3);
    expect(r.derivatives).toMatchObject({ exchange: "Bybit", fundingRatePercent: 0.06, annualizedFundingPercent: 65.7, openInterestUsd: 5000000 });
    expect(r.fearGreed).toMatchObject({ value: 19, previousDay: 20, sevenDaysAgo: 26 });
    expect(r.partial).toBe(false);
    expect(calls).toHaveLength(3);
    await analyzeCrypto({ symbol: "BTC" });
    expect(calls).toHaveLength(3);
  });

  it("recognizes bearish and flat markets", async () => {
    trend = "down";
    const down = await analyzeCrypto({ interval: "1h" });
    expect(down.indicators.rsi14).toBe(0);
    expect(down.trend.bias).toBe("bearish");
    expect(down.market.returnsPercent["7d"]).toBeNull();
    expect(down.market.maxDrawdownPercent).toBeLessThan(0);
    clearPublicDataCache();
    trend = "flat";
    const flat = await analyzeCrypto({});
    expect(flat.indicators.rsi14).toBe(50);
    expect(flat.trend).toMatchObject({ bias: "neutral", score: 0 });
    expect(flat.indicators.bollinger20.percentB).toBe(0.5);
  });

  it("falls back to OKX and marks missing optional data", async () => {
    fail.add("api.kraken.com");
    fail.add("api.bybit.com");
    const r = await analyzeCrypto({ symbol: "SOL", interval: "4h" });
    expect(r.quoteCurrency).toBe("USDT");
    expect(r.market.price).toBe(200);
    expect(r.derivatives).toMatchObject({ exchange: "OKX", fundingRatePercent: -0.01, fundingIntervalHours: 8, openInterestUsd: 123456 });
    clearPublicDataCache();
    fail.add("www.okx.com/api/v5/public");
    fail.add("api.alternative.me");
    fail.delete("api.kraken.com");
    const partial = await analyzeCrypto({});
    expect(partial.partial).toBe(true);
    expect(partial.derivatives).toBeNull();
    expect(partial.fearGreed).toBeNull();
    expect(partial.warnings).toHaveLength(2);
  });

  it.each([
    { symbol: "" }, { symbol: 3 }, { symbol: "__proto__" }, { symbol: "https://evil.example" },
    { interval: "5m" }, { interval: "constructor" }, { candles: -1 }, { candles: 31 },
    { candles: 1.5 }, { candles: true }, { candles: "" },
  ])("rejects invalid crypto input %#", async input => {
    await expect(analyzeCrypto(input)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});

describe("news search", () => {
  it("merges duplicate stories, preserves distinct stories and removes unsafe or old links", async () => {
    const r = await searchNews({ q: "central bank", sort: "relevance" });
    expect(r.totalMatches).toBe(3);
    const story = r.articles[0]!;
    expect(story).toMatchObject({
      title: "Central bank announces major interest rate decision",
      publisher: "Example News",
      url: "https://example.com/rate",
      articleCount: 2,
      snippet: "Short & useful summary.",
    });
    expect(r.articles.map(a => a.title)).toContain("VIDEO: Slovakia wins hockey match against Germany");
    expect(r.articles.map(a => a.title)).toContain("VIDEO: Slovakia wins hockey match against Sweden");
    expect(JSON.stringify(r)).not.toContain("javascript:");
    expect(r.partial).toBe(false);
  });

  it("supports localized searches, categories, sorting and time filters", async () => {
    const recent = await searchNews({ q: "hockey", lang: "sk", sort: "newest", sinceHours: "1", limit: 1 });
    expect(recent.totalMatches).toBe(1);
    expect(recent.articles[0]!.title).toContain("Germany");
    const google = new URL(calls.find(c => c.includes("news.google.com"))!);
    expect(google.searchParams.get("ceid")).toBe("SK:sk");
    expect(google.searchParams.get("q")).toBe("hockey when:1h");

    const top = await searchNews({ category: "business" });
    const bbc = top.articles.find(a => a.publisher === "BBC News")!;
    expect(bbc.url).toBe("https://www.bbc.co.uk/news/one");
    expect(bbc.snippet).toBe("Regional update");
    expect(bbc.title).toBe("Bratislava & Ko&#269;ice: Štart".replace("&#269;", "č"));
    expect(calls).toContain("https://feeds.bbci.co.uk/news/business/rss.xml");

    const crypto = await searchNews({ category: "crypto" });
    expect(crypto.sources.map(s => s.name)).toEqual(["Decrypt", "Google News"]);
  });

  it("returns partial results and valid empty searches, but fails when all feeds are invalid", async () => {
    fail.add("www.bing.com");
    const partial = await searchNews({ q: "energy" });
    expect(partial.partial).toBe(true);
    expect(partial.sources).toContainEqual({ name: "Bing News", status: "unavailable", articles: 0 });
    clearPublicDataCache();
    newsMode = "empty";
    expect((await searchNews({ q: "nothing" })).articles).toEqual([]);
    clearPublicDataCache();
    newsMode = "invalid";
    await expect(searchNews({ q: "nothing" })).rejects.toThrow("News sources are temporarily unavailable");
  });

  it.each([
    { q: "" }, { q: "a" }, { q: 5 }, { q: "x".repeat(201) }, { q: "bad\u0000query" },
    { lang: "__proto__" }, { category: "constructor" }, { category: "unknown" },
    { limit: 0 }, { limit: 21 }, { sinceHours: 0 }, { sinceHours: 721 }, { sort: "random" },
  ])("rejects invalid news input %#", async input => {
    await expect(searchNews(input)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});
