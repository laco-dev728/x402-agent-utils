import { PAID_ROUTES } from "./routesConfig";

const PAID_PATHS = [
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
] as const;

export const OPENAPI_VERSION = "2.4.0";

export function buildWellKnown(origin: string) {
  return { version: 1, resources: PAID_PATHS.map((p) => origin + p) };
}

const errorSchema = { type: "object", properties: { error: { type: "string" } }, required: ["error"] };
const r402 = {
  description: "Payment Required. x402 v2 challenge in the Payment-Required header (base64 JSON) with accepts[] for USDC on Base (eip155:8453).",
  headers: { "Payment-Required": { description: "Base64-encoded x402 v2 PaymentRequired object", schema: { type: "string" } } },
  content: { "application/json": { schema: { type: "object" } } },
};
const err400 = { description: "Invalid input", content: { "application/json": { schema: errorSchema } } };
const payInfo = (amount: string) => ({ protocols: ["x402"], price: { mode: "fixed", currency: "USD", amount } });
const amt = (p: string) => p.replace("$", "");
const urlParam = { name: "url", in: "query", required: true, description: "Public http(s) URL to fetch", schema: { type: "string", format: "uri" } };

export function buildOpenApi(origin: string) {
  const md = { type: "object", properties: { url: { type: "string" }, status: { type: "integer" }, contentType: { type: "string" }, title: { type: "string" }, markdown: { type: "string" }, charCount: { type: "integer" }, truncated: { type: "boolean" } }, required: ["url", "markdown"] };
  const meta = { type: "object", properties: { url: { type: "string" }, title: { type: "string" }, description: { type: "string" }, canonical: { type: "string" }, favicon: { type: "string" }, openGraph: { type: "object", additionalProperties: { type: "string" } }, twitter: { type: "object", additionalProperties: { type: "string" } }, links: { type: "array", items: { type: "object" } } }, required: ["url"] };
  const dns = { type: "object", properties: { domain: { type: "string" }, records: { type: "object" }, emailAuth: { type: "object" } }, required: ["domain"] };
  const val = { type: "object", properties: { type: { type: "string" }, valid: { type: "boolean" } }, required: ["valid"], additionalProperties: true };
  const mcpAudit = {
    type: "object",
    properties: {
      package: { type: "string" },
      version: { type: "string" },
      verdict: { type: "string", enum: ["safe", "caution", "high_risk"] },
      riskScore: { type: "integer" },
      findings: { type: "array", items: { type: "object" } },
      scripts: { type: "object" },
      dependencyCount: { type: "integer" },
      hasBin: { type: "boolean" },
      license: { type: ["string", "null"] },
      repository: { type: ["string", "null"] },
      maintainersCount: { type: "integer" },
    },
    required: ["package", "version", "verdict", "riskScore"],
  };
  const webSec = {
    type: "object",
    properties: {
      url: { type: "string" },
      finalUrl: { type: "string" },
      status: { type: "integer" },
      httpsEnforced: { type: "boolean" },
      redirectChain: { type: "array", items: { type: "object" } },
      grade: { type: "string", enum: ["A", "B", "C", "D", "F"] },
      score: { type: "integer" },
      headers: { type: "object" },
      missingHeaders: { type: "array", items: { type: "string" } },
      robotsTxt: { type: "object" },
      sitemapXml: { type: "object" },
      dnsSecurity: { type: "object" },
      recommendations: { type: "array", items: { type: "string" } },
    },
    required: ["url", "grade", "score"],
  };
  const extractData = {
    type: "object",
    properties: {
      url: { type: "string" },
      title: { type: "string" },
      jsonLd: { type: "array", items: {} },
      tables: { type: "array", items: { type: "object" } },
      feeds: { type: "array", items: { type: "object" } },
      contacts: { type: "object" },
    },
    required: ["url", "jsonLd", "tables", "feeds", "contacts"],
  };
  const basePeek = {
    type: "object",
    properties: {
      kind: { type: "string", enum: ["address", "tx"] },
      basescanUrl: { type: "string" },
    },
    required: ["kind", "basescanUrl"],
    additionalProperties: true,
  };
  const tokenSafety = {
    type: "object",
    properties: {
      address: { type: "string" },
      chain: { type: "string" },
      chainId: { type: "integer" },
      name: { type: ["string", "null"] },
      symbol: { type: ["string", "null"] },
      verdict: { type: "string", enum: ["safe", "caution", "danger"] },
      riskScore: { type: "integer" },
      warnings: { type: "array", items: { type: "string" } },
      security: { type: "object" },
      market: { type: "object" },
      sources: { type: "object" },
    },
    required: ["address", "chain", "chainId", "verdict", "riskScore", "warnings", "security", "market"],
  };
  const gasQuote = {
    type: "object",
    properties: {
      chain: { type: "string" },
      chainId: { type: "integer" },
      nativeSymbol: { type: "string" },
      nativePriceUsd: { type: ["number", "null"] },
      gasPriceGwei: { type: "number" },
      baseFeeGwei: { type: ["number", "null"] },
      priorityFeeGwei: { type: ["number", "null"] },
      recommendedMaxFeeGwei: { type: "number" },
      estimates: { type: "object" },
    },
    additionalProperties: true,
  };

  const githubAudit = {
    type: "object",
    properties: {
      repo: { type: "string" },
      htmlUrl: { type: "string" },
      score: { type: "integer" },
      grade: { type: "string", enum: ["A", "B", "C", "D", "F"] },
      stars: { type: "integer" },
      forks: { type: "integer" },
      openIssues: { type: "integer" },
      openIssuesToStarsRatio: { type: ["number", "null"] },
      license: { type: ["string", "null"] },
      hasSecurityPolicy: { type: "boolean" },
      hasReadme: { type: "boolean" },
      hasCodeOfConduct: { type: "boolean" },
      archived: { type: "boolean" },
      fork: { type: "boolean" },
      pushedAt: { type: ["string", "null"] },
      daysSinceLastPush: { type: ["integer", "null"] },
      findings: { type: "array", items: { type: "string" } },
      warnings: { type: "array", items: { type: "string" } },
    },
    required: ["repo", "score", "grade", "stars"],
  };
  const openapiLint = {
    type: "object",
    properties: {
      source: { type: "string" },
      openapiVersion: { type: ["string", "null"] },
      title: { type: ["string", "null"] },
      score: { type: "integer" },
      grade: { type: "string", enum: ["A", "B", "C", "D", "F"] },
      agentReadiness: { type: "object" },
      stats: { type: "object" },
      errors: { type: "array", items: { type: "string" } },
      warnings: { type: "array", items: { type: "string" } },
      recommendations: { type: "array", items: { type: "string" } },
    },
    required: ["source", "score", "grade", "stats", "errors", "warnings"],
  };
  const sitemapCrawl = {
    type: "object",
    properties: {
      origin: { type: "string" },
      robotsTxtUrl: { type: "string" },
      robotsFound: { type: "boolean" },
      robots: { type: "object" },
      sitemapsFetched: { type: "array", items: { type: "string" } },
      totalUrlsFound: { type: "integer" },
      returnedCount: { type: "integer" },
      truncated: { type: "boolean" },
      urls: { type: "array", items: { type: "object" } },
    },
    required: ["origin", "robotsFound", "totalUrlsFound", "urls"],
  };
  const pageDiff = {
    type: "object",
    properties: {
      mode: { type: "string", enum: ["text", "url"] },
      changed: { type: "boolean" },
      similarity: { type: "number" },
      beforeLineCount: { type: "integer" },
      afterLineCount: { type: "integer" },
      addedCount: { type: "integer" },
      removedCount: { type: "integer" },
      unchangedCount: { type: "integer" },
      addedLines: { type: "array", items: { type: "string" } },
      removedLines: { type: "array", items: { type: "string" } },
      hunks: { type: "array", items: { type: "object" } },
      truncated: { type: "boolean" },
    },
    required: ["mode", "changed", "similarity", "addedCount", "removedCount", "unchangedCount"],
  };

  const op = (id: string, key: keyof typeof PAID_ROUTES, resSchema: object, extra: object) => ({
    operationId: id,
    summary: PAID_ROUTES[key].description.split(",")[0],
    description: PAID_ROUTES[key].description,
    tags: ["paid"],
    "x-payment-info": payInfo(amt(PAID_ROUTES[key].priceUsd)),
    ...extra,
    responses: { "200": { description: "Success", content: { "application/json": { schema: resSchema } } }, "400": err400, "402": r402 },
  });
  const jsonBody = (schema: object) => ({ requestBody: { required: true, content: { "application/json": { schema } } } });

  const rssDigest = {
    type: "object",
    properties: {
      url: { type: "string" },
      format: { type: "string", enum: ["rss", "atom"] },
      title: { type: "string" },
      description: { type: "string" },
      link: { type: ["string", "null"] },
      language: { type: ["string", "null"] },
      lastBuildDate: { type: ["string", "null"] },
      totalItemsFound: { type: "integer" },
      returnedCount: { type: "integer" },
      items: { type: "array", items: { type: "object" } },
    },
    required: ["url", "format", "title", "items"],
  };
  const baseTxDecode = {
    type: "object",
    properties: {
      txHash: { type: "string" },
      network: { type: "string", const: "base" },
      status: { type: "string", enum: ["success", "reverted", "pending"] },
      blockNumber: { type: ["integer", "null"] },
      from: { type: "string" },
      to: { type: ["string", "null"] },
      valueEth: { type: "string" },
      gasUsed: { type: ["integer", "null"] },
      effectiveGasPriceGwei: { type: ["number", "null"] },
      feeEth: { type: ["string", "null"] },
      feeUsd: { type: ["number", "null"] },
      methodSelector: { type: ["string", "null"] },
      methodName: { type: ["string", "null"] },
      erc20Events: { type: "array", items: { type: "object" } },
    },
    required: ["txHash", "network", "status", "from", "erc20Events"],
  };
  const ensResolve = {
    type: "object",
    properties: {
      query: { type: "string" },
      direction: { type: "string", enum: ["forward", "reverse"] },
      resolved: { type: "boolean" },
      name: { type: ["string", "null"] },
      displayName: { type: ["string", "null"] },
      address: { type: ["string", "null"] },
      network: { type: "string", enum: ["ethereum", "base"] },
      avatar: { type: ["string", "null"] },
    },
    required: ["query", "direction", "resolved", "network"],
  };
  const domainIntel = {
    type: "object",
    properties: {
      domain: { type: "string" },
      tld: { type: "string" },
      dns: { type: "object" },
      emailAuth: { type: "object" },
      rdapAvailable: { type: "boolean" },
      rdap: { type: "object" },
      riskFlags: { type: "array", items: { type: "string" } },
    },
    required: ["domain", "tld", "dns", "emailAuth", "rdapAvailable", "riskFlags"],
  };
  const jwtInspect = {
    type: "object",
    properties: {
      header: { type: "object" },
      payload: { type: "object" },
      signaturePresent: { type: "boolean" },
      signatureVerified: { type: "boolean", const: false },
      verificationNote: { type: "string" },
      timing: { type: "object" },
      standardClaims: { type: "object" },
      securityScore: { type: "integer" },
      grade: { type: "string", enum: ["A", "B", "C", "D", "F"] },
      findings: { type: "array", items: { type: "object" } },
    },
    required: ["header", "payload", "signaturePresent", "securityScore", "grade", "findings"],
  };
  const baseBalances = {
    type: "object",
    properties: {
      address: { type: "string" },
      network: { type: "string", const: "base" },
      chainId: { type: "integer", const: 8453 },
      pricesUsd: { type: "object" },
      balances: { type: "array", items: { type: "object" } },
      totalUsd: { type: "number" },
      hasGasForTx: { type: "boolean" },
      hasUsdcForX402: { type: "boolean" },
      nonZeroCount: { type: "integer" },
      basescanUrl: { type: "string" },
    },
    required: ["address", "network", "balances", "totalUsd", "hasGasForTx", "hasUsdcForX402"],
  };
  const httpProbe = {
    type: "object",
    properties: {
      url: { type: "string" },
      finalUrl: { type: "string" },
      method: { type: "string", enum: ["GET", "HEAD"] },
      status: { type: "integer" },
      ok: { type: "boolean" },
      latencyMs: { type: "integer" },
      redirectCount: { type: "integer" },
      redirectChain: { type: "array", items: { type: "object" } },
      contentType: { type: ["string", "null"] },
      contentLength: { type: ["integer", "null"] },
      server: { type: ["string", "null"] },
      cors: { type: "object" },
      rateLimit: { type: ["object", "null"] },
      cacheControl: { type: ["string", "null"] },
      x402Detected: { type: "boolean" },
      https: { type: "boolean" },
    },
    required: ["finalUrl", "status", "ok", "latencyMs", "redirectCount", "redirectChain", "x402Detected", "https"],
  };
  const emailAuth = {
    type: "object",
    properties: {
      domain: { type: "string" },
      score: { type: "integer" },
      grade: { type: "string" },
      spoofingRisk: { type: "string", enum: ["low", "medium", "high", "critical"] },
      mx: { type: "object" },
      spf: { type: "object" },
      dmarc: { type: "object" },
      dkim: { type: "object" },
      mtaSts: { type: "object" },
      tlsRpt: { type: "object" },
      bimi: { type: "object" },
      issues: { type: "array", items: { type: "string" } },
      recommendations: { type: "array", items: { type: "string" } },
      auditedAt: { type: "string" },
    },
    required: ["domain", "score", "grade", "spoofingRisk", "mx", "spf", "dmarc", "dkim"],
  };
  const aiReadiness = {
    type: "object",
    properties: {
      url: { type: "string" },
      origin: { type: "string" },
      aiReadinessScore: { type: "integer" },
      grade: { type: "string" },
      robots: { type: "object" },
      llmsTxt: { type: "object" },
      llmsFullTxt: { type: "object" },
      sitemap: { type: "object" },
      agentProtocols: { type: "object" },
      page: { type: "object" },
      recommendations: { type: "array", items: { type: "string" } },
      auditedAt: { type: "string" },
    },
    required: ["url", "origin", "aiReadinessScore", "grade", "robots", "llmsTxt", "sitemap", "agentProtocols", "page"],
  };
  const cronExplain = {
    type: "object",
    properties: {
      expression: { type: "string" },
      normalizedExpression: { type: "string" },
      description: { type: "string" },
      fields: { type: "object" },
      highFrequencyWarning: { type: "boolean" },
      warnings: { type: "array", items: { type: "string" } },
      from: { type: "string" },
      nextRunsUtc: { type: "array", items: { type: "string" } },
    },
    required: ["expression", "description", "fields", "nextRunsUtc"],
  };
  const x402Audit = {
    type: "object",
    properties: {
      url: { type: "string" },
      finalUrl: { type: "string" },
      method: { type: "string" },
      status: { type: "integer" },
      latencyMs: { type: "integer" },
      score: { type: "integer" },
      grade: { type: "string", enum: ["A", "B", "C", "D", "F"] },
      x402Version: { type: ["integer", "null"] },
      payable: { type: "boolean" },
      acceptsCount: { type: "integer" },
      priceSummary: { type: "array", items: { type: "object" } },
      checks: { type: "object" },
      issues: { type: "array", items: { type: "string" } },
      recommendations: { type: "array", items: { type: "string" } },
    },
    required: ["url", "status", "score", "grade", "payable", "acceptsCount", "checks"],
  };
  const chainTvl = {
    type: "object",
    properties: {
      source: { type: "string" },
      fetchedAt: { type: "string" },
      totalChainsCount: { type: "integer" },
      totalDefiTvlUsd: { type: "number" },
      matchedChain: { type: ["object", "null"] },
      topChains: { type: "array", items: { type: "object" } },
    },
    required: ["source", "totalChainsCount", "totalDefiTvlUsd", "topChains"],
  };
  const techStack = {
    type: "object",
    properties: {
      url: { type: "string" },
      finalUrl: { type: "string" },
      status: { type: "integer" },
      contentType: { type: "string" },
      categories: { type: "object" },
      technologies: { type: "array", items: { type: "object" } },
      headers: { type: "object" },
      signals: { type: "object" },
      summary: { type: "string" },
    },
    required: ["url", "finalUrl", "status", "categories", "technologies", "headers", "summary"],
  };
  const contractInfo = {
    type: "object",
    properties: {
      address: { type: "string" },
      network: { type: "string" },
      chainId: { type: "integer" },
      isContract: { type: "boolean" },
      bytecodeSize: { type: "integer" },
      bytecodeSnippet: { type: ["string", "null"] },
      bytecodeHash: { type: ["string", "null"] },
      proxy: { type: "object" },
      tokenStandard: { type: "string" },
      erc20: { type: ["object", "null"] },
      erc165: { type: "object" },
      verification: { type: "object" },
      summary: { type: "string" },
    },
    required: ["address", "network", "isContract", "bytecodeSize", "proxy", "tokenStandard", "verification", "summary"],
  };
  const dexQuote = {
    type: "object",
    properties: {
      query: { type: "string" },
      lookupType: { type: "string", enum: ["token", "search"] },
      chainFilter: { type: ["string", "null"] },
      totalMatched: { type: "integer" },
      returnedCount: { type: "integer" },
      topPair: { type: ["object", "null"] },
      pairs: { type: "array", items: { type: "object" } },
      summary: { type: "string" },
    },
    required: ["query", "lookupType", "totalMatched", "returnedCount", "topPair", "pairs", "summary"],
  };
  const whoisRdap = {
    type: "object",
    properties: {
      domain: { type: "string" },
      inputHost: { type: "string" },
      registered: { type: "boolean" },
      registrar: { type: ["string", "null"] },
      status: { type: "array", items: { type: "string" } },
      events: { type: "object" },
      nameservers: { type: "array", items: { type: "string" } },
      dnssecSigned: { type: ["boolean", "null"] },
      summary: { type: "string" },
    },
    required: ["domain", "registered", "summary"],
  };
  const githubReleases = {
    type: "object",
    properties: {
      repo: { type: "string" },
      htmlUrl: { type: "string" },
      includePrereleases: { type: "boolean" },
      latestRelease: { type: ["object", "null"] },
      releases: { type: "array", items: { type: "object" } },
      totalReturned: { type: "integer" },
      cadenceDaysAvg: { type: ["number", "null"] },
      summary: { type: "string" },
    },
    required: ["repo", "releases", "totalReturned", "summary"],
  };

  const sslAudit = {
    type: "object",
    properties: {
      domain: { type: "string" },
      httpsReachable: { type: "boolean" },
      httpsStatus: { type: ["integer", "null"] },
      httpsError: { type: ["string", "null"] },
      httpStatus: { type: ["integer", "null"] },
      httpRedirectsToHttps: { type: "boolean" },
      httpRedirectLocation: { type: ["string", "null"] },
      hsts: { type: "object" },
      securityHeaders: { type: "object" },
      ctAvailable: { type: "boolean" },
      certificate: { type: ["object", "null"] },
      score: { type: "integer" },
      grade: { type: "string" },
      issues: { type: "array", items: { type: "string" } },
      summary: { type: "string" },
    },
    required: ["domain", "httpsReachable", "httpRedirectsToHttps", "hsts", "ctAvailable", "score", "grade", "issues", "summary"],
  };

  return {
    openapi: "3.1.0",
    info: {
      title: "Agent Utils x402 API",
      version: OPENAPI_VERSION,
      description:
        "Pay-per-request utilities for AI agents (prediction market odds, crypto news and market briefings, crypto technical analysis, multilingual news search, weather forecasts, fiat and crypto currency conversion, dependency vulnerability scanning, cited knowledge search, HTML to Markdown, page metadata, validation, DNS, npm/MCP security audit, web security audit, structured data extraction, Base on-chain peek, EVM token safety & rug-check, multi-chain EVM gas quote, GitHub repository audit, OpenAPI 3.x & x402 linter, robots.txt & sitemap crawler, page & text diff, RSS/Atom feed digest, Base tx decoder, ENS/Basenames resolver, domain intelligence & RDAP, JWT security inspector, cron expression explainer, Base portfolio balances, HTTP probe, email auth deliverability audit, website AI-readiness audit, x402 endpoint auditor, DeFi chain TVL rankings, website tech stack fingerprinting, Base smart contract & proxy ABI inspection, live multi-chain DEX quotes & liquidity, SSL/TLS & Certificate Transparency audits). 43 live utilities paid in USDC on Base via x402 v2. MCP server at " +
        origin +
        "/mcp",
    },
    servers: [{ url: origin }],
    "x-discovery": { ownershipProofs: [] as string[] },
    paths: {
      "/api/md": {
        get: op("htmlToMarkdown", "md", md, { parameters: [urlParam, { name: "maxChars", in: "query", required: false, schema: { type: "integer", minimum: 500, maximum: 200000, default: 50000 } }] }),
        post: op("htmlToMarkdownPost", "md", md, jsonBody({ type: "object", properties: { url: { type: "string", format: "uri" }, maxChars: { type: "integer", minimum: 500, maximum: 200000 } }, required: ["url"] })),
      },
      "/api/page-meta": {
        get: op("pageMeta", "pageMeta", meta, { parameters: [urlParam, { name: "maxLinks", in: "query", required: false, schema: { type: "integer", minimum: 0, maximum: 500, default: 50 } }] }),
        post: op("pageMetaPost", "pageMeta", meta, jsonBody({ type: "object", properties: { url: { type: "string", format: "uri" }, maxLinks: { type: "integer" } }, required: ["url"] })),
      },
      "/api/validate": {
        post: op("validate", "validate", val, jsonBody({ type: "object", properties: { type: { type: "string", enum: ["iban", "ean", "email", "json_schema"] }, value: {}, checkMx: { type: "boolean" }, schema: { type: "object" } }, required: ["type", "value"] })),
      },
      "/api/dns": {
        get: op("dnsLookup", "dns", dns, { parameters: [{ name: "domain", in: "query", required: true, schema: { type: "string" } }, { name: "types", in: "query", required: false, description: "Comma-separated record types, e.g. A,AAAA,MX,TXT", schema: { type: "string" } }, { name: "checkEmailAuth", in: "query", required: false, schema: { type: "boolean" } }] }),
        post: op("dnsLookupPost", "dns", dns, jsonBody({ type: "object", properties: { domain: { type: "string" }, types: { type: "array", items: { type: "string" } }, checkEmailAuth: { type: "boolean" } }, required: ["domain"] })),
      },
      "/api/mcp-audit": {
        get: op("auditMcpPackage", "mcpAudit", mcpAudit, {
          parameters: [
            { name: "package", in: "query", required: true, description: "npm package name (e.g. @modelcontextprotocol/server-filesystem or lodash)", schema: { type: "string" } },
            { name: "version", in: "query", required: false, description: "Semver version or dist-tag (default: latest)", schema: { type: "string", default: "latest" } },
          ],
        }),
        post: op("auditMcpPackagePost", "mcpAudit", mcpAudit, jsonBody({ type: "object", properties: { package: { type: "string" }, version: { type: "string" } }, required: ["package"] })),
      },
      "/api/web-security": {
        get: op("auditWebSecurity", "webSecurity", webSec, { parameters: [urlParam] }),
        post: op("auditWebSecurityPost", "webSecurity", webSec, jsonBody({ type: "object", properties: { url: { type: "string", format: "uri" } }, required: ["url"] })),
      },
      "/api/extract-data": {
        get: op("extractStructuredData", "extractData", extractData, { parameters: [urlParam] }),
        post: op("extractStructuredDataPost", "extractData", extractData, jsonBody({ type: "object", properties: { url: { type: "string", format: "uri" } }, required: ["url"] })),
      },
      "/api/base-peek": {
        get: op("peekBaseOnchain", "basePeek", basePeek, {
          parameters: [
            { name: "address", in: "query", required: false, description: "Base EVM address (0x + 40 hex chars)", schema: { type: "string" } },
            { name: "tx", in: "query", required: false, description: "Base transaction hash (0x + 64 hex chars)", schema: { type: "string" } },
          ],
        }),
        post: op("peekBaseOnchainPost", "basePeek", basePeek, jsonBody({ type: "object", properties: { address: { type: "string" }, tx: { type: "string" } } })),
      },
      "/api/token-safety": {
        get: op("checkTokenSafety", "tokenSafety", tokenSafety, {
          parameters: [
            { name: "address", in: "query", required: true, description: "EVM token contract address (0x + 40 hex chars)", schema: { type: "string" } },
            { name: "chain", in: "query", required: false, description: "Chain name or ID: base (8453, default), ethereum (1), arbitrum (42161), optimism (10), polygon (137), bsc (56)", schema: { type: "string", default: "base" } },
          ],
        }),
        post: op("checkTokenSafetyPost", "tokenSafety", tokenSafety, jsonBody({ type: "object", properties: { address: { type: "string" }, chain: { type: "string" } }, required: ["address"] })),
      },
      "/api/gas-quote": {
        get: op("estimateGasQuote", "gasQuote", gasQuote, {
          parameters: [
            { name: "chain", in: "query", required: false, description: 'Target EVM chain: "base" (default), "ethereum", "arbitrum", "optimism", "polygon", or "all"', schema: { type: "string", default: "base" } },
            { name: "gasLimit", in: "query", required: false, description: "Optional custom gas limit (21000-30000000)", schema: { type: "integer", minimum: 21000, maximum: 30000000 } },
          ],
        }),
        post: op("estimateGasQuotePost", "gasQuote", gasQuote, jsonBody({ type: "object", properties: { chain: { type: "string" }, gasLimit: { type: "integer", minimum: 21000, maximum: 30000000 } } })),
      },
      "/api/github-audit": {
        get: op("auditGithubRepo", "githubAudit", githubAudit, {
          parameters: [
            { name: "repo", in: "query", required: true, description: 'GitHub repository ("owner/name" or "https://github.com/owner/name")', schema: { type: "string" } },
          ],
        }),
        post: op("auditGithubRepoPost", "githubAudit", githubAudit, jsonBody({ type: "object", properties: { repo: { type: "string" } }, required: ["repo"] })),
      },
      "/api/openapi-lint": {
        get: op("lintOpenApi", "openapiLint", openapiLint, {
          parameters: [
            { name: "url", in: "query", required: true, description: "Public http(s) URL to an OpenAPI 3.x JSON specification", schema: { type: "string", format: "uri" } },
          ],
        }),
        post: op("lintOpenApiPost", "openapiLint", openapiLint, jsonBody({ type: "object", properties: { url: { type: "string", format: "uri" }, spec: { type: "object" } } })),
      },
      "/api/sitemap-crawl": {
        get: op("crawlSitemap", "sitemapCrawl", sitemapCrawl, {
          parameters: [
            urlParam,
            { name: "maxUrls", in: "query", required: false, description: "Maximum number of URLs to return (1-200, default 50)", schema: { type: "integer", minimum: 1, maximum: 200, default: 50 } },
          ],
        }),
        post: op("crawlSitemapPost", "sitemapCrawl", sitemapCrawl, jsonBody({ type: "object", properties: { url: { type: "string", format: "uri" }, maxUrls: { type: "integer", minimum: 1, maximum: 200 } }, required: ["url"] })),
      },
      "/api/page-diff": {
        get: op("diffPages", "pageDiff", pageDiff, {
          parameters: [
            { name: "urlA", in: "query", required: true, description: "First public http(s) URL to compare", schema: { type: "string", format: "uri" } },
            { name: "urlB", in: "query", required: true, description: "Second public http(s) URL to compare", schema: { type: "string", format: "uri" } },
            { name: "ignoreWhitespace", in: "query", required: false, schema: { type: "boolean" } },
          ],
        }),
        post: op("diffPagesPost", "pageDiff", pageDiff, jsonBody({ type: "object", properties: { before: { type: "string" }, after: { type: "string" }, urlA: { type: "string", format: "uri" }, urlB: { type: "string", format: "uri" }, maxDiffLines: { type: "integer", minimum: 1, maximum: 300 }, ignoreWhitespace: { type: "boolean" } } })),
      },
      "/api/rss-digest": {
        get: op("parseRssFeed", "rssDigest", rssDigest, {
          parameters: [
            urlParam,
            { name: "limit", in: "query", required: false, description: "Max items to return (1-50, default 15)", schema: { type: "integer", minimum: 1, maximum: 50, default: 15 } },
          ],
        }),
        post: op("parseRssFeedPost", "rssDigest", rssDigest, jsonBody({ type: "object", properties: { url: { type: "string", format: "uri" }, limit: { type: "integer", minimum: 1, maximum: 50 } }, required: ["url"] })),
      },
      "/api/base-tx-decode": {
        get: op("decodeBaseTx", "baseTxDecode", baseTxDecode, {
          parameters: [
            { name: "txHash", in: "query", required: true, description: "Base mainnet transaction hash (0x + 64 hex chars)", schema: { type: "string" } },
          ],
        }),
        post: op("decodeBaseTxPost", "baseTxDecode", baseTxDecode, jsonBody({ type: "object", properties: { txHash: { type: "string" } }, required: ["txHash"] })),
      },
      "/api/ens-resolve": {
        get: op("resolveEnsName", "ensResolve", ensResolve, {
          parameters: [
            { name: "query", in: "query", required: true, description: "ENS name (.eth), Basename (.base.eth), or 0x EVM address", schema: { type: "string" } },
          ],
        }),
        post: op("resolveEnsNamePost", "ensResolve", ensResolve, jsonBody({ type: "object", properties: { query: { type: "string" } }, required: ["query"] })),
      },
      "/api/domain-intel": {
        get: op("inspectDomainIntel", "domainIntel", domainIntel, {
          parameters: [
            { name: "domain", in: "query", required: true, description: "Domain name or URL to inspect", schema: { type: "string" } },
          ],
        }),
        post: op("inspectDomainIntelPost", "domainIntel", domainIntel, jsonBody({ type: "object", properties: { domain: { type: "string" } }, required: ["domain"] })),
      },
      "/api/jwt-inspect": {
        post: op("inspectJwtPost", "jwtInspect", jwtInspect, jsonBody({ type: "object", properties: { token: { type: "string" } }, required: ["token"] })),
      },
      "/api/cron-explain": {
        get: op("explainCron", "cronExplain", cronExplain, {
          parameters: [
            { name: "expression", in: "query", required: true, description: "5-field cron expression or @macro", schema: { type: "string" } },
            { name: "count", in: "query", required: false, description: "Number of upcoming UTC runs (1-20, default 5)", schema: { type: "integer", minimum: 1, maximum: 20, default: 5 } },
            { name: "from", in: "query", required: false, description: "Optional ISO-8601 start timestamp (defaults to now UTC)", schema: { type: "string", format: "date-time" } },
          ],
        }),
        post: op("explainCronPost", "cronExplain", cronExplain, jsonBody({ type: "object", properties: { expression: { type: "string" }, count: { type: "integer", minimum: 1, maximum: 20 }, from: { type: "string", format: "date-time" } }, required: ["expression"] })),
      },
      "/api/base-balances": {
        get: op("checkBaseBalances", "baseBalances", baseBalances, {
          parameters: [
            { name: "address", in: "query", required: true, description: "Base mainnet EVM address (0x + 40 hex chars)", schema: { type: "string" } },
          ],
        }),
        post: op("checkBaseBalancesPost", "baseBalances", baseBalances, jsonBody({ type: "object", properties: { address: { type: "string" } }, required: ["address"] })),
      },
      "/api/http-probe": {
        get: op("probeHttpEndpoint", "httpProbe", httpProbe, {
          parameters: [
            urlParam,
            { name: "method", in: "query", required: false, description: "HTTP method: GET (default) or HEAD", schema: { type: "string", enum: ["GET", "HEAD"], default: "GET" } },
          ],
        }),
        post: op("probeHttpEndpointPost", "httpProbe", httpProbe, jsonBody({ type: "object", properties: { url: { type: "string", format: "uri" }, method: { type: "string", enum: ["GET", "HEAD"] } }, required: ["url"] })),
      },
      "/api/email-auth": {
        get: op("auditEmailAuth", "emailAuth", emailAuth, {
          parameters: [
            { name: "domain", in: "query", required: true, description: "Domain name to audit (e.g. github.com)", schema: { type: "string" } },
            { name: "selectors", in: "query", required: false, description: "Comma-separated custom DKIM selectors (max 6)", schema: { type: "string" } },
          ],
        }),
        post: op("auditEmailAuthPost", "emailAuth", emailAuth, jsonBody({ type: "object", properties: { domain: { type: "string" }, selectors: { type: "array", items: { type: "string" } } }, required: ["domain"] })),
      },
      "/api/ai-readiness": {
        get: op("auditAiReadiness", "aiReadiness", aiReadiness, {
          parameters: [urlParam],
        }),
        post: op("auditAiReadinessPost", "aiReadiness", aiReadiness, jsonBody({ type: "object", properties: { url: { type: "string", format: "uri" } }, required: ["url"] })),
      },
      "/api/x402-audit": {
        get: op("auditX402Endpoint", "x402Audit", x402Audit, {
          parameters: [
            urlParam,
            { name: "method", in: "query", required: false, description: "HTTP method to probe: GET (default) or POST", schema: { type: "string", enum: ["GET", "POST"], default: "GET" } },
          ],
        }),
        post: op("auditX402EndpointPost", "x402Audit", x402Audit, jsonBody({ type: "object", properties: { url: { type: "string", format: "uri" }, method: { type: "string", enum: ["GET", "POST"] } }, required: ["url"] })),
      },
      "/api/chain-tvl": {
        get: op("getChainTvl", "chainTvl", chainTvl, {
          parameters: [
            { name: "chain", in: "query", required: false, description: "Optional chain name or symbol to look up (e.g. Base, Ethereum, Solana)", schema: { type: "string" } },
            { name: "limit", in: "query", required: false, description: "Number of top chains to return (1-50, default 15)", schema: { type: "integer", minimum: 1, maximum: 50, default: 15 } },
            { name: "minTvlUsd", in: "query", required: false, description: "Minimum TVL in USD filter (default 0)", schema: { type: "number", minimum: 0, default: 0 } },
          ],
        }),
        post: op("getChainTvlPost", "chainTvl", chainTvl, jsonBody({ type: "object", properties: { chain: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 50 }, minTvlUsd: { type: "number", minimum: 0 } } })),
      },
      "/api/tech-stack": {
        get: op("detectTechStack", "techStack", techStack, {
          parameters: [urlParam],
        }),
        post: op("detectTechStackPost", "techStack", techStack, jsonBody({ type: "object", properties: { url: { type: "string", format: "uri" } }, required: ["url"] })),
      },
      "/api/contract-info": {
        get: op("inspectBaseContract", "contractInfo", contractInfo, {
          parameters: [
            { name: "address", in: "query", required: true, description: "Base mainnet EVM contract or EOA address (0x...)", schema: { type: "string" } },
          ],
        }),
        post: op("inspectBaseContractPost", "contractInfo", contractInfo, jsonBody({ type: "object", properties: { address: { type: "string" } }, required: ["address"] })),
      },
      "/api/dex-quote": {
        get: op("getDexQuote", "dexQuote", dexQuote, {
          parameters: [
            { name: "query", in: "query", required: true, description: "Token address (EVM 0x... or Solana mint) or ticker/name (e.g. BRETT, AERO, USDC)", schema: { type: "string" } },
            { name: "chain", in: "query", required: false, description: "Optional chain filter (e.g. base, solana, ethereum, arbitrum)", schema: { type: "string" } },
            { name: "limit", in: "query", required: false, description: "Max pairs to return (1-10, default 5)", schema: { type: "integer", minimum: 1, maximum: 10 } },
          ],
        }),
        post: op("getDexQuotePost", "dexQuote", dexQuote, jsonBody({ type: "object", properties: { query: { type: "string" }, chain: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 10 } }, required: ["query"] })),
      },
      "/api/ssl-audit": {
        get: op("auditSslTls", "sslAudit", sslAudit, {
          parameters: [
            { name: "domain", in: "query", required: true, description: "Public domain name or URL to audit", schema: { type: "string" } },
          ],
        }),
        post: op("auditSslTlsPost", "sslAudit", sslAudit, jsonBody({ type: "object", properties: { domain: { type: "string" } }, required: ["domain"] })),
      },
      "/api/whois-rdap": {
        get: op("lookupDomainRdap", "whoisRdap", whoisRdap, {
          parameters: [
            { name: "domain", in: "query", required: true, description: "Domain name or URL to look up via RDAP", schema: { type: "string" } },
          ],
        }),
        post: op("lookupDomainRdapPost", "whoisRdap", whoisRdap, jsonBody({ type: "object", properties: { domain: { type: "string" } }, required: ["domain"] })),
      },
      "/api/full-site-audit": {
        get: op("runFullSiteAudit", "fullSiteAudit", { type: "object", properties: { domain: { type: "string" }, overallScore: { type: "integer" }, grade: { type: "string" } }, required: ["domain", "overallScore", "grade"] }, {
          parameters: [urlParam],
        }),
        post: op("runFullSiteAuditPost", "fullSiteAudit", { type: "object", properties: { domain: { type: "string" }, overallScore: { type: "integer" }, grade: { type: "string" } }, required: ["domain", "overallScore", "grade"] }, jsonBody({ type: "object", properties: { url: { type: "string" } }, required: ["url"] })),
      },
      "/api/wallet-forensics": {
        get: op("runWalletForensics", "walletForensics", { type: "object", properties: { address: { type: "string" }, trustScore: { type: "integer" } }, required: ["address", "trustScore"] }, {
          parameters: [{ name: "address", in: "query", required: true, description: "Base 0x address or .eth ENS name", schema: { type: "string" } }],
        }),
        post: op("runWalletForensicsPost", "walletForensics", { type: "object", properties: { address: { type: "string" }, trustScore: { type: "integer" } }, required: ["address", "trustScore"] }, jsonBody({ type: "object", properties: { address: { type: "string" } }, required: ["address"] })),
      },
      "/api/deep-repo-audit": {
        get: op("runDeepRepoAudit", "deepRepoAudit", { type: "object", properties: { repo: { type: "string" }, overallScore: { type: "integer" }, verdict: { type: "string" } }, required: ["repo", "overallScore", "verdict"] }, {
          parameters: [{ name: "repo", in: "query", required: true, description: "Public GitHub repository (owner/name or URL)", schema: { type: "string" } }],
        }),
        post: op("runDeepRepoAuditPost", "deepRepoAudit", { type: "object", properties: { repo: { type: "string" }, overallScore: { type: "integer" }, verdict: { type: "string" } }, required: ["repo", "overallScore", "verdict"] }, jsonBody({ type: "object", properties: { repo: { type: "string" } }, required: ["repo"] })),
      },
      "/api/dependency-vulns": {
        get: op("scanDependencyVulns", "dependencyVulns", {"type": "object", "properties": {"verdict": {"type": "string"}, "checkedPackages": {"type": "integer"}, "affectedPackages": {"type": "integer"}, "packages": {"type": "array", "items": {"type": "object"}}}, "required": ["verdict", "checkedPackages", "affectedPackages", "packages"]}, {"parameters": [{"name": "package", "in": "query", "required": false, "description": "Single package name; requires version", "schema": {"type": "string"}}, {"name": "version", "in": "query", "required": false, "description": "Exact installed version of the single package", "schema": {"type": "string"}}, {"name": "ecosystem", "in": "query", "required": false, "description": "Default package ecosystem (default npm)", "schema": {"type": "string", "enum": ["npm", "PyPI", "Go", "crates.io", "Maven", "RubyGems", "NuGet", "Packagist", "Pub", "Hex"]}}, {"name": "packages", "in": "query", "required": false, "description": "Comma-separated exact packages, up to 20, e.g. lodash@4.17.20,axios@0.21.1. Alternative to package/version.", "schema": {"type": "string"}}]}),
        post: op("scanDependencyVulnsPost", "dependencyVulns", {"type": "object", "properties": {"verdict": {"type": "string"}, "checkedPackages": {"type": "integer"}, "affectedPackages": {"type": "integer"}, "packages": {"type": "array", "items": {"type": "object"}}}, "required": ["verdict", "checkedPackages", "affectedPackages", "packages"]}, jsonBody({"type": "object", "properties": {"package": {"type": "string", "description": "Single package name; requires version"}, "version": {"type": "string", "description": "Exact installed version of the single package"}, "ecosystem": {"type": "string", "enum": ["npm", "PyPI", "Go", "crates.io", "Maven", "RubyGems", "NuGet", "Packagist", "Pub", "Hex"], "description": "Default package ecosystem (default npm)"}, "packages": {"type": "array", "minItems": 1, "maxItems": 20, "description": "Up to 20 packages, as name@version strings or objects. Alternative to package/version.", "items": {"anyOf": [{"type": "string"}, {"type": "object", "properties": {"name": {"type": "string"}, "version": {"type": "string"}, "ecosystem": {"type": "string", "enum": ["npm", "PyPI", "Go", "crates.io", "Maven", "RubyGems", "NuGet", "Packagist", "Pub", "Hex"], "description": "Default package ecosystem (default npm)"}}, "required": ["name", "version"]}]}}}, "oneOf": [{"required": ["package", "version"]}, {"required": ["packages"]}]})),
      },
      "/api/knowledge-search": {
        get: op("searchKnowledge", "knowledgeSearch", {"type": "object", "properties": {"query": {"type": "string"}, "partial": {"type": "boolean"}, "totalResults": {"type": "integer"}, "results": {"type": "array", "items": {"type": "object"}}}, "required": ["query", "totalResults", "results"]}, {"parameters": [{"name": "q", "in": "query", "required": true, "description": "Search query, 2-200 characters", "schema": {"type": "string", "minLength": 2, "maxLength": 200}}, {"name": "limit", "in": "query", "required": false, "description": "Results per source (1-5, default 3)", "schema": {"type": "integer", "minimum": 1, "maximum": 5, "default": 3}}, {"name": "lang", "in": "query", "required": false, "description": "Wikipedia language code, e.g. en, sk, de", "schema": {"type": "string", "default": "en"}}, {"name": "sort", "in": "query", "required": false, "description": "Hacker News and arXiv sorting", "schema": {"type": "string", "enum": ["relevance", "recent"], "default": "relevance"}}, {"name": "sinceDays", "in": "query", "required": false, "description": "Only Hacker News stories and arXiv papers from the last N days", "schema": {"type": "integer", "minimum": 1, "maximum": 3650}}, {"name": "sources", "in": "query", "required": false, "description": "Comma-separated sources: wikipedia, hackernews, arxiv (default all)", "schema": {"type": "string"}}]}),
        post: op("searchKnowledgePost", "knowledgeSearch", {"type": "object", "properties": {"query": {"type": "string"}, "partial": {"type": "boolean"}, "totalResults": {"type": "integer"}, "results": {"type": "array", "items": {"type": "object"}}}, "required": ["query", "totalResults", "results"]}, jsonBody({"type": "object", "properties": {"q": {"type": "string", "minLength": 2, "maxLength": 200, "description": "Search query, 2-200 characters"}, "limit": {"type": "integer", "minimum": 1, "maximum": 5, "default": 3, "description": "Results per source (1-5, default 3)"}, "lang": {"type": "string", "default": "en", "description": "Wikipedia language code, e.g. en, sk, de"}, "sort": {"type": "string", "enum": ["relevance", "recent"], "default": "relevance", "description": "Hacker News and arXiv sorting"}, "sinceDays": {"type": "integer", "minimum": 1, "maximum": 3650, "description": "Only Hacker News stories and arXiv papers from the last N days"}, "sources": {"type": "array", "items": {"type": "string", "enum": ["wikipedia", "hackernews", "arxiv"]}, "minItems": 1, "description": "Sources to search (default all)"}}, "required": ["q"]})),
      },
      "/api/weather": {
        get: op("getWeather", "weather", {"type": "object", "properties": {"location": {"type": "object"}, "current": {"type": "object"}, "hourly": {"type": "array", "items": {"type": "object"}}, "daily": {"type": "array", "items": {"type": "object"}}, "advisories": {"type": "array", "items": {"type": "string"}}}, "required": ["location", "current", "hourly", "daily"]}, {"parameters": [{"name": "city", "in": "query", "required": false, "description": "City name, optionally with country or region, e.g. London or Paris, France. Alternative to latitude/longitude.", "schema": {"type": "string", "minLength": 2, "maxLength": 100}}, {"name": "latitude", "in": "query", "required": false, "description": "Latitude in degrees; use together with longitude instead of city", "schema": {"type": "number", "minimum": -90, "maximum": 90}}, {"name": "longitude", "in": "query", "required": false, "description": "Longitude in degrees; use together with latitude instead of city", "schema": {"type": "number", "minimum": -180, "maximum": 180}}, {"name": "days", "in": "query", "required": false, "description": "Number of calendar days to forecast, including today (1-7, default 3)", "schema": {"type": "integer", "minimum": 1, "maximum": 7, "default": 3}}, {"name": "hours", "in": "query", "required": false, "description": "Number of upcoming forecast entries to include (0-24, default 6)", "schema": {"type": "integer", "minimum": 0, "maximum": 24, "default": 6}}, {"name": "units", "in": "query", "required": false, "description": "metric: Celsius, km/h, mm; imperial: Fahrenheit, mph, inches", "schema": {"type": "string", "enum": ["metric", "imperial"], "default": "metric"}}, {"name": "timezone", "in": "query", "required": false, "description": "IANA time zone used to group daily forecasts, e.g. Europe/Bratislava (default UTC)", "schema": {"type": "string", "default": "UTC"}}]}),
        post: op("getWeatherPost", "weather", {"type": "object", "properties": {"location": {"type": "object"}, "current": {"type": "object"}, "hourly": {"type": "array", "items": {"type": "object"}}, "daily": {"type": "array", "items": {"type": "object"}}, "advisories": {"type": "array", "items": {"type": "string"}}}, "required": ["location", "current", "hourly", "daily"]}, jsonBody({"type": "object", "properties": {"city": {"type": "string", "minLength": 2, "maxLength": 100, "description": "City name, optionally with country or region, e.g. London or Paris, France. Alternative to latitude/longitude."}, "latitude": {"type": "number", "minimum": -90, "maximum": 90, "description": "Latitude in degrees; use together with longitude instead of city"}, "longitude": {"type": "number", "minimum": -180, "maximum": 180, "description": "Longitude in degrees; use together with latitude instead of city"}, "days": {"type": "integer", "minimum": 1, "maximum": 7, "default": 3, "description": "Number of calendar days to forecast, including today (1-7, default 3)"}, "hours": {"type": "integer", "minimum": 0, "maximum": 24, "default": 6, "description": "Number of upcoming forecast entries to include (0-24, default 6)"}, "units": {"type": "string", "enum": ["metric", "imperial"], "default": "metric", "description": "metric: Celsius, km/h, mm; imperial: Fahrenheit, mph, inches"}, "timezone": {"type": "string", "default": "UTC", "description": "IANA time zone used to group daily forecasts, e.g. Europe/Bratislava (default UTC)"}}, "oneOf": [{"required": ["city"], "not": {"anyOf": [{"required": ["latitude"]}, {"required": ["longitude"]}]}}, {"required": ["latitude", "longitude"], "not": {"required": ["city"]}}]})),
      },
      "/api/currency-convert": {
        get: op("convertCurrency", "currencyConvert", {"type": "object", "properties": {"from": {"type": "string"}, "amount": {"type": "number"}, "conversions": {"type": "array", "items": {"type": "object"}}, "sources": {"type": "array", "items": {"type": "object"}}}, "required": ["from", "amount", "conversions", "sources"]}, {"parameters": [{"name": "amount", "in": "query", "required": false, "description": "Non-negative amount to convert (default 1, maximum 1000000000000)", "schema": {"type": "number", "minimum": 0, "maximum": 1000000000000, "default": 1}}, {"name": "from", "in": "query", "required": false, "description": "Source currency or crypto ticker, e.g. EUR, USD, GBP, BTC, ETH, SOL, USDC, USDT (default EUR)", "schema": {"type": "string", "default": "EUR"}}, {"name": "date", "in": "query", "required": false, "description": "Optional historical date YYYY-MM-DD since 1999-01-04; weekends use previous ECB working day", "schema": {"type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"}}, {"name": "to", "in": "query", "required": false, "description": "Comma-separated target currencies, up to 10, e.g. USD,GBP,USDC,BTC (default USD)", "schema": {"type": "string", "default": "USD"}}]}),
        post: op("convertCurrencyPost", "currencyConvert", {"type": "object", "properties": {"from": {"type": "string"}, "amount": {"type": "number"}, "conversions": {"type": "array", "items": {"type": "object"}}, "sources": {"type": "array", "items": {"type": "object"}}}, "required": ["from", "amount", "conversions", "sources"]}, jsonBody({"type": "object", "properties": {"amount": {"type": "number", "minimum": 0, "maximum": 1000000000000, "default": 1, "description": "Non-negative amount to convert (default 1, maximum 1000000000000)"}, "from": {"type": "string", "default": "EUR", "description": "Source currency or crypto ticker, e.g. EUR, USD, GBP, BTC, ETH, SOL, USDC, USDT (default EUR)"}, "date": {"type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$", "description": "Optional historical date YYYY-MM-DD since 1999-01-04; weekends use previous ECB working day"}, "to": {"anyOf": [{"type": "string"}, {"type": "array", "minItems": 1, "maxItems": 10, "items": {"type": "string"}}], "description": "Target currency code or array of up to 10 codes, e.g. [USD, GBP, USDC, BTC] (default USD)"}}})),
      },
      "/api/crypto-analysis": {
        get: op("analyzeCrypto", "cryptoAnalysis", {"type": "object", "properties": {"symbol": {"type": "string"}, "interval": {"type": "string"}, "market": {"type": "object"}, "indicators": {"type": "object"}, "levels": {"type": "object"}, "trend": {"type": "object"}, "derivatives": {"type": ["object", "null"]}, "fearGreed": {"type": ["object", "null"]}}, "required": ["symbol", "interval", "market", "indicators", "trend"]}, {"parameters": [{"name": "symbol", "in": "query", "required": false, "description": "Cryptocurrency ticker or name: BTC, ETH, SOL, XRP, ADA, DOGE, AVAX, DOT, LINK, LTC, BCH, XLM, ATOM, UNI, ARB, OP, SUI, SHIB, PEPE, BNB, TRX (default BTC)", "schema": {"type": "string", "default": "BTC"}}, {"name": "interval", "in": "query", "required": false, "description": "Candlestick interval: 1h, 4h or 1d (default 1d)", "schema": {"type": "string", "enum": ["1h", "4h", "1d"], "default": "1d"}}, {"name": "candles", "in": "query", "required": false, "description": "Number of recent OHLCV candles to include (0-30, default 0)", "schema": {"type": "integer", "minimum": 0, "maximum": 30, "default": 0}}]}),
        post: op("analyzeCryptoPost", "cryptoAnalysis", {"type": "object", "properties": {"symbol": {"type": "string"}, "interval": {"type": "string"}, "market": {"type": "object"}, "indicators": {"type": "object"}, "levels": {"type": "object"}, "trend": {"type": "object"}, "derivatives": {"type": ["object", "null"]}, "fearGreed": {"type": ["object", "null"]}}, "required": ["symbol", "interval", "market", "indicators", "trend"]}, jsonBody({"type": "object", "properties": {"symbol": {"type": "string", "default": "BTC", "description": "Cryptocurrency ticker or name: BTC, ETH, SOL, XRP, ADA, DOGE, AVAX, DOT, LINK, LTC, BCH, XLM, ATOM, UNI, ARB, OP, SUI, SHIB, PEPE, BNB, TRX (default BTC)"}, "interval": {"type": "string", "enum": ["1h", "4h", "1d"], "default": "1d", "description": "Candlestick interval: 1h, 4h or 1d (default 1d)"}, "candles": {"type": "integer", "minimum": 0, "maximum": 30, "default": 0, "description": "Number of recent OHLCV candles to include (0-30, default 0)"}}})),
      },
      "/api/news-search": {
        get: op("searchNews", "newsSearch", {"type": "object", "properties": {"query": {"type": ["string", "null"]}, "totalMatches": {"type": "integer"}, "articles": {"type": "array", "items": {"type": "object"}}, "publishers": {"type": "array", "items": {"type": "object"}}, "sources": {"type": "array", "items": {"type": "object"}}}, "required": ["query", "totalMatches", "articles", "sources"]}, {"parameters": [{"name": "q", "in": "query", "required": false, "description": "Optional topic, company, person or event. Omit to get current top headlines.", "schema": {"type": "string", "minLength": 2, "maxLength": 200}}, {"name": "category", "in": "query", "required": false, "description": "News category (default top). When combined with q, narrows the search to this category.", "schema": {"type": "string", "enum": ["top", "world", "business", "technology", "science", "health", "crypto"], "default": "top"}}, {"name": "lang", "in": "query", "required": false, "description": "Language code (default en)", "schema": {"type": "string", "enum": ["en", "sk", "cs", "de", "fr", "es", "it", "pt", "pl", "nl", "ja", "uk"], "default": "en"}}, {"name": "limit", "in": "query", "required": false, "description": "Maximum number of grouped news stories (1-20, default 10)", "schema": {"type": "integer", "minimum": 1, "maximum": 20, "default": 10}}, {"name": "sinceHours", "in": "query", "required": false, "description": "Only include articles published within this many hours (1-720, default 168)", "schema": {"type": "integer", "minimum": 1, "maximum": 720, "default": 168}}, {"name": "sort", "in": "query", "required": false, "description": "relevance (provider ranking) or newest (default relevance)", "schema": {"type": "string", "enum": ["relevance", "newest"]}}]}),
        post: op("searchNewsPost", "newsSearch", {"type": "object", "properties": {"query": {"type": ["string", "null"]}, "totalMatches": {"type": "integer"}, "articles": {"type": "array", "items": {"type": "object"}}, "publishers": {"type": "array", "items": {"type": "object"}}, "sources": {"type": "array", "items": {"type": "object"}}}, "required": ["query", "totalMatches", "articles", "sources"]}, jsonBody({"type": "object", "properties": {"q": {"type": "string", "minLength": 2, "maxLength": 200, "description": "Optional topic, company, person or event. Omit to get current top headlines."}, "category": {"type": "string", "enum": ["top", "world", "business", "technology", "science", "health", "crypto"], "default": "top", "description": "News category (default top). When combined with q, narrows the search to this category."}, "lang": {"type": "string", "enum": ["en", "sk", "cs", "de", "fr", "es", "it", "pt", "pl", "nl", "ja", "uk"], "default": "en", "description": "Language code (default en)"}, "limit": {"type": "integer", "minimum": 1, "maximum": 20, "default": 10, "description": "Maximum number of grouped news stories (1-20, default 10)"}, "sinceHours": {"type": "integer", "minimum": 1, "maximum": 720, "default": 168, "description": "Only include articles published within this many hours (1-720, default 168)"}, "sort": {"type": "string", "enum": ["relevance", "newest"], "description": "relevance (provider ranking) or newest (default relevance)"}}})),
      },
      "/api/prediction-markets": {
        get: op("searchPredictionMarkets", "predictionMarkets", {"type": "object", "properties": {"query": {"type": ["string", "null"]}, "totalMatches": {"type": "integer"}, "markets": {"type": "array", "items": {"type": "object"}}, "matchedMarkets": {"type": "array", "items": {"type": "object"}}, "sources": {"type": "array", "items": {"type": "object"}}}, "required": ["query", "totalMatches", "markets", "sources"]}, {"parameters": [{"name": "q", "in": "query", "required": false, "description": "Optional topic to search, e.g. bitcoin, election or artificial intelligence. Omit for trending markets.", "schema": {"type": "string", "minLength": 2, "maxLength": 120}}, {"name": "source", "in": "query", "required": false, "description": "Prediction market provider (default all)", "schema": {"type": "string", "enum": ["all", "polymarket", "manifold"], "default": "all"}}, {"name": "limit", "in": "query", "required": false, "description": "Maximum number of markets returned (1-20, default 6)", "schema": {"type": "integer", "minimum": 1, "maximum": 20, "default": 6}}, {"name": "sort", "in": "query", "required": false, "description": "Sort by 24-hour volume, liquidity, earliest closing time or 24-hour probability change", "schema": {"type": "string", "enum": ["volume24h", "liquidity", "ending", "movers"], "default": "volume24h"}}, {"name": "minLiquidity", "in": "query", "required": false, "description": "Minimum liquidity in the provider's own currency (Polymarket USD, Manifold MANA)", "schema": {"type": "number", "minimum": 0, "maximum": 1000000000}}, {"name": "includeMultipleChoice", "in": "query", "required": false, "description": "Include Manifold multiple-choice markets and their answers (default false). Polymarket individual market outcomes are always included.", "schema": {"type": "boolean", "default": false}}, {"name": "slug", "in": "query", "required": false, "description": "Exact Polymarket market slug, including closed markets. Cannot be combined with q.", "schema": {"type": "string", "pattern": "^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$"}}]}),
        post: op("searchPredictionMarketsPost", "predictionMarkets", {"type": "object", "properties": {"query": {"type": ["string", "null"]}, "totalMatches": {"type": "integer"}, "markets": {"type": "array", "items": {"type": "object"}}, "matchedMarkets": {"type": "array", "items": {"type": "object"}}, "sources": {"type": "array", "items": {"type": "object"}}}, "required": ["query", "totalMatches", "markets", "sources"]}, jsonBody({"type": "object", "properties": {"q": {"type": "string", "minLength": 2, "maxLength": 120, "description": "Optional topic to search, e.g. bitcoin, election or artificial intelligence. Omit for trending markets."}, "source": {"type": "string", "enum": ["all", "polymarket", "manifold"], "default": "all", "description": "Prediction market provider (default all)"}, "limit": {"type": "integer", "minimum": 1, "maximum": 20, "default": 6, "description": "Maximum number of markets returned (1-20, default 6)"}, "sort": {"type": "string", "enum": ["volume24h", "liquidity", "ending", "movers"], "default": "volume24h", "description": "Sort by 24-hour volume, liquidity, earliest closing time or 24-hour probability change"}, "minLiquidity": {"type": "number", "minimum": 0, "maximum": 1000000000, "description": "Minimum liquidity in the provider's own currency (Polymarket USD, Manifold MANA)"}, "includeMultipleChoice": {"type": "boolean", "default": false, "description": "Include Manifold multiple-choice markets and their answers (default false). Polymarket individual market outcomes are always included."}, "slug": {"type": "string", "pattern": "^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$", "description": "Exact Polymarket market slug, including closed markets. Cannot be combined with q."}}})),
      },
      "/api/crypto-briefing": {
        get: op("getCryptoBriefing", "cryptoBriefing", {"type": "object", "properties": {"symbols": {"type": "array", "items": {"type": "string"}}, "highlights": {"type": "array", "items": {"type": "string"}}, "breadth": {"type": "object"}, "assets": {"type": "array", "items": {"type": "object"}}, "news": {"type": "array", "items": {"type": "object"}}, "newsSentiment": {"type": "object"}, "fearGreed": {"type": ["object", "null"]}, "derivatives": {"type": ["object", "null"]}, "predictionMarkets": {"type": "array", "items": {"type": "object"}}}, "required": ["symbols", "highlights", "assets", "news", "sources"]}, {"parameters": [{"name": "symbols", "in": "query", "required": false, "description": "1 to 5 comma-separated cryptocurrencies: BTC, ETH, SOL, XRP, ADA, DOGE, AVAX, DOT, LINK, LTC, BNB, SUI (default BTC,ETH,SOL)", "schema": {"type": "string", "default": "BTC,ETH,SOL"}}, {"name": "limit", "in": "query", "required": false, "description": "Maximum number of news stories (1-15, default 8)", "schema": {"type": "integer", "minimum": 1, "maximum": 15, "default": 8}}, {"name": "sinceHours", "in": "query", "required": false, "description": "Only include news published within this many hours (1-168, default 48)", "schema": {"type": "integer", "minimum": 1, "maximum": 168, "default": 48}}]}),
        post: op("getCryptoBriefingPost", "cryptoBriefing", {"type": "object", "properties": {"symbols": {"type": "array", "items": {"type": "string"}}, "highlights": {"type": "array", "items": {"type": "string"}}, "breadth": {"type": "object"}, "assets": {"type": "array", "items": {"type": "object"}}, "news": {"type": "array", "items": {"type": "object"}}, "newsSentiment": {"type": "object"}, "fearGreed": {"type": ["object", "null"]}, "derivatives": {"type": ["object", "null"]}, "predictionMarkets": {"type": "array", "items": {"type": "object"}}}, "required": ["symbols", "highlights", "assets", "news", "sources"]}, jsonBody({"type": "object", "properties": {"symbols": {"anyOf": [{"type": "string"}, {"type": "array", "minItems": 1, "maxItems": 5, "items": {"type": "string"}}], "description": "1 to 5 comma-separated cryptocurrencies: BTC, ETH, SOL, XRP, ADA, DOGE, AVAX, DOT, LINK, LTC, BNB, SUI (default BTC,ETH,SOL). An array of tickers is also accepted."}, "limit": {"type": "integer", "minimum": 1, "maximum": 15, "default": 8, "description": "Maximum number of news stories (1-15, default 8)"}, "sinceHours": {"type": "integer", "minimum": 1, "maximum": 168, "default": 48, "description": "Only include news published within this many hours (1-168, default 48)"}}})),
      },
      "/api/github-releases": {
        get: op("getGithubReleases", "githubReleases", githubReleases, {
          parameters: [
            { name: "repo", in: "query", required: true, description: "Public GitHub repository as owner/name or URL", schema: { type: "string" } },
            { name: "limit", in: "query", required: false, description: "Max releases to return (1-15, default 5)", schema: { type: "integer", minimum: 1, maximum: 15 } },
            { name: "includePrereleases", in: "query", required: false, description: "Include prereleases (default false)", schema: { type: "boolean" } },
          ],
        }),
        post: op("getGithubReleasesPost", "githubReleases", githubReleases, jsonBody({ type: "object", properties: { repo: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 15 }, includePrereleases: { type: "boolean" } }, required: ["repo"] })),
      },
    },
  };
}

