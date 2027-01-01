import { buildAgentCard, buildLandingHtml, buildLlmsTxt, buildOpenApi, buildRobotsTxt, buildSitemapXml, buildWellKnown, OPENAPI_VERSION } from "./discovery";
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./types";
import { PAID_ROUTES } from "./routesConfig";
import { NETWORK_ASSETS, x402Middleware } from "./x402";
import { SsrfError } from "./ssrf";
import { fetchUrlAsMarkdown } from "./tools/markdown";
import { fetchPageMeta } from "./tools/pageMeta";
import {
  validateEan,
  validateEmail,
  validateIban,
  validateJsonSchema,
} from "./tools/validate";
import { dnsLookup } from "./tools/dns";
import { auditMcpPackage } from "./tools/mcpAudit";
import { auditWebSecurity } from "./tools/webSecurity";
import { fetchAndExtractData } from "./tools/extractData";
import { peekBaseOnchain } from "./tools/basePeek";
import { analyzeTokenSafety } from "./tools/tokenSafety";
import { estimateGasQuote } from "./tools/gasQuote";
import {
  auditGithubRepo,
  GithubAuditInputError,
  GithubAuditNotFoundError,
  GithubAuditRateLimitError,
} from "./tools/githubAudit";
import { lintOpenApi, OpenApiLintInputError } from "./tools/openapiLint";
import { crawlSitemap, SitemapCrawlInputError } from "./tools/sitemapCrawl";
import { diffPages, PageDiffInputError } from "./tools/pageDiff";
import { parseRssFeed, RssDigestInputError } from "./tools/rssDigest";
import {
  decodeBaseTx,
  BaseTxDecodeInputError,
  BaseTxNotFoundError,
} from "./tools/baseTxDecode";
import { resolveEnsName, EnsResolveInputError } from "./tools/ensResolve";
import { inspectDomainIntel, DomainIntelInputError } from "./tools/domainIntel";
import { inspectJwt, JwtInspectInputError } from "./tools/jwtInspect";
import { explainCron, CronExplainInputError } from "./tools/cronExplain";
import { checkBaseBalances, BaseBalancesInputError } from "./tools/baseBalances";
import { probeHttpEndpoint, HttpProbeInputError } from "./tools/httpProbe";
import { auditEmailAuth, EmailAuthInputError } from "./tools/emailAuth";
import { auditAiReadiness, AiReadinessInputError } from "./tools/aiReadiness";
import { auditX402Endpoint, X402AuditInputError } from "./tools/x402Audit";
import { getChainTvl, ChainTvlInputError } from "./tools/chainTvl";
import { detectTechStack, TechStackInputError } from "./tools/techStack";
import { inspectBaseContract, ContractInfoInputError } from "./tools/contractInfo";
import { getDexQuote, DexQuoteInputError } from "./tools/dexQuote";
import { auditSslTls, SslAuditInputError } from "./tools/sslAudit";
import { lookupDomainRdap, WhoisRdapInputError } from "./tools/whoisRdap";
import {
  getGithubReleases,
  GithubReleasesInputError,
  GithubReleasesNotFoundError,
  GithubReleasesRateLimitError,
} from "./tools/githubReleases";
import { runFullSiteAudit, FullSiteAuditInputError } from "./tools/fullSiteAudit";
import { runWalletForensics, WalletForensicsInputError } from "./tools/walletForensics";
import { runDeepRepoAudit, DeepRepoAuditInputError } from "./tools/deepRepoAudit";
import { scanDependencyVulns, DependencyVulnsInputError } from "./tools/dependencyVulns";
import { searchKnowledge, KnowledgeSearchInputError } from "./tools/knowledgeSearch";
import { getWeather, WeatherInputError } from "./tools/weather";
import { convertCurrency, CurrencyConvertInputError } from "./tools/currencyConvert";
import { analyzeCrypto, CryptoAnalysisInputError } from "./tools/cryptoAnalysis";
import { searchNews, NewsSearchInputError } from "./tools/newsSearch";
import { searchPredictionMarkets, PredictionMarketsInputError } from "./tools/predictionMarkets";
import { getCryptoBriefing, CryptoBriefingInputError } from "./tools/cryptoBriefing";
import { handleMcpRequest } from "./mcp";

const app = new Hono<{ Bindings: Env }>();

app.use(
  "*",
  cors({
    origin: "*",
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "PAYMENT-SIGNATURE", "Authorization"],
    exposeHeaders: ["PAYMENT-REQUIRED", "PAYMENT-RESPONSE"],
  })
);

