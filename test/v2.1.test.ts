import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import app from "../src/index";
import type { Env, PaymentRequired } from "../src/types";
import { decodeBase64Json, encodeBase64Json } from "../src/x402";
import { scanDependencyVulns } from "../src/tools/dependencyVulns";
import { searchKnowledge } from "../src/tools/knowledgeSearch";

const origin = "https://x402-agent-utils.quantmesh.workers.dev";
const env: Env = {
  PAY_TO_ADDRESS: "0x1111111111111111111111111111111111111111",
  FACILITATOR_URL: "https://facilitator.payai.network",
  NETWORK: "eip155:8453",
};
const payment = encodeBase64Json({ x402Version: 2, payload: { signature: "0xmock" } });
let calls: { url: string; body: any }[];
let fail: Set<string>;
let settlements: number;

const atom = '<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/2612.00001v1</id><title>Networks &amp; Agents</title><summary>A &lt;short&gt; abstract.</summary><published>2026-12-01T00:00:00Z</published><author><name>Ada Lovelace</name></author></entry></feed>';

beforeEach(() => {
  calls = [];
  fail = new Set();
  settlements = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, body });
    if (url.endsWith("/verify")) return Response.json({ isValid: true, payer: env.PAY_TO_ADDRESS });
    if (url.endsWith("/settle")) {
      settlements++;
      return Response.json({ success: true, transaction: "0x123", network: "eip155:8453" });
    }
    for (const f of fail) if (url.includes(f)) return new Response("unavailable", { status: 503 });
    if (url === "https://api.osv.dev/v1/querybatch") {
      return Response.json({
        results: body.queries.map((q: any) =>
          q.package.name === "lodash" || q.package.name === "evil"
            ? { vulns: [{ id: q.package.name === "evil" ? "MAL-2026-1" : "GHSA-35jh-r3h4-6jhm" }] }
            : {}),
      });
    }
    if (url.startsWith("https://api.osv.dev/v1/vulns/")) {
      const id = url.split("/").pop();
      return Response.json({
        id,
        summary: "Test advisory",
        aliases: ["CVE-2021-23337"],
        database_specific: { severity: "HIGH" },
        affected: [
          { package: { name: "lodash", ecosystem: "npm" }, ranges: [{ events: [{ introduced: "0" }, { fixed: "4.17.21" }] }] },
          { package: { name: "other", ecosystem: "npm" }, ranges: [{ events: [{ fixed: "9.0.0" }] }] },
        ],
      });
    }
    if (url.includes(".wikipedia.org/")) {
      return Response.json({ batchcomplete: true, query: { pages: [
        { title: "Second", index: 2, extract: "Second text", fullurl: "https://sk.wikipedia.org/wiki/Second" },
        { title: "Cloudflare", index: 1, extract: "<b>Cloudflare</b> intro", fullurl: "https://en.wikipedia.org/wiki/Cloudflare" },
      ] } });
    }
    if (url.includes("hn.algolia.com/")) {
      return Response.json({ hits: [{ objectID: "123", title: "Cloudflare news", url: "javascript:alert(1)", points: 10, num_comments: 2, created_at: "2026-12-02T00:00:00Z" }] });
    }
    if (url.includes("export.arxiv.org/")) return new Response(atom);
    throw new Error("Unexpected fetch: " + url);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("v2.1.0 discovery and payments", () => {
  it("lists both new tools in all discovery documents", async () => {
    const endpoints = ["/health", "/openapi.json", "/.well-known/x402", "/", "/llms.txt", "/.well-known/agent.json"];
    for (const path of endpoints) {
      const res = await app.request(origin + path, {}, env);
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain("/api/dependency-vulns");
      expect(text).toContain("/api/knowledge-search");
    }
    const html = await (await app.request(origin + "/", { headers: { Accept: "text/html" } }, env)).text();
    expect(html).toContain("/api/dependency-vulns");
    expect(html).toContain("/api/knowledge-search");
    expect(html).toContain("https://www.x402scan.com/server/e495a399-5ff5-427c-aaf3-ae555a79ef55");
    const oa = await (await app.request(origin + "/openapi.json", {}, env)).json() as any;
    expect(oa.paths["/api/dependency-vulns"].get["x-payment-info"].price.amount).toBe("0.012");
    expect(oa.paths["/api/knowledge-search"].post["x-payment-info"].price.amount).toBe("0.005");
    const health = await (await app.request(origin + "/health", {}, env)).json() as any;
    expect(health.version).toBe("2.2.0");
    expect(health.endpoints).toHaveLength(40);
    const mcp = await (await app.request(origin + "/mcp", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }, env)).json() as any;
    expect(mcp.result.tools.map((t: any) => t.name)).toEqual(expect.arrayContaining(["scan_dependency_vulns", "search_knowledge"]));
  });

  it("requires correct x402 v2 payments on REST and MCP", async () => {
    for (const [path, amount] of [["/api/dependency-vulns", "12000"], ["/api/knowledge-search", "5000"]]) {
      for (const method of ["GET", "POST"]) {
        const res = await app.request(origin + path, { method }, env);
        expect(res.status).toBe(402);
        const data = decodeBase64Json<PaymentRequired>(res.headers.get("PAYMENT-REQUIRED")!);
        expect(data.x402Version).toBe(2);
        expect(data.accepts[0]).toMatchObject({ scheme: "exact", network: "eip155:8453", amount, payTo: env.PAY_TO_ADDRESS });
      }
    }
    for (const name of ["scan_dependency_vulns", "search_knowledge"]) {
      const res = await app.request(origin + "/mcp", {
        method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } }),
      }, env);
      expect(res.status).toBe(402);
    }
    expect(calls).toHaveLength(0);
  });

  it("settles successful REST and MCP calls but not invalid or failed ones", async () => {
    const paid = { "PAYMENT-SIGNATURE": payment, "Content-Type": "application/json" };
    const ok = await app.request(origin + "/api/dependency-vulns", {
      method: "POST", headers: paid, body: JSON.stringify({ packages: ["lodash@4.17.20", "@scope/pkg@1.0.0"] }),
    }, env);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    expect(settlements).toBe(1);

    const bad = await app.request(origin + "/api/knowledge-search?q=x", { headers: paid }, env);
    expect(bad.status).toBe(400);
    const badBody = await app.request(origin + "/api/dependency-vulns", { method: "POST", headers: paid, body: "[]" }, env);
    expect(badBody.status).toBe(400);
    fail.add("api.osv.dev");
    const upstream = await app.request(origin + "/api/dependency-vulns?package=lodash&version=4.17.20", { headers: paid }, env);
    expect(upstream.status).toBe(502);
    expect(settlements).toBe(1);

    for (const [name, args] of [
      ["search_knowledge", { q: "Cloudflare", limit: 1 }],
      ["scan_dependency_vulns", { package: "hono", version: "4.7.0" }],
    ] as const) {
      fail.clear();
      const res = await app.request(origin + "/mcp", {
        method: "POST", headers: paid,
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } }),
      }, env);
      expect(res.status).toBe(200);
      const data = await res.json() as any;
      expect(data.result.isError).toBe(false);
    }
    expect(settlements).toBe(3);
  });
});