export function buildLlmsTxt(origin: string, payTo?: string): string {
  const endpoints: Array<{ path: string; methods: string; key: keyof typeof PAID_ROUTES; mcp: string }> = [
    { path: "/api/md", methods: "GET, POST", key: "md", mcp: "fetch_markdown" },
    { path: "/api/page-meta", methods: "GET, POST", key: "pageMeta", mcp: "extract_page_meta" },
    { path: "/api/validate", methods: "POST", key: "validate", mcp: "validate_data" },
    { path: "/api/dns", methods: "GET, POST", key: "dns", mcp: "dns_lookup" },
    { path: "/api/mcp-audit", methods: "GET, POST", key: "mcpAudit", mcp: "audit_mcp_package" },
    { path: "/api/web-security", methods: "GET, POST", key: "webSecurity", mcp: "audit_web_security" },
    { path: "/api/extract-data", methods: "GET, POST", key: "extractData", mcp: "extract_structured_data" },
    { path: "/api/base-peek", methods: "GET, POST", key: "basePeek", mcp: "peek_base_onchain" },
    { path: "/api/token-safety", methods: "GET, POST", key: "tokenSafety", mcp: "check_token_safety" },
    { path: "/api/gas-quote", methods: "GET, POST", key: "gasQuote", mcp: "estimate_gas_quote" },
    { path: "/api/github-audit", methods: "GET, POST", key: "githubAudit", mcp: "audit_github_repo" },
    { path: "/api/openapi-lint", methods: "GET, POST", key: "openapiLint", mcp: "lint_openapi_spec" },
    { path: "/api/sitemap-crawl", methods: "GET, POST", key: "sitemapCrawl", mcp: "crawl_sitemap" },
    { path: "/api/page-diff", methods: "GET, POST", key: "pageDiff", mcp: "diff_pages" },
    { path: "/api/rss-digest", methods: "GET, POST", key: "rssDigest", mcp: "parse_rss_feed" },
    { path: "/api/base-tx-decode", methods: "GET, POST", key: "baseTxDecode", mcp: "decode_base_tx" },
    { path: "/api/ens-resolve", methods: "GET, POST", key: "ensResolve", mcp: "resolve_ens_name" },
    { path: "/api/domain-intel", methods: "GET, POST", key: "domainIntel", mcp: "inspect_domain_intel" },
    { path: "/api/jwt-inspect", methods: "POST", key: "jwtInspect", mcp: "inspect_jwt" },
    { path: "/api/cron-explain", methods: "GET, POST", key: "cronExplain", mcp: "explain_cron" },
    { path: "/api/base-balances", methods: "GET, POST", key: "baseBalances", mcp: "check_base_balances" },
    { path: "/api/http-probe", methods: "GET, POST", key: "httpProbe", mcp: "probe_http_endpoint" },
    { path: "/api/email-auth", methods: "GET, POST", key: "emailAuth", mcp: "audit_email_auth" },
    { path: "/api/ai-readiness", methods: "GET, POST", key: "aiReadiness", mcp: "audit_ai_readiness" },
    { path: "/api/x402-audit", methods: "GET, POST", key: "x402Audit", mcp: "audit_x402_endpoint" },
    { path: "/api/chain-tvl", methods: "GET, POST", key: "chainTvl", mcp: "get_chain_tvl" },
    { path: "/api/tech-stack", methods: "GET, POST", key: "techStack", mcp: "detect_tech_stack" },
    { path: "/api/contract-info", methods: "GET, POST", key: "contractInfo", mcp: "inspect_base_contract" },
    { path: "/api/dex-quote", methods: "GET, POST", key: "dexQuote", mcp: "get_dex_quote" },
    { path: "/api/ssl-audit", methods: "GET, POST", key: "sslAudit", mcp: "audit_ssl_tls" },
    { path: "/api/whois-rdap", methods: "GET, POST", key: "whoisRdap", mcp: "whois_rdap_lookup" },
    { path: "/api/github-releases", methods: "GET, POST", key: "githubReleases", mcp: "get_github_releases" },
    { path: "/api/full-site-audit", methods: "GET, POST", key: "fullSiteAudit", mcp: "full_site_audit" },
    { path: "/api/wallet-forensics", methods: "GET, POST", key: "walletForensics", mcp: "wallet_forensics" },
    { path: "/api/deep-repo-audit", methods: "GET, POST", key: "deepRepoAudit", mcp: "deep_repo_audit" },
    { path: "/api/dependency-vulns", methods: "GET, POST", key: "dependencyVulns", mcp: "scan_dependency_vulns" },
    { path: "/api/knowledge-search", methods: "GET, POST", key: "knowledgeSearch", mcp: "search_knowledge" },
    { path: "/api/weather", methods: "GET, POST", key: "weather", mcp: "get_weather_forecast" },
    { path: "/api/currency-convert", methods: "GET, POST", key: "currencyConvert", mcp: "convert_currency" },
    { path: "/api/crypto-analysis", methods: "GET, POST", key: "cryptoAnalysis", mcp: "analyze_crypto_market" },
    { path: "/api/news-search", methods: "GET, POST", key: "newsSearch", mcp: "search_news" },
    { path: "/api/prediction-markets", methods: "GET, POST", key: "predictionMarkets", mcp: "search_prediction_markets" },
    { path: "/api/crypto-briefing", methods: "GET, POST", key: "cryptoBriefing", mcp: "get_crypto_briefing" },
  ];

  const lines = [
    "# Agent Utils x402 API",
    "",
    "> Pay-per-request micro-API and Streamable HTTP MCP server for AI agents. 43 live utilities (including 3 premium composite reports at $0.08–$0.15) paid per call in USDC on Base (eip155:8453) via x402 v2. Zero API keys, zero signup, instant EIP-3009 settlement.",
    "",
    "## Payment & Protocol",
    "- Protocol: x402 v2 (HTTP 402 + base64 PAYMENT-REQUIRED / PAYMENT-SIGNATURE / PAYMENT-RESPONSE headers)",
    "- Network: Base Mainnet (eip155:8453)",
    "- Asset: USDC (0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913)",
    ...(payTo ? [`- PayTo: ${payTo}`] : []),
    "- Price range: $0.002 to $0.15 USDC per request (premium composite reports: $0.08–$0.15)",
    `- MCP Endpoint (Streamable HTTP JSON-RPC 2.0): ${origin}/mcp (tools/list is free; tools/call uses x402 v2)`,
    "",
    "## Discovery",
    `- [OpenAPI 3.1 Specification](${origin}/openapi.json): Full machine-readable schema with x-payment-info`,
    `- [x402 Well-Known Manifest](${origin}/.well-known/x402): List of all 43 paid resource URLs`,
    `- [A2A Agent Card](${origin}/.well-known/agent.json): Agent2Agent discovery card listing all 43 skills & x402 v2 payment metadata`,
    `- [Service Overview](${origin}/): JSON/HTML catalog of all endpoints`,
    `- [Healthcheck](${origin}/health): Free live status check`,
    "",
    "## Paid Endpoints (43 Tools)",
    ...endpoints.map((ep) => {
      const cfg = PAID_ROUTES[ep.key];
      return `- [${ep.path}](${origin}${ep.path}) (${ep.methods}, ${cfg.priceUsd} USDC, MCP: \`${ep.mcp}\`): ${cfg.description}`;
    }),
    "",
  ];
  return lines.join("\n");
}