function getOverview(env: Env) {
  const network = env.NETWORK || "eip155:8453";
  const asset = (NETWORK_ASSETS[network] ?? NETWORK_ASSETS["eip155:8453"]).asset;
  return {
    service: env.SERVICE_NAME || "Agent Utils x402 API",
    protocol: "x402 v2",
    network,
    asset,
    currency: "USDC",
    facilitator: env.FACILITATOR_URL,
    payTo: env.PAY_TO_ADDRESS,
    llmsTxt: "/llms.txt",
    robotsTxt: "/robots.txt",
    openApi: "/openapi.json",
    wellKnownX402: "/.well-known/x402",
    agentCard: "/.well-known/agent.json",
    endpoints: [
      {
        path: "/api/md",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.md.priceUsd,
        description: PAID_ROUTES.md.description,
      },
      {
        path: "/api/page-meta",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.pageMeta.priceUsd,
        description: PAID_ROUTES.pageMeta.description,
      },
      {
        path: "/api/validate",
        methods: ["POST"],
        price: PAID_ROUTES.validate.priceUsd,
        description: PAID_ROUTES.validate.description,
      },
      {
        path: "/api/dns",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.dns.priceUsd,
        description: PAID_ROUTES.dns.description,
      },
      {
        path: "/api/mcp-audit",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.mcpAudit.priceUsd,
        description: PAID_ROUTES.mcpAudit.description,
      },
      {
        path: "/api/web-security",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.webSecurity.priceUsd,
        description: PAID_ROUTES.webSecurity.description,
      },
      {
        path: "/api/extract-data",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.extractData.priceUsd,
        description: PAID_ROUTES.extractData.description,
      },
      {
        path: "/api/base-peek",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.basePeek.priceUsd,
        description: PAID_ROUTES.basePeek.description,
      },
      {
        path: "/api/token-safety",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.tokenSafety.priceUsd,
        description: PAID_ROUTES.tokenSafety.description,
      },
      {
        path: "/api/gas-quote",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.gasQuote.priceUsd,
        description: PAID_ROUTES.gasQuote.description,
      },
      {
        path: "/api/github-audit",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.githubAudit.priceUsd,
        description: PAID_ROUTES.githubAudit.description,
      },
      {
        path: "/api/openapi-lint",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.openapiLint.priceUsd,
        description: PAID_ROUTES.openapiLint.description,
      },
      {
        path: "/api/sitemap-crawl",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.sitemapCrawl.priceUsd,
        description: PAID_ROUTES.sitemapCrawl.description,
      },
      {
        path: "/api/page-diff",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.pageDiff.priceUsd,
        description: PAID_ROUTES.pageDiff.description,
      },
      {
        path: "/api/rss-digest",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.rssDigest.priceUsd,
        description: PAID_ROUTES.rssDigest.description,
      },
      {
        path: "/api/base-tx-decode",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.baseTxDecode.priceUsd,
        description: PAID_ROUTES.baseTxDecode.description,
      },
      {
        path: "/api/ens-resolve",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.ensResolve.priceUsd,
        description: PAID_ROUTES.ensResolve.description,
      },
      {
        path: "/api/domain-intel",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.domainIntel.priceUsd,
        description: PAID_ROUTES.domainIntel.description,
      },
      {
        path: "/api/jwt-inspect",
        methods: ["POST"],
        price: PAID_ROUTES.jwtInspect.priceUsd,
        description: PAID_ROUTES.jwtInspect.description,
      },
      {
        path: "/api/cron-explain",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.cronExplain.priceUsd,
        description: PAID_ROUTES.cronExplain.description,
      },
      {
        path: "/api/base-balances",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.baseBalances.priceUsd,
        description: PAID_ROUTES.baseBalances.description,
      },
      {
        path: "/api/http-probe",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.httpProbe.priceUsd,
        description: PAID_ROUTES.httpProbe.description,
      },
      {
        path: "/api/email-auth",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.emailAuth.priceUsd,
        description: PAID_ROUTES.emailAuth.description,
      },
      {
        path: "/api/ai-readiness",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.aiReadiness.priceUsd,
        description: PAID_ROUTES.aiReadiness.description,
      },
      {
        path: "/api/x402-audit",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.x402Audit.priceUsd,
        description: PAID_ROUTES.x402Audit.description,
      },
      {
        path: "/api/chain-tvl",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.chainTvl.priceUsd,
        description: PAID_ROUTES.chainTvl.description,
      },
      {
        path: "/api/tech-stack",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.techStack.priceUsd,
        description: PAID_ROUTES.techStack.description,
      },
      {
        path: "/api/contract-info",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.contractInfo.priceUsd,
        description: PAID_ROUTES.contractInfo.description,
      },
      {
        path: "/api/dex-quote",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.dexQuote.priceUsd,
        description: PAID_ROUTES.dexQuote.description,
      },
      {
        path: "/api/ssl-audit",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.sslAudit.priceUsd,
        description: PAID_ROUTES.sslAudit.description,
      },
      {
        path: "/api/whois-rdap",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.whoisRdap.priceUsd,
        description: PAID_ROUTES.whoisRdap.description,
      },
      {
        path: "/api/github-releases",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.githubReleases.priceUsd,
        description: PAID_ROUTES.githubReleases.description,
      },
      {
        path: "/api/full-site-audit",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.fullSiteAudit.priceUsd,
        description: PAID_ROUTES.fullSiteAudit.description,
      },
      {
        path: "/api/wallet-forensics",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.walletForensics.priceUsd,
        description: PAID_ROUTES.walletForensics.description,
      },
      {
        path: "/api/deep-repo-audit",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.deepRepoAudit.priceUsd,
        description: PAID_ROUTES.deepRepoAudit.description,
      },
      {
        path: "/api/dependency-vulns",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.dependencyVulns.priceUsd,
        description: PAID_ROUTES.dependencyVulns.description,
      },
      {
        path: "/api/knowledge-search",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.knowledgeSearch.priceUsd,
        description: PAID_ROUTES.knowledgeSearch.description,
      },
      {
        path: "/api/weather",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.weather.priceUsd,
        description: PAID_ROUTES.weather.description,
      },
      {
        path: "/api/currency-convert",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.currencyConvert.priceUsd,
        description: PAID_ROUTES.currencyConvert.description,
      },
      {
        path: "/api/crypto-analysis",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.cryptoAnalysis.priceUsd,
        description: PAID_ROUTES.cryptoAnalysis.description,
      },
      {
        path: "/api/news-search",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.newsSearch.priceUsd,
        description: PAID_ROUTES.newsSearch.description,
      },
      {
        path: "/api/prediction-markets",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.predictionMarkets.priceUsd,
        description: PAID_ROUTES.predictionMarkets.description,
      },
      {
        path: "/api/crypto-briefing",
        methods: ["GET", "POST"],
        price: PAID_ROUTES.cryptoBriefing.priceUsd,
        description: PAID_ROUTES.cryptoBriefing.description,
      },
      {
        path: "/mcp",
        methods: ["POST"],
        price: "tools/list free; tools/call $0.002-$0.15",
        description: "Streamable HTTP MCP server (JSON-RPC 2.0) exposing all 43 tools.",
      },
    ],
    usage: {
      step1: "Call any paid endpoint without payment headers to receive HTTP 402 + base64 PAYMENT-REQUIRED header (x402 v2).",
      step2: "Sign an EIP-3009 USDC authorization on Base (eip155:8453) and retry with PAYMENT-SIGNATURE header.",
      step3: "Receive JSON data + base64 PAYMENT-RESPONSE settlement receipt.",
    },
  };
}

app.get("/openapi.json", (c) => c.json(buildOpenApi(new URL(c.req.url).origin)));
// --- Glama Hosted Connector ownership verification (free, public) ---
const GLAMA_CONNECTOR_VERIFICATION = {
  $schema: "https://glama.ai/mcp/schemas/connector.json",
  claim: "glama_claim_OQ6cANqfk4F_wFslk40FqZnDb_D2od48",
};
app.get("/.well-known/glama.json", (c) => c.json(GLAMA_CONNECTOR_VERIFICATION));
app.get("/mcp/.well-known/glama.json", (c) => c.json(GLAMA_CONNECTOR_VERIFICATION));