describe("dependency vulnerability scanner", () => {
  it("returns advisories and package-specific fixes", async () => {
    const r = await scanDependencyVulns({ package: "lodash", version: "4.17.20" });
    expect(r.verdict).toBe("VULNERABILITIES_FOUND");
    expect(r.packages[0]!.vulnerabilities[0]).toMatchObject({
      id: "GHSA-35jh-r3h4-6jhm", severity: "HIGH", fixedVersions: ["4.17.21"], suggestedFix: "4.17.21",
    });
  });

  it("supports mixed ecosystems and deduplicates packages", async () => {
    const r = await scanDependencyVulns({ packages: [
      { name: "evil", version: "1.0.0", ecosystem: "pypi" },
      "@scope/pkg@1.2.3", "@scope/pkg@1.2.3",
    ] });
    expect(r.checkedPackages).toBe(2);
    expect(r.verdict).toBe("MALWARE_DETECTED");
    expect(calls[0]!.body.queries[0].package.ecosystem).toBe("PyPI");
    expect(calls[0]!.body.queries[1]).toEqual({ package: { name: "@scope/pkg", ecosystem: "npm" }, version: "1.2.3" });
    const clean = await scanDependencyVulns({ packages: "hono@4.7.0,zod@3.23.8" });
    expect(clean.verdict).toBe("NO_KNOWN_VULNERABILITIES");
  });

  it("retains advisory IDs when details are unavailable", async () => {
    fail.add("/vulns/");
    const r = await scanDependencyVulns({ package: "lodash", version: "4.17.20" });
    expect(r.detailsComplete).toBe(false);
    expect(r.packages[0]!.vulnerabilities[0]).toMatchObject({ id: "GHSA-35jh-r3h4-6jhm", detailsAvailable: false });
  });

  it.each([
    {}, { package: "lodash", version: "^4.0.0" }, { packages: [] },
    { packages: Array(21).fill("a@1.0.0") }, { packages: "lodash" },
    { package: "a", version: "1", ecosystem: "unknown" },
    { package: "a", version: "1", packages: ["b@1"] },
  ])("rejects invalid input %#", async (input) => {
    await expect(scanDependencyVulns(input)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});

describe("knowledge search", () => {
  it("aggregates and safely normalizes three sources", async () => {
    const r = await searchKnowledge({ q: "Cloudflare", limit: "1", lang: "sk", sort: "recent", sinceDays: 30 });
    expect(r.totalResults).toBe(3);
    expect(r.partial).toBe(false);
    expect(r.results[0]).toMatchObject({ source: "wikipedia", title: "Cloudflare" });
    expect(r.results[1]!.url).toBe("https://news.ycombinator.com/item?id=123");
    expect(r.results[2]).toMatchObject({ title: "Networks & Agents", snippet: "A <short> abstract.", authors: ["Ada Lovelace"], url: "https://arxiv.org/abs/2612.00001v1" });
    expect(calls.some(c => c.url.startsWith("https://sk.wikipedia.org/"))).toBe(true);
    expect(calls.some(c => c.url.includes("search_by_date") && c.url.includes("numericFilters"))).toBe(true);
  });

  it("returns partial results and fails when all sources fail", async () => {
    fail.add("export.arxiv.org");
    const r = await searchKnowledge({ q: "agents" });
    expect(r.partial).toBe(true);
    expect(r.sources.arxiv!.status).toBe("error");
    await expect(searchKnowledge({ q: "agents", sources: ["arxiv"] })).rejects.toThrow("All knowledge search sources failed");
  });

  it.each([
    {}, { q: "a" }, { q: "agents", limit: 6 }, { q: "agents", lang: "evil.com/" },
    { q: "agents", sources: "unknown" }, { q: "agents", sort: "bad" },
  ])("rejects invalid search input %#", async (input) => {
    await expect(searchKnowledge(input)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});
