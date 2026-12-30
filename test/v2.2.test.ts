import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import app from "../src/index";
import type { Env, PaymentRequired } from "../src/types";
import { decodeBase64Json, encodeBase64Json } from "../src/x402";
import { getWeather } from "../src/tools/weather";
import { convertCurrency } from "../src/tools/currencyConvert";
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

function forecast() {
  const start = Date.parse("2026-12-30T08:00:00Z");
  const timeseries: any[] = [];
  for (let h = 0; h <= 80; h = h < 12 ? h + 1 : h + 6) {
    timeseries.push({
      time: new Date(start + h * 3600_000).toISOString(),
      data: {
        instant: { details: {
          air_temperature: h < 4 ? -2 : 10,
          relative_humidity: 70,
          wind_speed: 5,
          wind_from_direction: 180,
          cloud_area_fraction: 50,
          air_pressure_at_sea_level: 1015,
        } },
        ...(h < 12 ? { next_1_hours: { summary: { symbol_code: "rain_day" }, details: { precipitation_amount: 1 } } } : {}),
        next_6_hours: { summary: { symbol_code: "cloudy" }, details: { precipitation_amount: 6 } },
      },
    });
  }
  return { properties: { meta: { updated_at: "2026-12-30T07:30:00Z" }, timeseries } };
}

const ecb = "<gesmes:Envelope><Cube><Cube time='2026-12-29'><Cube currency='USD' rate='1.25'/><Cube currency='GBP' rate='0.8'/></Cube></Cube></gesmes:Envelope>";