app.get("/.well-known/x402", (c) => c.json(buildWellKnown(new URL(c.req.url).origin)));
app.get("/.well-known/agent.json", (c) => c.json(buildAgentCard(new URL(c.req.url).origin, c.env.PAY_TO_ADDRESS)));
app.get("/llms.txt", (c) =>
  c.text(buildLlmsTxt(new URL(c.req.url).origin, c.env.PAY_TO_ADDRESS), 200, {
    "Content-Type": "text/plain; charset=utf-8",
  })
);
app.get("/robots.txt", (c) =>
  c.text(buildRobotsTxt(new URL(c.req.url).origin), 200, {
    "Content-Type": "text/plain; charset=utf-8",
  })
);
app.get("/sitemap.xml", (c) =>
  c.text(buildSitemapXml(new URL(c.req.url).origin), 200, {
    "Content-Type": "application/xml; charset=utf-8",
  })
);

// Free overview endpoint (JSON by default, sleek dark-mode-ready HTML for browsers)
app.get("/", (c) => {
  const overview = getOverview(c.env);
  const accept = c.req.header("Accept") || "";
  const format = c.req.query("format");
  if (format !== "json" && accept.includes("text/html")) {
    const origin = new URL(c.req.url).origin;
    const html = buildLandingHtml(origin, overview.service, overview.network, overview.payTo);
    return c.html(html);
  }
  return c.json(overview);
});

// Free healthcheck endpoint
app.get("/health", (c) => {
  return c.json({
    status: "ok",
    version: OPENAPI_VERSION,
    network: c.env.NETWORK || "eip155:8453",
    facilitator: c.env.FACILITATOR_URL,
    endpoints: [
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
      "/api/rss-digest",
      "/api/base-tx-decode",
      "/api/ens-resolve",
      "/api/domain-intel",
      "/api/jwt-inspect",
      "/api/cron-explain",
      "/api/base-balances",
      "/api/http-probe",
      "/api/email-auth",
      "/api/ai-readiness",
      "/api/x402-audit",
      "/api/chain-tvl",
      "/api/tech-stack",
      "/api/contract-info",
      "/api/dex-quote",
      "/api/ssl-audit",
      "/api/whois-rdap",
      "/api/github-releases",
      "/api/full-site-audit",
      "/api/wallet-forensics",
      "/api/deep-repo-audit",
      "/api/dependency-vulns",
      "/api/knowledge-search",
      "/api/weather",
      "/api/currency-convert",
      "/api/crypto-analysis",
      "/api/news-search",
      "/api/prediction-markets",
      "/api/crypto-briefing",
      "/mcp",
    ],
  });
});

// --- Paid Endpoint 1: HTML -> Markdown ($0.003) ---
app.use("/api/md", x402Middleware(PAID_ROUTES.md));

app.on(["GET", "POST"], "/api/md", async (c) => {
  try {
    let url = c.req.query("url");
    let maxChars = c.req.query("maxChars") ? Number(c.req.query("maxChars")) : 50_000;

    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.url === "string") url = body.url;
      if (typeof body.maxChars === "number") maxChars = body.maxChars;
    }

    if (!url) {
      return c.json({ error: 'Missing required parameter "url"' }, 400);
    }

    const result = await fetchUrlAsMarkdown(url, Number.isFinite(maxChars) ? maxChars : 50_000);
    return c.json(result);
  } catch (err) {
    if (err instanceof SsrfError) {
      return c.json({ error: err.message, code: "SSRF_BLOCKED" }, 400);
    }
    const msg = err instanceof Error ? err.message : "Failed to convert URL to Markdown";
    return c.json({ error: msg }, 502);
  }
});

// --- Paid Endpoint 2: Page Metadata ($0.002) ---
app.use("/api/page-meta", x402Middleware(PAID_ROUTES.pageMeta));

app.on(["GET", "POST"], "/api/page-meta", async (c) => {
  try {
    let url = c.req.query("url");
    let maxLinks = c.req.query("maxLinks") ? Number(c.req.query("maxLinks")) : 50;

    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.url === "string") url = body.url;
      if (typeof body.maxLinks === "number") maxLinks = body.maxLinks;
    }

    if (!url) {
      return c.json({ error: 'Missing required parameter "url"' }, 400);
    }

    const result = await fetchPageMeta(url, Number.isFinite(maxLinks) ? maxLinks : 50);
    return c.json(result);
  } catch (err) {
    if (err instanceof SsrfError) {
      return c.json({ error: err.message, code: "SSRF_BLOCKED" }, 400);
    }
    const msg = err instanceof Error ? err.message : "Failed to extract page metadata";
    return c.json({ error: msg }, 502);
  }
});

// --- Paid Endpoint 3: Deterministic Validator ($0.002) ---
app.use("/api/validate", x402Middleware(PAID_ROUTES.validate));

app.post("/api/validate", async (c) => {
  try {
    const body = (await c.req.json()) as Record<string, unknown>;
    const type = body.type;

    if (type === "iban") {
      if (typeof body.value !== "string") {
        return c.json({ error: 'Parameter "value" must be a string for iban' }, 400);
      }
      return c.json(validateIban(body.value));
    }

    if (type === "ean") {
      if (typeof body.value !== "string" && typeof body.value !== "number") {
        return c.json({ error: 'Parameter "value" must be a string or number for ean' }, 400);
      }
      return c.json(validateEan(String(body.value)));
    }

    if (type === "email") {
      if (typeof body.value !== "string") {
        return c.json({ error: 'Parameter "value" must be a string for email' }, 400);
      }
      return c.json(await validateEmail(body.value, Boolean(body.checkMx)));
    }

    if (type === "json_schema") {
      if (!("value" in body) || !body.schema) {
        return c.json({ error: 'Both "value" and "schema" are required for json_schema' }, 400);
      }
      return c.json(validateJsonSchema(body.value, body.schema));
    }

    return c.json(
      {
        error: `Unsupported validation type "${String(type)}". Allowed: iban, ean, email, json_schema`,
      },
      400
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid validation request";
    return c.json({ error: msg }, 400);
  }
});

// --- Paid Endpoint 4: DNS + SPF/DMARC Lookup ($0.002) ---
app.use("/api/dns", x402Middleware(PAID_ROUTES.dns));

app.on(["GET", "POST"], "/api/dns", async (c) => {
  try {
    let domain = c.req.query("domain");
    let types: string[] | undefined = c.req.query("types")
      ? c.req.query("types")!.split(",")
      : undefined;
    let checkEmailAuth =
      c.req.query("checkEmailAuth") !== undefined
        ? c.req.query("checkEmailAuth") !== "false"
        : true;

    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.domain === "string") domain = body.domain;
      if (Array.isArray(body.types)) types = body.types.map(String);
      if (typeof body.checkEmailAuth === "boolean") checkEmailAuth = body.checkEmailAuth;
    }

    if (!domain) {
      return c.json({ error: 'Missing required parameter "domain"' }, 400);
    }

    const result = await dnsLookup(domain, types, checkEmailAuth);
    return c.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "DNS lookup failed";
    return c.json({ error: msg }, 400);
  }
});