export function buildRobotsTxt(origin: string): string {
  return [
    "User-agent: *",
    "Allow: /",
    "",
    `Sitemap: ${origin}/sitemap.xml`,
    "",
    `# AI Agent Discovery`,
    `# llms.txt: ${origin}/llms.txt`,
    `# OpenAPI: ${origin}/openapi.json`,
    `# x402: ${origin}/.well-known/x402`,
    `# A2A Agent Card: ${origin}/.well-known/agent.json`,
    "",
  ].join("\n");
}

export function buildSitemapXml(origin: string): string {
  const urls = [
    { loc: `${origin}/`, priority: "1.0" },
    { loc: `${origin}/llms.txt`, priority: "0.9" },
    { loc: `${origin}/openapi.json`, priority: "0.9" },
    { loc: `${origin}/.well-known/x402`, priority: "0.9" },
    { loc: `${origin}/.well-known/agent.json`, priority: "0.9" },
  ];
  const entries = urls
    .map((u) => `  <url><loc>${u.loc}</loc><priority>${u.priority}</priority></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}

const CATALOG_TOOLS: Array<{ path: string; mcp: string; key: keyof typeof PAID_ROUTES; short: string }> = [
  { path: "/api/md", mcp: "fetch_markdown", key: "md", short: "Clean HTML-to-Markdown web reader" },
  { path: "/api/page-meta", mcp: "extract_page_meta", key: "pageMeta", short: "SEO title, OG, Twitter cards & head links" },
  { path: "/api/validate", mcp: "validate_data", key: "validate", short: "IBAN, EAN, Email+MX & JSON Schema validator" },
  { path: "/api/dns", mcp: "dns_lookup", key: "dns", short: "DNS-over-HTTPS records + SPF/DMARC check" },
  { path: "/api/mcp-audit", mcp: "audit_mcp_package", key: "mcpAudit", short: "npm MCP package supply-chain risk audit" },
  { path: "/api/web-security", mcp: "audit_web_security", key: "webSecurity", short: "HTTP security headers, HSTS & TLS grade" },
  { path: "/api/extract-data", mcp: "extract_structured_data", key: "extractData", short: "JSON-LD, HTML tables, feeds & contacts" },
  { path: "/api/base-peek", mcp: "peek_base_onchain", key: "basePeek", short: "Base address ETH/USDC balance or tx lookup" },
  { path: "/api/token-safety", mcp: "check_token_safety", key: "tokenSafety", short: "Multi-chain rug-pull & honeypot risk score" },
  { path: "/api/gas-quote", mcp: "estimate_gas_quote", key: "gasQuote", short: "Live USD gas quote across Base/ETH/Arb/OP/Poly" },
  { path: "/api/github-audit", mcp: "audit_github_repo", key: "githubAudit", short: "GitHub repo health, license & activity score" },
  { path: "/api/openapi-lint", mcp: "lint_openapi_spec", key: "openapiLint", short: "OpenAPI 3.x & AI-agent readiness linter" },
  { path: "/api/sitemap-crawl", mcp: "crawl_sitemap", key: "sitemapCrawl", short: "robots.txt & sitemap.xml URL extractor" },
  { path: "/api/page-diff", mcp: "diff_pages", key: "pageDiff", short: "Unified line diff & similarity for pages/text" },
  { path: "/api/rss-digest", mcp: "parse_rss_feed", key: "rssDigest", short: "Clean JSON digest from RSS & Atom feeds" },
  { path: "/api/base-tx-decode", mcp: "decode_base_tx", key: "baseTxDecode", short: "Base mainnet tx decoder + ERC-20 transfers" },
  { path: "/api/ens-resolve", mcp: "resolve_ens_name", key: "ensResolve", short: "Forward & reverse .eth / .base.eth resolver" },
  { path: "/api/domain-intel", mcp: "inspect_domain_intel", key: "domainIntel", short: "RDAP domain age, registrar, DNS & risk signals" },
  { path: "/api/jwt-inspect", mcp: "inspect_jwt", key: "jwtInspect", short: "JWT header/claims decoder & security warnings" },
  { path: "/api/cron-explain", mcp: "explain_cron", key: "cronExplain", short: "Cron validator, explainer & next UTC runs" },
  { path: "/api/base-balances", mcp: "check_base_balances", key: "baseBalances", short: "Batched Base ETH+USDC/WETH/cbBTC/DAI/USDbC portfolio" },
  { path: "/api/http-probe", mcp: "probe_http_endpoint", key: "httpProbe", short: "HTTP status, latency, redirect chain, CORS & x402 probe" },
  { path: "/api/email-auth", mcp: "audit_email_auth", key: "emailAuth", short: "Full SPF/DMARC/DKIM/MTA-STS/BIMI email deliverability & spoofing audit" },
  { path: "/api/ai-readiness", mcp: "audit_ai_readiness", key: "aiReadiness", short: "AI crawler robots.txt, llms.txt, JSON-LD & x402/A2A readiness audit" },
  { path: "/api/x402-audit", mcp: "audit_x402_endpoint", key: "x402Audit", short: "x402 v1/v2 endpoint compliance, bazaar schema & pricing auditor" },
  { path: "/api/chain-tvl", mcp: "get_chain_tvl", key: "chainTvl", short: "Live DefiLlama blockchain TVL rankings, market share & chain lookup" },
  { path: "/api/tech-stack", mcp: "detect_tech_stack", key: "techStack", short: "Website tech stack, CDN, framework, CMS & analytics fingerprinter" },
  { path: "/api/contract-info", mcp: "inspect_base_contract", key: "contractInfo", short: "Base smart contract bytecode, EIP-1967 proxy, ERC-20/721 & Blockscout ABI inspector" },
  { path: "/api/dex-quote", mcp: "get_dex_quote", key: "dexQuote", short: "Live multi-chain DEX price, USD liquidity, volume & txns quote via DexScreener" },
  { path: "/api/ssl-audit", mcp: "audit_ssl_tls", key: "sslAudit", short: "SSL/TLS, HSTS, HTTP->HTTPS redirect & crt.sh Certificate Transparency audit" },
  { path: "/api/whois-rdap", mcp: "whois_rdap_lookup", key: "whoisRdap", short: "Authoritative WHOIS/RDAP domain registration, registrar, expiry & DNSSEC lookup" },
  { path: "/api/github-releases", mcp: "get_github_releases", key: "githubReleases", short: "GitHub repository release history, latest tag & release cadence" },
  { path: "/api/full-site-audit", mcp: "full_site_audit", key: "fullSiteAudit", short: "[Premium] Full site audit: HTTP, SSL, security, DNS/email, stack, SEO & AI readiness" },
  { path: "/api/wallet-forensics", mcp: "wallet_forensics", key: "walletForensics", short: "[Premium] Base wallet forensics: balances, USD value, tx history, counterparties & trust score" },
  { path: "/api/deep-repo-audit", mcp: "deep_repo_audit", key: "deepRepoAudit", short: "[Premium] Deep GitHub repo & supply-chain audit: health, releases, CI, security & MCP/x402 signals" },
  { path: "/api/dependency-vulns", mcp: "scan_dependency_vulns", key: "dependencyVulns", short: "OSV dependency vulnerability & malicious package scanner with fixed versions" },
  { path: "/api/knowledge-search", mcp: "search_knowledge", key: "knowledgeSearch", short: "Cited research search across Wikipedia, Hacker News & arXiv" },
  { path: "/api/weather", mcp: "get_weather_forecast", key: "weather", short: "Worldwide current weather and 7-day forecasts by city or coordinates" },
  { path: "/api/currency-convert", mcp: "convert_currency", key: "currencyConvert", short: "Current and historical fiat and cryptocurrency conversion" },
  { path: "/api/crypto-analysis", mcp: "analyze_crypto_market", key: "cryptoAnalysis", short: "Crypto technical analysis, volatility, perpetual funding and market sentiment" },
  { path: "/api/news-search", mcp: "search_news", key: "newsSearch", short: "Latest multilingual news search with deduplicated stories and source links" },
  { path: "/api/prediction-markets", mcp: "search_prediction_markets", key: "predictionMarkets", short: "Polymarket and Manifold prediction market odds, volume and liquidity" },
  { path: "/api/crypto-briefing", mcp: "get_crypto_briefing", key: "cryptoBriefing", short: "Combined crypto prices, asset-linked news, sentiment, funding and prediction odds" },
];

export function buildAgentCard(origin: string, payTo?: string) {
  return {
    name: "Agent Utils x402 API & MCP",
    description:
      "Pay-per-request micro-API and Streamable HTTP MCP server offering 43 live web, security, developer, and Base/DeFi utilities paid in USDC on Base (eip155:8453) via x402 v2. Zero API keys or signup required.",
    url: origin,
    version: OPENAPI_VERSION,
    protocolVersion: "0.2.0",
    capabilities: {
      streaming: false,
      pushNotifications: false,
      stateTransitionHistory: false,
    },
    defaultInputModes: ["application/json", "text/plain"],
    defaultOutputModes: ["application/json"],
    authentication: {
      schemes: ["x402-v2-base-usdc"],
    },
    mcp: {
      transport: "streamable-http",
      url: `${origin}/mcp`,
    },
    payment: {
      protocol: "x402",
      version: 2,
      network: "eip155:8453",
      asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      payTo: payTo || "0x0c6ebca299ffee8114cdbf896aebdda376027df8",
      facilitator: "https://facilitator.payai.network",
    },
    skills: CATALOG_TOOLS.map((t) => {
      const cfg = PAID_ROUTES[t.key];
      return {
        id: t.mcp,
        name: t.short,
        description: cfg.description,
        tags: cfg.tags ?? [],
        endpoint: `${origin}${t.path}`,
        priceUsd: cfg.priceUsd,
      };
    }),
  };
}

export function buildLandingHtml(origin: string, service: string, network: string, payTo?: string): string {
  const mcpUrl = `${origin}/mcp`;
  const mcpSnippet = JSON.stringify({ mcpServers: { "agent-utils-x402": { url: mcpUrl } } }, null, 2);
  const premiumTools = CATALOG_TOOLS.filter((t) => PAID_ROUTES[t.key].tags?.includes("premium"));
  const standardTools = CATALOG_TOOLS.filter((t) => !PAID_ROUTES[t.key].tags?.includes("premium"));
  const mkRows = (list: typeof CATALOG_TOOLS) =>
    list
      .map(
        (t) =>
          `<tr><td>${t.path}</td><td>${t.mcp}</td><td class="p">${PAID_ROUTES[t.key].priceUsd}</td><td>${t.short}</td></tr>`
      )
      .join("");
  const premiumRows = mkRows(premiumTools);
  const rows = mkRows(standardTools);
  const x402ScanUrl = origin === "https://x402-agent-utils.quantmesh.workers.dev"
    ? "https://www.x402scan.com/server/e495a399-5ff5-427c-aaf3-ae555a79ef55"
    : "https://www.x402scan.com/resources/register";
  const settledUrl = payTo ? `https://settled.tools/?wallet=${encodeURIComponent(payTo)}` : "https://settled.tools";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${service} — x402 Micro-API &amp; MCP</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#0f172a;--mut:#475569;--card:#f8fafc;--bd:#e2e8f0;--ac:#2563eb;--ok:#16a34a}
@media(prefers-color-scheme:dark){:root{--bg:#0b1120;--fg:#e2e8f0;--mut:#94a3b8;--card:#111827;--bd:#1e293b;--ac:#60a5fa;--ok:#22c55e}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.55 system-ui,-apple-system,sans-serif}
main{max-width:960px;margin:0 auto;padding:2rem 1rem 3rem}
h1{margin:0 0 .4rem;font-size:1.85rem;letter-spacing:-.02em}
.sub{color:var(--mut);margin:0 0 1.2rem}
.badges{display:flex;flex-wrap:wrap;gap:.5rem;margin:0 0 1.5rem}
.b{font-size:.8rem;padding:.2rem .6rem;border-radius:999px;border:1px solid var(--bd);background:var(--card)}
.live{border-color:var(--ok);color:var(--ok);font-weight:600}
.box{background:var(--card);border:1px solid var(--bd);border-radius:10px;padding:1rem;margin:0 0 1.5rem}
pre{margin:.5rem 0 0;padding:.75rem;border-radius:8px;background:rgba(127,127,127,.1);overflow-x:auto;font:13px/1.45 ui-monospace,SFMono-Regular,monospace}
code{font:13px/1.35 ui-monospace,SFMono-Regular,monospace}
table{width:100%;border-collapse:collapse;margin:.5rem 0 1.5rem;font-size:.92rem}
th,td{text-align:left;padding:.55rem .5rem;border-bottom:1px solid var(--bd);vertical-align:top}
th{color:var(--mut);font-weight:600;font-size:.82rem;text-transform:uppercase;letter-spacing:.03em}
.p{font-weight:600;white-space:nowrap}
.links{display:flex;flex-wrap:wrap;gap:.75rem 1.2rem;font-size:.9rem}
a{color:var(--ac);text-decoration:none}a:hover{text-decoration:underline}
</style>
</head>
<body>
<main>
<h1>${service}</h1>
<p class="sub">Pay-Per-Request Micro-API &amp; MCP Server (Base USDC via x402 v2) — 43 live utilities for AI agents &amp; developers, including 3 Premium Deep-Dive Composite Reports ($0.08–$0.15 USDC).</p>
<div class="badges">
<span class="b live">&#9679; LIVE</span>
<span class="b">0 API Keys Needed</span>
<span class="b">43 Tools ($0.002–$0.15)</span>
<span class="b">Network: ${network}</span>
<span class="b">Streamable HTTP MCP</span>
</div>
<section class="box">
<strong>1-Click MCP Config (Cursor / Claude Desktop)</strong>
<pre><code>${mcpSnippet}</code></pre>
</section>
<h2>Premium Deep-Dive / Composite Reports ($0.08 – $0.15 USDC)</h2>
<table>
<thead><tr><th>Endpoint</th><th>MCP Tool</th><th>Price (USDC)</th><th>Description</th></tr></thead>
<tbody>${premiumRows}</tbody>
</table>
<h2>Standard Agent Utilities ($0.002 – $0.015 USDC)</h2>
<table>
<thead><tr><th>Endpoint</th><th>MCP Tool</th><th>Price (USDC)</th><th>Description</th></tr></thead>
<tbody>${rows}</tbody>
</table>
<nav class="links">
<a href="/openapi.json">OpenAPI 3.1</a>
<a href="/.well-known/x402">/.well-known/x402</a>
<a href="/.well-known/agent.json">/.well-known/agent.json</a>
<a href="/llms.txt">/llms.txt</a>
<a href="/sitemap.xml">/sitemap.xml</a>
<a href="/health">/health</a>
<a href="/?format=json">JSON Overview</a>
<a href="${x402ScanUrl}" rel="noopener">x402scan</a>
<a href="${settledUrl}" rel="noopener">settled.tools</a>
</nav>
</main>
</body>
</html>`;
}