beforeEach(() => {
  clearPublicDataCache();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-30T08:30:00Z"));
  calls = [];
  fail = new Set();
  settlements = 0;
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
    if (u.hostname === "en.wikipedia.org") {
      const q = u.searchParams.get("gsrsearch") ?? "";
      if (q.includes("Unknownplace")) return Response.json({ batchcomplete: true });
      return Response.json({ query: { pages: [
        { title: "Košice International Airport", index: 1, description: "Airport serving Košice, Slovakia", coordinates: [{ lat: 48.66, lon: 21.24 }] },
        { title: "Košice", index: 2, description: "City in Slovakia", coordinates: [{ lat: 48.71666667, lon: 21.25, globe: "earth" }] },
      ] } });
    }
    if (u.hostname === "api.met.no") return Response.json(forecast(), { headers: { Expires: "Wed, 30 Dec 2026 09:30:00 GMT" } });
    if (u.hostname === "www.ecb.europa.eu") return new Response(ecb);
    if (u.hostname === "api.frankfurter.dev") {
      const date = u.pathname.endsWith("/latest") ? "2026-12-29" : "2026-12-24";
      return Response.json({ base: "EUR", date, rates: { USD: 1.2, GBP: 0.75 } });
    }
    if (u.hostname === "coins.llama.fi") {
      const ids = u.pathname.split("/").pop()!.split(",");
      const historical = u.pathname.includes("/historical/");
      const timestamp = historical ? Number(u.pathname.split("/")[3]) : Math.floor(Date.now() / 1000);
      const coins: Record<string, unknown> = {};
      for (const id of ids) {
        if (id === "coingecko:bitcoin") coins[id] = { price: historical ? 40000 : 50000, timestamp, confidence: 0.99 };
        if (id === "coingecko:usd-coin") coins[id] = { price: 0.999, timestamp, confidence: 0.99 };
        if (id === "coingecko:ethereum") coins[id] = { price: 2000, timestamp, confidence: 0.99 };
      }
      return Response.json({ coins });
    }
    throw new Error("Unexpected fetch: " + url);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("v2.2.0 discovery and payments", () => {
  it("lists new tools across discovery documents", async () => {
    for (const path of ["/health", "/openapi.json", "/.well-known/x402", "/", "/llms.txt", "/.well-known/agent.json"]) {
      const res = await app.request(origin + path, {}, env);
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain("/api/weather");
      expect(text).toContain("/api/currency-convert");
    }
    const html = await (await app.request(origin + "/", { headers: { Accept: "text/html" } }, env)).text();
    expect(html).toContain("/api/weather");
    expect(html).toContain("/api/currency-convert");
    const oa = await (await app.request(origin + "/openapi.json", {}, env)).json() as any;
    expect(oa.info.version).toBe("2.2.0");
    expect(oa.paths["/api/weather"].get["x-payment-info"].price.amount).toBe("0.003");
    expect(oa.paths["/api/currency-convert"].post["x-payment-info"].price.amount).toBe("0.002");
    const health = await (await app.request(origin + "/health", {}, env)).json() as any;
    expect(health.version).toBe("2.2.0");
    expect(health.endpoints).toHaveLength(40);
    const sitemap = await (await app.request(origin + "/sitemap.xml", {}, env)).text();
    expect(sitemap).toContain(origin);
    expect(sitemap).not.toContain("steeling.workers.dev");
  });

  it("requires x402 v2 payments for both REST methods and MCP", async () => {
    for (const [path, amount] of [["/api/weather", "3000"], ["/api/currency-convert", "2000"]]) {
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
    expect(list.result.tools).toHaveLength(39);
    for (const name of ["get_weather_forecast", "convert_currency"]) {
      expect(list.result.tools.map((t: any) => t.name)).toContain(name);
      const res = await app.request(origin + "/mcp", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: {} } }),
      }, env);
      expect(res.status).toBe(402);
    }
    expect(calls).toHaveLength(0);
  });

  it("settles successful REST and MCP calls only", async () => {
    const w = await app.request(origin + "/api/weather?city=Kosice", { headers: paid }, env);
    expect(w.status).toBe(200);
    expect(w.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    const c = await app.request(origin + "/api/currency-convert", {
      method: "POST", headers: paid, body: JSON.stringify({ amount: 10, from: "EUR", to: ["USD", "BTC"] }),
    }, env);
    expect(c.status).toBe(200);
    expect((await c.json() as any).conversions[0]).toEqual({ currency: "USD", rate: 1.25, amount: 12.5 });
    expect(settlements).toBe(2);

    for (const [name, args] of [
      ["get_weather_forecast", { latitude: 0, longitude: 0 }],
      ["convert_currency", { from: "USDC", to: "EUR", amount: 5 }],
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
    expect((await app.request(origin + "/api/weather?city=Unknownplace", { headers: paid }, env)).status).toBe(400);
    expect((await app.request(origin + "/api/currency-convert?from=XXX", { headers: paid }, env)).status).toBe(400);
    expect((await app.request(origin + "/api/weather", { method: "POST", headers: paid, body: "[]" }, env)).status).toBe(400);
    fail.add("api.met.no");
    fail.add("coins.llama.fi");
    expect((await app.request(origin + "/api/weather?latitude=1&longitude=2", { headers: paid }, env)).status).toBe(502);
    expect((await app.request(origin + "/api/currency-convert?from=BTC&to=USD", { headers: paid }, env)).status).toBe(502);
    const badMcp = await app.request(origin + "/mcp", {
      method: "POST", headers: paid,
      body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_weather_forecast", arguments: {} } }),
    }, env);
    expect((await badMcp.json() as any).error.code).toBe(-32602);
    expect(settlements).toBe(4);
  });
});

describe("weather forecast", () => {
  it("geocodes cities and aggregates non-overlapping precipitation", async () => {
    const r = await getWeather({ city: "Kosice, Slovakia", days: 2, hours: 2, timezone: "Europe/Bratislava" });
    expect(r.location.name).toBe("Košice");
    expect(calls.find(c => c.includes("api.met.no"))).toContain("lat=48.7166&lon=21.25");
    expect(r.current).toMatchObject({ temperature: -2, windSpeed: 18, condition: "rain", precipitationNextHour: 1 });
    expect(r.hourly).toHaveLength(2);
    // 12 hourly intervals plus one six-hour interval starting before local midnight.
    expect(r.daily[0]).toMatchObject({ date: "2026-12-30", temperatureMin: -2, temperatureMax: 10, precipitation: 18, precipitationCoverageHours: 18 });
    expect(r.daily[1]!.date).toBe("2026-12-31");
    expect(r.advisories.join(" ")).toContain("Freezing");
    expect(r.source.name).toBe("MET Norway");
  });

  it("supports imperial units and caches upstream responses", async () => {
    const r = await getWeather({ latitude: -33.123456, longitude: -0.00001, units: "imperial", days: 7, hours: 0 });
    expect(r.current.temperature).toBe(28.4);
    expect(r.current.windSpeed).toBe(11.2);
    expect(r.hourly).toEqual([]);
    expect(calls[0]).toContain("lat=-33.1234&lon=0");
    await getWeather({ latitude: -33.123456, longitude: 0 });
    expect(calls).toHaveLength(1);
    vi.setSystemTime(new Date("2026-12-30T09:31:00Z"));
    await getWeather({ latitude: -33.123456, longitude: 0 });
    expect(calls).toHaveLength(2);
  });

  it("does not return a mismatched country", async () => {
    await expect(getWeather({ city: "Kosice, France" })).rejects.toThrow("Location not found");
    expect(calls.some(c => c.includes("api.met.no"))).toBe(false);
  });

  it.each([
    {}, { latitude: 1 }, { longitude: 1 }, { latitude: 91, longitude: 0 },
    { latitude: "", longitude: 0 }, { latitude: true, longitude: 0 },
    { city: "London", latitude: 1, longitude: 2 }, { city: "https://localhost" },
    { city: "London", days: 8 }, { city: "London", hours: -1 },
    { city: "London", units: "kelvin" }, { city: "London", timezone: "Mars/Base" },
  ])("rejects invalid weather input %#", async input => {
    await expect(getWeather(input)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});

describe("currency conversion", () => {
  it("converts fiat and crypto currencies together", async () => {
    const r = await convertCurrency({ amount: "100", from: "eur", to: "USD,gbp,BTC,USD" });
    expect(r.conversions).toEqual([
      { currency: "USD", rate: 1.25, amount: 125 },
      { currency: "GBP", rate: 0.8, amount: 80 },
      { currency: "BTC", rate: 0.000025, amount: 0.0025 },
    ]);
    expect(r.sources).toHaveLength(2);
  });

  it("uses actual stablecoin prices and skips ECB for USD crypto conversions", async () => {
    const r = await convertCurrency({ amount: 100, from: "USDC", to: ["USD", "ETH"] });
    expect(r.conversions[0]!.amount).toBe(99.9);
    expect(r.conversions[1]!.amount).toBe(0.04995);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("coins.llama.fi");
  });

  it("returns historical rates and reports the previous published day", async () => {
    const r = await convertCurrency({ amount: 1, from: "BTC", to: "EUR", date: "2026-12-27" });
    expect(r.requestedDate).toBe("2026-12-27");
    expect(r.conversions[0]!.amount).toBeCloseTo(33333.33333, 4);
    expect(r.sources[0]!.date).toBe("2026-12-24");
  });

  it("falls back to Frankfurter and fails if both fiat sources fail", async () => {
    fail.add("www.ecb.europa.eu");
    const r = await convertCurrency({});
    expect(r).toMatchObject({ from: "EUR", amount: 1, conversions: [{ currency: "USD", rate: 1.2, amount: 1.2 }] });
    clearPublicDataCache();
    fail.add("api.frankfurter.dev");
    await expect(convertCurrency({})).rejects.toThrow();
  });

  it("handles identity conversion without upstream requests", async () => {
    const r = await convertCurrency({ amount: 0, from: "BTC", to: "BTC" });
    expect(r.conversions).toEqual([{ currency: "BTC", rate: 1, amount: 0 }]);
    expect(calls).toHaveLength(0);
  });

  it.each([
    { amount: -1 }, { amount: "" }, { amount: Infinity }, { amount: true },
    { amount: 1e13 }, { from: "XXX" }, { from: "__proto__" }, { to: [] },
    { to: "USD,,EUR" }, { to: Array(11).fill("USD") }, { to: 5 },
    { date: "2026-02-30" }, { date: "2027-01-01" }, { date: "1990-01-01" },
  ])("rejects invalid conversion input %#", async input => {
    await expect(convertCurrency(input)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});