// --- Paid Endpoint 5: npm / MCP Package Security Audit ($0.015) ---
app.use("/api/mcp-audit", x402Middleware(PAID_ROUTES.mcpAudit));

app.on(["GET", "POST"], "/api/mcp-audit", async (c) => {
  try {
    let pkg = c.req.query("package");
    let version = c.req.query("version");

    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.package === "string") pkg = body.package;
      if (typeof body.version === "string") version = body.version;
    }

    if (!pkg) {
      return c.json({ error: 'Missing required parameter "package"' }, 400);
    }

    const result = await auditMcpPackage(pkg, version);
    return c.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Package audit failed";
    const status = msg.startsWith("Invalid npm") ? 400 : msg.includes("not found") ? 404 : 502;
    return c.json({ error: msg }, status);
  }
});

// --- Paid Endpoint 6: Web Security Posture Audit ($0.008) ---
app.use("/api/web-security", x402Middleware(PAID_ROUTES.webSecurity));

app.on(["GET", "POST"], "/api/web-security", async (c) => {
  try {
    let url = c.req.query("url");

    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.url === "string") url = body.url;
    }

    if (!url) {
      return c.json({ error: 'Missing required parameter "url"' }, 400);
    }

    const result = await auditWebSecurity(url);
    return c.json(result);
  } catch (err) {
    if (err instanceof SsrfError) {
      return c.json({ error: err.message, code: "SSRF_BLOCKED" }, 400);
    }
    const msg = err instanceof Error ? err.message : "Web security audit failed";
    return c.json({ error: msg }, 502);
  }
});

// --- Paid Endpoint 7: Structured Data Extraction ($0.005) ---
app.use("/api/extract-data", x402Middleware(PAID_ROUTES.extractData));

app.on(["GET", "POST"], "/api/extract-data", async (c) => {
  try {
    let url = c.req.query("url");

    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.url === "string") url = body.url;
    }

    if (!url) {
      return c.json({ error: 'Missing required parameter "url"' }, 400);
    }

    const result = await fetchAndExtractData(url);
    return c.json(result);
  } catch (err) {
    if (err instanceof SsrfError) {
      return c.json({ error: err.message, code: "SSRF_BLOCKED" }, 400);
    }
    const msg = err instanceof Error ? err.message : "Structured data extraction failed";
    return c.json({ error: msg }, 502);
  }
});

// --- Paid Endpoint 8: Base On-Chain Peek ($0.005) ---
app.use("/api/base-peek", x402Middleware(PAID_ROUTES.basePeek));

app.on(["GET", "POST"], "/api/base-peek", async (c) => {
  try {
    let address = c.req.query("address");
    let tx = c.req.query("tx");

    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.address === "string") address = body.address;
      if (typeof body.tx === "string") tx = body.tx;
    }

    const result = await peekBaseOnchain({ address, tx });
    return c.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Base on-chain lookup failed";
    const isInputErr =
      msg.startsWith("Provide either") ||
      msg.startsWith("Missing required") ||
      msg.startsWith("Invalid Base");
    return c.json({ error: msg }, isInputErr ? 400 : 502);
  }
});

// --- Paid Endpoint 9: Token Safety & Rug-Check Analyzer ($0.015) ---
app.use("/api/token-safety", x402Middleware(PAID_ROUTES.tokenSafety));

app.on(["GET", "POST"], "/api/token-safety", async (c) => {
  try {
    let address = c.req.query("address");
    let chain: string | number | undefined =
      c.req.query("chain") ?? c.req.query("chainId");

    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.address === "string") address = body.address;
      if (typeof body.chain === "string" || typeof body.chain === "number") {
        chain = body.chain;
      } else if (typeof body.chainId === "string" || typeof body.chainId === "number") {
        chain = body.chainId;
      }
    }

    if (!address) {
      return c.json({ error: 'Missing required parameter "address"' }, 400);
    }

    const result = await analyzeTokenSafety({ address, chain });
    return c.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Token safety analysis failed";
    const isInputErr =
      msg.startsWith("Invalid EVM") || msg.startsWith("Unsupported chain");
    return c.json({ error: msg }, isInputErr ? 400 : 502);
  }
});

// --- Paid Endpoint 10: Multi-Chain EVM Gas & Tx Cost Estimator ($0.005) ---
app.use("/api/gas-quote", x402Middleware(PAID_ROUTES.gasQuote));

app.on(["GET", "POST"], "/api/gas-quote", async (c) => {
  try {
    let chain = c.req.query("chain");
    const rawGasLimit = c.req.query("gasLimit");
    let gasLimit = rawGasLimit !== undefined ? Number(rawGasLimit) : undefined;

    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.chain === "string") chain = body.chain;
      if (typeof body.gasLimit === "number") gasLimit = body.gasLimit;
      else if (typeof body.gasLimit === "string" && body.gasLimit.trim() !== "") {
        gasLimit = Number(body.gasLimit);
      }
    }

    const result = await estimateGasQuote({ chain, gasLimit });
    return c.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gas quote estimation failed";
    const isInputErr =
      msg.startsWith("Unsupported chain") || msg.startsWith('Invalid "gasLimit"');
    return c.json({ error: msg }, isInputErr ? 400 : 502);
  }
});


// --- Paid Endpoint 11: GitHub Repository Health & Governance Audit ($0.010) ---
app.use("/api/github-audit", x402Middleware(PAID_ROUTES.githubAudit));

app.on(["GET", "POST"], "/api/github-audit", async (c) => {
  try {
    let repo = c.req.query("repo") || "";
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.repo === "string") repo = body.repo;
    }
    if (!repo.trim()) {
      return c.json({ error: 'Missing required parameter "repo"' }, 400);
    }
    const result = await auditGithubRepo({ repo });
    return c.json(result);
  } catch (err) {
    if (err instanceof GithubAuditInputError) {
      return c.json({ error: err.message }, 400);
    }
    if (err instanceof GithubAuditNotFoundError) {
      return c.json({ error: err.message }, 404);
    }
    if (err instanceof GithubAuditRateLimitError) {
      return c.json({ error: err.message }, 503);
    }
    return c.json(
      { error: err instanceof Error ? err.message : "GitHub audit failed" },
      502
    );
  }
});

// --- Paid Endpoint 12: OpenAPI 3.x & x402 Agent-Readiness Linter ($0.005) ---
app.use("/api/openapi-lint", x402Middleware(PAID_ROUTES.openapiLint));

app.on(["GET", "POST"], "/api/openapi-lint", async (c) => {
  try {
    let url = c.req.query("url");
    let spec: unknown = undefined;
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body) {
        return c.json({ error: "Invalid JSON request body" }, 400);
      }
      if (typeof body.url === "string") url = body.url;
      if (body.spec !== undefined) spec = body.spec;
    }
    if (!url && spec === undefined) {
      return c.json({ error: 'Provide either "url" or "spec"' }, 400);
    }
    const result = await lintOpenApi({ url, spec });
    return c.json(result);
  } catch (err) {
    if (err instanceof SsrfError || err instanceof OpenApiLintInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json(
      { error: err instanceof Error ? err.message : "OpenAPI lint failed" },
      502
    );
  }
});

// --- Paid Endpoint 13: Robots.txt & Sitemap Crawler ($0.005) ---
app.use("/api/sitemap-crawl", x402Middleware(PAID_ROUTES.sitemapCrawl));

app.on(["GET", "POST"], "/api/sitemap-crawl", async (c) => {
  try {
    let url = c.req.query("url") || "";
    const rawMax = c.req.query("maxUrls");
    let maxUrls = rawMax !== undefined ? Number(rawMax) : undefined;
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.url === "string") url = body.url;
      if (typeof body.maxUrls === "number") maxUrls = body.maxUrls;
      else if (typeof body.maxUrls === "string" && body.maxUrls.trim() !== "") {
        maxUrls = Number(body.maxUrls);
      }
    }
    if (!url.trim()) {
      return c.json({ error: 'Missing required parameter "url"' }, 400);
    }
    const result = await crawlSitemap({ url, maxUrls });
    return c.json(result);
  } catch (err) {
    if (err instanceof SsrfError || err instanceof SitemapCrawlInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json(
      { error: err instanceof Error ? err.message : "Sitemap crawl failed" },
      502
    );
  }
});

// --- Paid Endpoint 14: Fast Page & Text Diff ($0.005) ---
app.use("/api/page-diff", x402Middleware(PAID_ROUTES.pageDiff));

app.on(["GET", "POST"], "/api/page-diff", async (c) => {
  try {
    let before: string | undefined;
    let after: string | undefined;
    let urlA = c.req.query("urlA");
    let urlB = c.req.query("urlB");
    const rawMax = c.req.query("maxDiffLines");
    let maxDiffLines = rawMax !== undefined ? Number(rawMax) : undefined;
    let ignoreWhitespace = c.req.query("ignoreWhitespace") === "true";

    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.before === "string") before = body.before;
      if (typeof body.after === "string") after = body.after;
      if (typeof body.urlA === "string") urlA = body.urlA;
      if (typeof body.urlB === "string") urlB = body.urlB;
      if (typeof body.maxDiffLines === "number") maxDiffLines = body.maxDiffLines;
      if (typeof body.ignoreWhitespace === "boolean") ignoreWhitespace = body.ignoreWhitespace;
    }

    const result = await diffPages({
      before,
      after,
      urlA,
      urlB,
      maxDiffLines,
      ignoreWhitespace,
    });
    return c.json(result);
  } catch (err) {
    if (err instanceof SsrfError || err instanceof PageDiffInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json(
      { error: err instanceof Error ? err.message : "Page diff failed" },
      502
    );
  }
});


// --- Paid Endpoint 15: RSS & Atom Feed Digest ($0.003) ---
app.use("/api/rss-digest", x402Middleware(PAID_ROUTES.rssDigest));

app.on(["GET", "POST"], "/api/rss-digest", async (c) => {
  try {
    let url = c.req.query("url") || "";
    const rawLimit = c.req.query("limit");
    let limit = rawLimit !== undefined ? Number(rawLimit) : undefined;
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.url === "string") url = body.url;
      if (typeof body.limit === "number") limit = body.limit;
      else if (typeof body.limit === "string" && body.limit.trim() !== "") limit = Number(body.limit);
    }
    if (!url.trim()) {
      return c.json({ error: 'Missing required parameter "url"' }, 400);
    }
    const result = await parseRssFeed({ url, limit });
    return c.json(result);
  } catch (err) {
    if (err instanceof SsrfError || err instanceof RssDigestInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "RSS digest failed" }, 502);
  }
});

// --- Paid Endpoint 16: Base Mainnet Transaction Decoder ($0.005) ---
app.use("/api/base-tx-decode", x402Middleware(PAID_ROUTES.baseTxDecode));

app.on(["GET", "POST"], "/api/base-tx-decode", async (c) => {
  try {
    let txHash = c.req.query("txHash") || "";
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.txHash === "string") txHash = body.txHash;
    }
    if (!txHash.trim()) {
      return c.json({ error: 'Missing required parameter "txHash"' }, 400);
    }
    const result = await decodeBaseTx({ txHash });
    return c.json(result);
  } catch (err) {
    if (err instanceof BaseTxDecodeInputError) {
      return c.json({ error: err.message }, 400);
    }
    if (err instanceof BaseTxNotFoundError) {
      return c.json({ error: err.message }, 404);
    }
    return c.json({ error: err instanceof Error ? err.message : "Base tx decode failed" }, 502);
  }
});

// --- Paid Endpoint 17: ENS & Basenames Resolver ($0.003) ---
app.use("/api/ens-resolve", x402Middleware(PAID_ROUTES.ensResolve));

app.on(["GET", "POST"], "/api/ens-resolve", async (c) => {
  try {
    let query = c.req.query("query") || "";
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.query === "string") query = body.query;
    }
    if (!query.trim()) {
      return c.json({ error: 'Missing required parameter "query"' }, 400);
    }
    const result = await resolveEnsName({ query });
    return c.json(result);
  } catch (err) {
    if (err instanceof EnsResolveInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "ENS resolution failed" }, 502);
  }
});

// --- Paid Endpoint 18: Domain Intelligence & RDAP ($0.008) ---
app.use("/api/domain-intel", x402Middleware(PAID_ROUTES.domainIntel));

app.on(["GET", "POST"], "/api/domain-intel", async (c) => {
  try {
    let domain = c.req.query("domain") || "";
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.domain === "string") domain = body.domain;
    }
    if (!domain.trim()) {
      return c.json({ error: 'Missing required parameter "domain"' }, 400);
    }
    const result = await inspectDomainIntel({ domain });
    return c.json(result);
  } catch (err) {
    if (err instanceof DomainIntelInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Domain intel failed" }, 502);
  }
});

// --- Paid Endpoint 19: JWT Security Inspector ($0.002, POST only) ---
app.use("/api/jwt-inspect", x402Middleware(PAID_ROUTES.jwtInspect));

app.post("/api/jwt-inspect", async (c) => {
  try {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.token !== "string") {
      return c.json({ error: 'Missing required JSON field "token"' }, 400);
    }
    const result = inspectJwt({ token: body.token });
    return c.json(result);
  } catch (err) {
    if (err instanceof JwtInspectInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "JWT inspection failed" }, 502);
  }
});

// --- Paid Endpoint 20: Cron Expression Explainer ($0.002) ---
app.use("/api/cron-explain", x402Middleware(PAID_ROUTES.cronExplain));

app.on(["GET", "POST"], "/api/cron-explain", async (c) => {
  try {
    let expression = c.req.query("expression") || "";
    const rawCount = c.req.query("count");
    let count = rawCount !== undefined ? Number(rawCount) : undefined;
    let from = c.req.query("from") || undefined;
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.expression === "string") expression = body.expression;
      if (typeof body.count === "number") count = body.count;
      else if (typeof body.count === "string" && body.count.trim() !== "") count = Number(body.count);
      if (typeof body.from === "string") from = body.from;
    }
    if (!expression.trim()) {
      return c.json({ error: 'Missing required parameter "expression"' }, 400);
    }
    const result = explainCron({ expression, count, from });
    return c.json(result);
  } catch (err) {
    if (err instanceof CronExplainInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Cron explanation failed" }, 502);
  }
});

// --- Paid Endpoint 21: Base Mainnet Portfolio Balances ($0.004) ---
app.use("/api/base-balances", x402Middleware(PAID_ROUTES.baseBalances));

app.on(["GET", "POST"], "/api/base-balances", async (c) => {
  try {
    let address = c.req.query("address") || "";
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.address === "string") address = body.address;
    }
    if (!address.trim()) {
      return c.json({ error: 'Missing required parameter "address"' }, 400);
    }
    const result = await checkBaseBalances({ address });
    return c.json(result);
  } catch (err) {
    if (err instanceof BaseBalancesInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Base balances check failed" }, 502);
  }
});

// --- Paid Endpoint 22: HTTP Endpoint Probe ($0.003) ---
app.use("/api/http-probe", x402Middleware(PAID_ROUTES.httpProbe));

app.on(["GET", "POST"], "/api/http-probe", async (c) => {
  try {
    let url = c.req.query("url") || "";
    let method = c.req.query("method") || undefined;
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.url === "string") url = body.url;
      if (typeof body.method === "string") method = body.method;
    }
    if (!url.trim()) {
      return c.json({ error: 'Missing required parameter "url"' }, 400);
    }
    const result = await probeHttpEndpoint({ url, method });
    return c.json(result);
  } catch (err) {
    if (err instanceof SsrfError || err instanceof HttpProbeInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "HTTP probe failed" }, 502);
  }
});

// --- Paid Endpoint 23: Email Authentication & Deliverability Audit ($0.010) ---
app.use("/api/email-auth", x402Middleware(PAID_ROUTES.emailAuth));

app.on(["GET", "POST"], "/api/email-auth", async (c) => {
  try {
    let domain = c.req.query("domain") || "";
    const rawSelectors = c.req.query("selectors");
    let selectors: string[] | undefined = rawSelectors
      ? rawSelectors.split(",").map((s) => s.trim()).filter(Boolean)
      : undefined;
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.domain === "string") domain = body.domain;
      if (Array.isArray(body.selectors)) {
        selectors = body.selectors.filter((s): s is string => typeof s === "string");
      } else if (typeof body.selectors === "string") {
        selectors = body.selectors.split(",").map((s) => s.trim()).filter(Boolean);
      }
    }
    if (!domain.trim()) {
      return c.json({ error: 'Missing required parameter "domain"' }, 400);
    }
    const result = await auditEmailAuth({ domain, selectors });
    return c.json(result);
  } catch (err) {
    if (err instanceof EmailAuthInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Email auth audit failed" }, 502);
  }
});

// --- Paid Endpoint 24: Website AI-Agent Readiness Audit ($0.012) ---
app.use("/api/ai-readiness", x402Middleware(PAID_ROUTES.aiReadiness));

app.on(["GET", "POST"], "/api/ai-readiness", async (c) => {
  try {
    let url = c.req.query("url") || "";
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.url === "string") url = body.url;
    }
    if (!url.trim()) {
      return c.json({ error: 'Missing required parameter "url"' }, 400);
    }
    const result = await auditAiReadiness({ url });
    return c.json(result);
  } catch (err) {
    if (err instanceof SsrfError || err instanceof AiReadinessInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "AI readiness audit failed" }, 502);
  }
});

// --- Paid Endpoint 25: x402 Endpoint Compliance & Pricing Audit ($0.012) ---
app.use("/api/x402-audit", x402Middleware(PAID_ROUTES.x402Audit));

app.on(["GET", "POST"], "/api/x402-audit", async (c) => {
  try {
    let url = c.req.query("url") || "";
    let method = c.req.query("method") || undefined;
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.url === "string") url = body.url;
      if (typeof body.method === "string") method = body.method;
    }
    if (!url.trim()) {
      return c.json({ error: 'Missing required parameter "url"' }, 400);
    }
    const result = await auditX402Endpoint({ url, method });
    return c.json(result);
  } catch (err) {
    if (err instanceof SsrfError || err instanceof X402AuditInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "x402 audit failed" }, 502);
  }
});

// --- Paid Endpoint 26: Live DeFi Chain TVL Rankings ($0.005) ---
app.use("/api/chain-tvl", x402Middleware(PAID_ROUTES.chainTvl));

app.on(["GET", "POST"], "/api/chain-tvl", async (c) => {
  try {
    let chain = c.req.query("chain") || undefined;
    const rawLimit = c.req.query("limit");
    const rawMinTvl = c.req.query("minTvlUsd");
    let limit: number | undefined = rawLimit ? Number(rawLimit) : undefined;
    let minTvlUsd: number | undefined = rawMinTvl ? Number(rawMinTvl) : undefined;

    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.chain === "string") chain = body.chain;
      if (typeof body.limit === "number") limit = body.limit;
      else if (typeof body.limit === "string" && body.limit.trim()) limit = Number(body.limit);
      if (typeof body.minTvlUsd === "number") minTvlUsd = body.minTvlUsd;
      else if (typeof body.minTvlUsd === "string" && body.minTvlUsd.trim()) minTvlUsd = Number(body.minTvlUsd);
    }

    const result = await getChainTvl({ chain, limit, minTvlUsd });
    return c.json(result);
  } catch (err) {
    if (err instanceof ChainTvlInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Chain TVL lookup failed" }, 502);
  }
});

// --- Paid Endpoint 27: Website Tech Stack & Headers Fingerprinter ($0.008) ---
app.use("/api/tech-stack", x402Middleware(PAID_ROUTES.techStack));

app.on(["GET", "POST"], "/api/tech-stack", async (c) => {
  try {
    let url = c.req.query("url") || "";
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.url === "string") url = body.url;
    }
    if (!url.trim()) {
      return c.json({ error: 'Missing required parameter "url"' }, 400);
    }
    const result = await detectTechStack({ url });
    return c.json(result);
  } catch (err) {
    if (err instanceof SsrfError || err instanceof TechStackInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Tech stack detection failed" }, 502);
  }
});

// --- Paid Endpoint 28: Base Smart Contract & Proxy ABI Inspector ($0.008) ---
app.use("/api/contract-info", x402Middleware(PAID_ROUTES.contractInfo));

app.on(["GET", "POST"], "/api/contract-info", async (c) => {
  try {
    let address = c.req.query("address") || "";
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.address === "string") address = body.address;
    }
    if (!address.trim()) {
      return c.json({ error: 'Missing required parameter "address"' }, 400);
    }
    const result = await inspectBaseContract({ address });
    return c.json(result);
  } catch (err) {
    if (err instanceof ContractInfoInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Contract inspection failed" }, 502);
  }
});

// --- Paid Endpoint 29: Multi-Chain DEX Price & Liquidity Quote ($0.005) ---
app.use("/api/dex-quote", x402Middleware(PAID_ROUTES.dexQuote));

app.on(["GET", "POST"], "/api/dex-quote", async (c) => {
  try {
    let query = c.req.query("query") || "";
    let chain = c.req.query("chain") || undefined;
    let limitRaw: unknown = c.req.query("limit");

    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.query === "string") query = body.query;
      if (typeof body.chain === "string") chain = body.chain;
      if (body.limit !== undefined) limitRaw = body.limit;
    }

    if (!query.trim()) {
      return c.json({ error: 'Missing required parameter "query"' }, 400);
    }
    const limit =
      limitRaw !== undefined && limitRaw !== null && String(limitRaw).trim() !== ""
        ? Number(limitRaw)
        : undefined;

    const result = await getDexQuote({ query, chain, limit });
    return c.json(result);
  } catch (err) {
    if (err instanceof DexQuoteInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "DEX quote lookup failed" }, 502);
  }
});

// --- Paid Endpoint 30: SSL/TLS & Certificate Transparency Audit ($0.006) ---
app.use("/api/ssl-audit", x402Middleware(PAID_ROUTES.sslAudit));

app.on(["GET", "POST"], "/api/ssl-audit", async (c) => {
  try {
    let domain = c.req.query("domain") || "";
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.domain === "string") domain = body.domain;
    }
    if (!domain.trim()) {
      return c.json({ error: 'Missing required parameter "domain"' }, 400);
    }
    const result = await auditSslTls({ domain });
    return c.json(result);
  } catch (err) {
    if (err instanceof SsrfError || err instanceof SslAuditInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "SSL/TLS audit failed" }, 502);
  }
});

// --- Paid Endpoint 31: WHOIS / RDAP Domain Registration Lookup ($0.004) ---
app.use("/api/whois-rdap", x402Middleware(PAID_ROUTES.whoisRdap));

app.on(["GET", "POST"], "/api/whois-rdap", async (c) => {
  try {
    let domain = c.req.query("domain") || "";
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.domain === "string") domain = body.domain;
    }
    if (!domain.trim()) {
      return c.json({ error: 'Missing required parameter "domain"' }, 400);
    }
    const result = await lookupDomainRdap({ domain });
    return c.json(result);
  } catch (err) {
    if (err instanceof SsrfError || err instanceof WhoisRdapInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "RDAP lookup failed" }, 502);
  }
});

// --- Paid Endpoint 32: GitHub Releases History ($0.005) ---
app.use("/api/github-releases", x402Middleware(PAID_ROUTES.githubReleases));

app.on(["GET", "POST"], "/api/github-releases", async (c) => {
  try {
    let repo = c.req.query("repo") || "";
    let limit: unknown = c.req.query("limit");
    let includePrereleases: unknown = c.req.query("includePrereleases");
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.repo === "string") repo = body.repo;
      if (body.limit !== undefined) limit = body.limit;
      if (body.includePrereleases !== undefined) includePrereleases = body.includePrereleases;
    }
    if (!repo.trim()) {
      return c.json({ error: 'Missing required parameter "repo"' }, 400);
    }
    const result = await getGithubReleases({ repo, limit, includePrereleases });
    return c.json(result);
  } catch (err) {
    if (err instanceof GithubReleasesInputError) {
      return c.json({ error: err.message }, 400);
    }
    if (err instanceof GithubReleasesNotFoundError) {
      return c.json({ error: err.message }, 404);
    }
    if (err instanceof GithubReleasesRateLimitError) {
      return c.json({ error: err.message }, 503);
    }
    return c.json({ error: err instanceof Error ? err.message : "GitHub releases lookup failed" }, 502);
  }
});

// --- Paid Endpoint 33: Full Site Audit (Premium $0.10) ---
app.use("/api/full-site-audit", x402Middleware(PAID_ROUTES.fullSiteAudit));

app.on(["GET", "POST"], "/api/full-site-audit", async (c) => {
  try {
    let url = c.req.query("url") || "";
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.url === "string") url = body.url;
    }
    if (!url.trim()) {
      return c.json({ error: 'Missing required parameter "url"' }, 400);
    }
    const result = await runFullSiteAudit({ url });
    return c.json(result);
  } catch (err) {
    if (err instanceof SsrfError || err instanceof FullSiteAuditInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Full site audit failed" }, 502);
  }
});

// --- Paid Endpoint 34: Base Wallet Forensics (Premium $0.15) ---
app.use("/api/wallet-forensics", x402Middleware(PAID_ROUTES.walletForensics));

app.on(["GET", "POST"], "/api/wallet-forensics", async (c) => {
  try {
    let address = c.req.query("address") || "";
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.address === "string") address = body.address;
    }
    if (!address.trim()) {
      return c.json({ error: 'Missing required parameter "address"' }, 400);
    }
    const result = await runWalletForensics({ address });
    return c.json(result);
  } catch (err) {
    if (err instanceof WalletForensicsInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Wallet forensics failed" }, 502);
  }
});

// --- Paid Endpoint 35: Deep Repo Audit (Premium $0.08) ---
app.use("/api/deep-repo-audit", x402Middleware(PAID_ROUTES.deepRepoAudit));

app.on(["GET", "POST"], "/api/deep-repo-audit", async (c) => {
  try {
    let repo = c.req.query("repo") || "";
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.repo === "string") repo = body.repo;
    }
    if (!repo.trim()) {
      return c.json({ error: 'Missing required parameter "repo"' }, 400);
    }
    const result = await runDeepRepoAudit({ repo });
    return c.json(result);
  } catch (err) {
    if (err instanceof DeepRepoAuditInputError || err instanceof GithubAuditInputError) {
      return c.json({ error: err.message }, 400);
    }
    if (err instanceof GithubAuditNotFoundError) {
      return c.json({ error: err.message }, 404);
    }
    if (err instanceof GithubAuditRateLimitError) {
      return c.json({ error: err.message }, 503);
    }
    return c.json({ error: err instanceof Error ? err.message : "Deep repo audit failed" }, 502);
  }
});

// --- Paid Endpoint 36: dependencyVulns ($0.012) ---
app.use("/api/dependency-vulns", x402Middleware(PAID_ROUTES.dependencyVulns));

app.on(["GET", "POST"], "/api/dependency-vulns", async (c) => {
  try {
    let input: Record<string, unknown> = { ...c.req.query() };
    if (c.req.method === "POST") {
      const body = await c.req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return c.json({ error: "POST body must be a JSON object" }, 400);
      }
      input = { ...input, ...body };
    }
    return c.json(await scanDependencyVulns(input));
  } catch (err) {
    if (err instanceof DependencyVulnsInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Upstream service failed" }, 502);
  }
});

// --- Paid Endpoint 37: knowledgeSearch ($0.005) ---
app.use("/api/knowledge-search", x402Middleware(PAID_ROUTES.knowledgeSearch));

app.on(["GET", "POST"], "/api/knowledge-search", async (c) => {
  try {
    let input: Record<string, unknown> = { ...c.req.query() };
    if (c.req.method === "POST") {
      const body = await c.req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return c.json({ error: "POST body must be a JSON object" }, 400);
      }
      input = { ...input, ...body };
    }
    return c.json(await searchKnowledge(input));
  } catch (err) {
    if (err instanceof KnowledgeSearchInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Upstream service failed" }, 502);
  }
});

// --- Paid Endpoint 38: weather ($0.003) ---
app.use("/api/weather", x402Middleware(PAID_ROUTES.weather));

app.on(["GET", "POST"], "/api/weather", async (c) => {
  try {
    let input: Record<string, unknown> = { ...c.req.query() };
    if (c.req.method === "POST") {
      const body = await c.req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return c.json({ error: "POST body must be a JSON object" }, 400);
      }
      input = { ...input, ...body };
    }
    return c.json(await getWeather(input));
  } catch (err) {
    if (err instanceof WeatherInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Upstream service failed" }, 502);
  }
});

// --- Paid Endpoint 39: currencyConvert ($0.002) ---
app.use("/api/currency-convert", x402Middleware(PAID_ROUTES.currencyConvert));

app.on(["GET", "POST"], "/api/currency-convert", async (c) => {
  try {
    let input: Record<string, unknown> = { ...c.req.query() };
    if (c.req.method === "POST") {
      const body = await c.req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return c.json({ error: "POST body must be a JSON object" }, 400);
      }
      input = { ...input, ...body };
    }
    return c.json(await convertCurrency(input));
  } catch (err) {
    if (err instanceof CurrencyConvertInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Upstream service failed" }, 502);
  }
});

// --- Paid Endpoint 40: cryptoAnalysis ($0.012) ---
app.use("/api/crypto-analysis", x402Middleware(PAID_ROUTES.cryptoAnalysis));

app.on(["GET", "POST"], "/api/crypto-analysis", async (c) => {
  try {
    let input: Record<string, unknown> = { ...c.req.query() };
    if (c.req.method === "POST") {
      const body = await c.req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return c.json({ error: "POST body must be a JSON object" }, 400);
      }
      input = { ...input, ...body };
    }
    return c.json(await analyzeCrypto(input));
  } catch (err) {
    if (err instanceof CryptoAnalysisInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Upstream service failed" }, 502);
  }
});

// --- Paid Endpoint 41: newsSearch ($0.006) ---
app.use("/api/news-search", x402Middleware(PAID_ROUTES.newsSearch));

app.on(["GET", "POST"], "/api/news-search", async (c) => {
  try {
    let input: Record<string, unknown> = { ...c.req.query() };
    if (c.req.method === "POST") {
      const body = await c.req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return c.json({ error: "POST body must be a JSON object" }, 400);
      }
      input = { ...input, ...body };
    }
    return c.json(await searchNews(input));
  } catch (err) {
    if (err instanceof NewsSearchInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Upstream service failed" }, 502);
  }
});

// --- Paid Endpoint 42: predictionMarkets ($0.006) ---
app.use("/api/prediction-markets", x402Middleware(PAID_ROUTES.predictionMarkets));

app.on(["GET", "POST"], "/api/prediction-markets", async (c) => {
  try {
    let input: Record<string, unknown> = { ...c.req.query() };
    if (c.req.method === "POST") {
      const body = await c.req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return c.json({ error: "POST body must be a JSON object" }, 400);
      }
      input = { ...input, ...body };
    }
    return c.json(await searchPredictionMarkets(input));
  } catch (err) {
    if (err instanceof PredictionMarketsInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Upstream service failed" }, 502);
  }
});

// --- Paid Endpoint 43: cryptoBriefing ($0.020) ---
app.use("/api/crypto-briefing", x402Middleware(PAID_ROUTES.cryptoBriefing));

app.on(["GET", "POST"], "/api/crypto-briefing", async (c) => {
  try {
    let input: Record<string, unknown> = { ...c.req.query() };
    if (c.req.method === "POST") {
      const body = await c.req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return c.json({ error: "POST body must be a JSON object" }, 400);
      }
      input = { ...input, ...body };
    }
    return c.json(await getCryptoBriefing(input));
  } catch (err) {
    if (err instanceof CryptoBriefingInputError) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: err instanceof Error ? err.message : "Upstream service failed" }, 502);
  }
});

// --- MCP Streamable HTTP Endpoint ---
app.post("/mcp", (c) => handleMcpRequest(c));

export default app;
