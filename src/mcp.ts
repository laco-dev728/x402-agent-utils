import type { Context } from "hono";
import type { Env, PaidRouteConfig } from "./types";
import { PAID_ROUTES } from "./routesConfig";
import {
  buildPaymentRequired,
  create402Response,
  encodeBase64Json,
  settleWithFacilitator,
  verifyIncomingPayment,
} from "./x402";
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
import { auditGithubRepo } from "./tools/githubAudit";
import { lintOpenApi } from "./tools/openapiLint";
import { crawlSitemap } from "./tools/sitemapCrawl";
import { diffPages } from "./tools/pageDiff";
import { parseRssFeed } from "./tools/rssDigest";
import { decodeBaseTx } from "./tools/baseTxDecode";
import { resolveEnsName } from "./tools/ensResolve";
import { inspectDomainIntel } from "./tools/domainIntel";
import { inspectJwt } from "./tools/jwtInspect";
import { explainCron } from "./tools/cronExplain";
import { checkBaseBalances } from "./tools/baseBalances";
import { probeHttpEndpoint } from "./tools/httpProbe";
import { auditEmailAuth } from "./tools/emailAuth";
import { auditAiReadiness } from "./tools/aiReadiness";
import { auditX402Endpoint } from "./tools/x402Audit";
import { getChainTvl } from "./tools/chainTvl";
import { detectTechStack } from "./tools/techStack";
import { inspectBaseContract } from "./tools/contractInfo";
import { getDexQuote } from "./tools/dexQuote";
import { auditSslTls } from "./tools/sslAudit";
import { lookupDomainRdap } from "./tools/whoisRdap";
import { getGithubReleases } from "./tools/githubReleases";
import { runFullSiteAudit } from "./tools/fullSiteAudit";
import { runWalletForensics } from "./tools/walletForensics";
import { runDeepRepoAudit } from "./tools/deepRepoAudit";
import { scanDependencyVulns, DependencyVulnsInputError } from "./tools/dependencyVulns";
import { searchKnowledge, KnowledgeSearchInputError } from "./tools/knowledgeSearch";
import { getWeather, WeatherInputError } from "./tools/weather";
import { convertCurrency, CurrencyConvertInputError } from "./tools/currencyConvert";
import { analyzeCrypto, CryptoAnalysisInputError } from "./tools/cryptoAnalysis";
import { searchNews, NewsSearchInputError } from "./tools/newsSearch";
import { searchPredictionMarkets, PredictionMarketsInputError } from "./tools/predictionMarkets";
import { getCryptoBriefing, CryptoBriefingInputError } from "./tools/cryptoBriefing";
import { SsrfError } from "./ssrf";

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const MCP_TOOLS = [
  {
    name: "fetch_markdown",
    description: `${PAID_ROUTES.md.description} Price: ${PAID_ROUTES.md.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Public http(s) URL to fetch and convert to Markdown" },
        maxChars: { type: "integer", description: "Optional max output characters (500-200000, default 50000)" },
      },
      required: ["url"],
    },
    annotations: { priceUsd: PAID_ROUTES.md.priceUsd, x402Version: 2 },
  },
  {
    name: "extract_page_meta",
    description: `${PAID_ROUTES.pageMeta.description} Price: ${PAID_ROUTES.pageMeta.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Public http(s) URL to inspect" },
        maxLinks: { type: "integer", description: "Optional max extracted links (1-200, default 50)" },
      },
      required: ["url"],
    },
    annotations: { priceUsd: PAID_ROUTES.pageMeta.priceUsd, x402Version: 2 },
  },
  {
    name: "validate_data",
    description: `${PAID_ROUTES.validate.description} Price: ${PAID_ROUTES.validate.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["iban", "ean", "email", "json_schema"] },
        value: { description: "Value to validate (string for iban/ean/email, any JSON for json_schema)" },
        checkMx: { type: "boolean", description: "For email: also verify MX DNS records via Cloudflare DoH" },
        schema: { type: "object", description: "For json_schema: JSON Schema object to validate against" },
      },
      required: ["type", "value"],
    },
    annotations: { priceUsd: PAID_ROUTES.validate.priceUsd, x402Version: 2 },
  },
  {
    name: "dns_lookup",
    description: `${PAID_ROUTES.dns.description} Price: ${PAID_ROUTES.dns.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        domain: { type: "string", description: "Domain name to query (e.g. cloudflare.com)" },
        types: {
          type: "array",
          items: { type: "string", enum: ["A", "AAAA", "MX", "TXT", "CNAME", "NS"] },
          description: "DNS record types to fetch (default: A, AAAA, MX, TXT, NS)",
        },
        checkEmailAuth: { type: "boolean", description: "Also inspect SPF and DMARC policies (default true)" },
      },
      required: ["domain"],
    },
    annotations: { priceUsd: PAID_ROUTES.dns.priceUsd, x402Version: 2 },
  },
  {
    name: "audit_mcp_package",
    description: `${PAID_ROUTES.mcpAudit.description} Price: ${PAID_ROUTES.mcpAudit.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        package: { type: "string", description: "npm package name (e.g. @modelcontextprotocol/server-filesystem or lodash)" },
        version: { type: "string", description: "Optional semver version or dist-tag (default: latest)" },
      },
      required: ["package"],
    },
    annotations: { priceUsd: PAID_ROUTES.mcpAudit.priceUsd, x402Version: 2 },
  },
  {
    name: "audit_web_security",
    description: `${PAID_ROUTES.webSecurity.description} Price: ${PAID_ROUTES.webSecurity.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Public http(s) URL to audit for HTTPS, security headers, robots/sitemap, and SPF/DMARC/CAA" },
      },
      required: ["url"],
    },
    annotations: { priceUsd: PAID_ROUTES.webSecurity.priceUsd, x402Version: 2 },
  },
  {
    name: "extract_structured_data",
    description: `${PAID_ROUTES.extractData.description} Price: ${PAID_ROUTES.extractData.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Public http(s) URL to extract JSON-LD, HTML tables, RSS/Atom feeds, emails, and social links from" },
      },
      required: ["url"],
    },
    annotations: { priceUsd: PAID_ROUTES.extractData.priceUsd, x402Version: 2 },
  },
  {
    name: "peek_base_onchain",
    description: `${PAID_ROUTES.basePeek.description} Price: ${PAID_ROUTES.basePeek.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        address: { type: "string", description: "Base EVM address (0x + 40 hex chars)" },
        tx: { type: "string", description: "Base transaction hash (0x + 64 hex chars)" },
      },
    },
    annotations: { priceUsd: PAID_ROUTES.basePeek.priceUsd, x402Version: 2 },
  },
  {
    name: "check_token_safety",
    description: `${PAID_ROUTES.tokenSafety.description} Price: ${PAID_ROUTES.tokenSafety.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        address: {
          type: "string",
          description: "EVM token contract address (0x + 40 hex chars)",
        },
        chain: {
          type: "string",
          description: "Chain name or ID: base (8453, default), ethereum (1), arbitrum (42161), optimism (10), polygon (137), bsc (56)",
        },
      },
      required: ["address"],
    },
    annotations: { priceUsd: PAID_ROUTES.tokenSafety.priceUsd, x402Version: 2 },
  },
  {
    name: "estimate_gas_quote",
    description: `${PAID_ROUTES.gasQuote.description} Price: ${PAID_ROUTES.gasQuote.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        chain: {
          type: "string",
          description: 'Target EVM chain: "base" (default), "ethereum", "arbitrum", "optimism", "polygon", or "all" to compare all 5 chains',
        },
        gasLimit: {
          type: "integer",
          description: "Optional custom gas limit (21000-30000000) to include a custom USD cost estimate",
        },
      },
    },
    annotations: { priceUsd: PAID_ROUTES.gasQuote.priceUsd, x402Version: 2 },
  },
  {
    name: "audit_github_repo",
    description: `${PAID_ROUTES.githubAudit.description} Price: ${PAID_ROUTES.githubAudit.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        repo: {
          type: "string",
          description: 'GitHub repository ("owner/name" or "https://github.com/owner/name")',
        },
      },
      required: ["repo"],
    },
    annotations: { priceUsd: PAID_ROUTES.githubAudit.priceUsd, x402Version: 2 },
  },
  {
    name: "lint_openapi_spec",
    description: `${PAID_ROUTES.openapiLint.description} Price: ${PAID_ROUTES.openapiLint.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "Public http(s) URL to an OpenAPI 3.x JSON specification",
        },
        spec: {
          type: "object",
          description: "Inline OpenAPI 3.x JSON object (alternative to url)",
        },
      },
    },
    annotations: { priceUsd: PAID_ROUTES.openapiLint.priceUsd, x402Version: 2 },
  },
  {
    name: "crawl_sitemap",
    description: `${PAID_ROUTES.sitemapCrawl.description} Price: ${PAID_ROUTES.sitemapCrawl.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "Website root URL or domain (e.g. https://example.com)",
        },
        maxUrls: {
          type: "integer",
          description: "Maximum number of sitemap URLs to return (1-200, default 50)",
        },
      },
      required: ["url"],
    },
    annotations: { priceUsd: PAID_ROUTES.sitemapCrawl.priceUsd, x402Version: 2 },
  },
  {
    name: "diff_pages",
    description: `${PAID_ROUTES.pageDiff.description} Price: ${PAID_ROUTES.pageDiff.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        before: { type: "string", description: "Original text/markdown/JSON snapshot" },
        after: { type: "string", description: "Updated text/markdown/JSON snapshot" },
        urlA: { type: "string", description: "First public http(s) URL to compare" },
        urlB: { type: "string", description: "Second public http(s) URL to compare" },
        maxDiffLines: { type: "integer", description: "Max added/removed lines returned (1-300, default 100)" },
        ignoreWhitespace: { type: "boolean", description: "Trim leading/trailing whitespace before comparing" },
      },
    },
    annotations: { priceUsd: PAID_ROUTES.pageDiff.priceUsd, x402Version: 2 },
  },
  {
    name: "parse_rss_feed",
    description: `${PAID_ROUTES.rssDigest.description} Price: ${PAID_ROUTES.rssDigest.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Public RSS 2.0 or Atom feed URL" },
        limit: { type: "integer", description: "Max items to return (1-50, default 15)" },
      },
      required: ["url"],
    },
    annotations: { priceUsd: PAID_ROUTES.rssDigest.priceUsd, x402Version: 2 },
  },
  {
    name: "decode_base_tx",
    description: `${PAID_ROUTES.baseTxDecode.description} Price: ${PAID_ROUTES.baseTxDecode.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        txHash: { type: "string", description: "Base mainnet transaction hash (0x + 64 hex chars)" },
      },
      required: ["txHash"],
    },
    annotations: { priceUsd: PAID_ROUTES.baseTxDecode.priceUsd, x402Version: 2 },
  },
  {
    name: "resolve_ens_name",
    description: `${PAID_ROUTES.ensResolve.description} Price: ${PAID_ROUTES.ensResolve.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "ENS name (.eth), Basename (.base.eth), or 0x EVM address" },
      },
      required: ["query"],
    },
    annotations: { priceUsd: PAID_ROUTES.ensResolve.priceUsd, x402Version: 2 },
  },
  {
    name: "inspect_domain_intel",
    description: `${PAID_ROUTES.domainIntel.description} Price: ${PAID_ROUTES.domainIntel.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        domain: { type: "string", description: "Domain name or URL to inspect" },
      },
      required: ["domain"],
    },
    annotations: { priceUsd: PAID_ROUTES.domainIntel.priceUsd, x402Version: 2 },
  },
  {
    name: "inspect_jwt",
    description: `${PAID_ROUTES.jwtInspect.description} Price: ${PAID_ROUTES.jwtInspect.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        token: { type: "string", description: "JWT string (header.payload.signature)" },
      },
      required: ["token"],
    },
    annotations: { priceUsd: PAID_ROUTES.jwtInspect.priceUsd, x402Version: 2 },
  },
  {
    name: "explain_cron",
    description: `${PAID_ROUTES.cronExplain.description} Price: ${PAID_ROUTES.cronExplain.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        expression: { type: "string", description: "5-field standard cron expression or @macro" },
        count: { type: "integer", description: "Number of upcoming UTC runs (1-20, default 5)" },
        from: { type: "string", description: "Optional ISO-8601 start timestamp (defaults to now UTC)" },
      },
      required: ["expression"],
    },
    annotations: { priceUsd: PAID_ROUTES.cronExplain.priceUsd, x402Version: 2 },
  },
  {
    name: "check_base_balances",
    description: `${PAID_ROUTES.baseBalances.description} Price: ${PAID_ROUTES.baseBalances.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        address: { type: "string", description: "Base mainnet EVM address (0x + 40 hex chars)" },
      },
      required: ["address"],
    },
    annotations: { priceUsd: PAID_ROUTES.baseBalances.priceUsd, x402Version: 2 },
  },
  {
    name: "probe_http_endpoint",
    description: `${PAID_ROUTES.httpProbe.description} Price: ${PAID_ROUTES.httpProbe.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Public http(s) URL to probe" },
        method: { type: "string", enum: ["GET", "HEAD"], description: "HTTP method (default GET)" },
      },
      required: ["url"],
    },
    annotations: { priceUsd: PAID_ROUTES.httpProbe.priceUsd, x402Version: 2 },
  },
  {
    name: "audit_email_auth",
    description: `${PAID_ROUTES.emailAuth.description} Price: ${PAID_ROUTES.emailAuth.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        domain: { type: "string", description: "Domain name to audit (e.g. github.com)" },
        selectors: {
          type: "array",
          items: { type: "string" },
          description: "Optional custom DKIM selectors to probe in addition to common defaults (max 6)",
        },
      },
      required: ["domain"],
    },
    annotations: { priceUsd: PAID_ROUTES.emailAuth.priceUsd, x402Version: 2 },
  },
  {
    name: "audit_ai_readiness",
    description: `${PAID_ROUTES.aiReadiness.description} Price: ${PAID_ROUTES.aiReadiness.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Public website URL to audit for AI-agent readiness" },
      },
      required: ["url"],
    },
    annotations: { priceUsd: PAID_ROUTES.aiReadiness.priceUsd, x402Version: 2 },
  },
  {
    name: "audit_x402_endpoint",
    description: `${PAID_ROUTES.x402Audit.description} Price: ${PAID_ROUTES.x402Audit.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Public x402 endpoint URL to audit" },
        method: { type: "string", enum: ["GET", "POST"], description: "HTTP method to probe (default GET)" },
      },
      required: ["url"],
    },
    annotations: { priceUsd: PAID_ROUTES.x402Audit.priceUsd, x402Version: 2 },
  },
  {
    name: "get_chain_tvl",
    description: `${PAID_ROUTES.chainTvl.description} Price: ${PAID_ROUTES.chainTvl.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        chain: { type: "string", description: "Optional chain name or symbol to look up (e.g. Base, Ethereum, Solana)" },
        limit: { type: "integer", description: "Number of top chains to return (1-50, default 15)" },
        minTvlUsd: { type: "number", description: "Optional minimum TVL in USD filter (default 0)" },
      },
    },
    annotations: { priceUsd: PAID_ROUTES.chainTvl.priceUsd, x402Version: 2 },
  },
  {
    name: "detect_tech_stack",
    description: `${PAID_ROUTES.techStack.description} Price: ${PAID_ROUTES.techStack.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Public http(s) URL to fingerprint" },
      },
      required: ["url"],
    },
    annotations: { priceUsd: PAID_ROUTES.techStack.priceUsd, x402Version: 2 },
  },
  {
    name: "inspect_base_contract",
    description: `${PAID_ROUTES.contractInfo.description} Price: ${PAID_ROUTES.contractInfo.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        address: { type: "string", description: "Base mainnet EVM address (0x...)" },
      },
      required: ["address"],
    },
    annotations: { priceUsd: PAID_ROUTES.contractInfo.priceUsd, x402Version: 2 },
  },
  {
    name: "get_dex_quote",
    description: `${PAID_ROUTES.dexQuote.description} Price: ${PAID_ROUTES.dexQuote.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Token address (EVM 0x... or Solana mint) or ticker/name (e.g. BRETT, AERO, USDC)" },
        chain: { type: "string", description: "Optional chain filter (e.g. base, solana, ethereum, arbitrum)" },
        limit: { type: "integer", description: "Max pairs to return (1-10, default 5)", minimum: 1, maximum: 10 },
      },
      required: ["query"],
    },
    annotations: { priceUsd: PAID_ROUTES.dexQuote.priceUsd, x402Version: 2 },
  },
  {
    name: "audit_ssl_tls",
    description: `${PAID_ROUTES.sslAudit.description} Price: ${PAID_ROUTES.sslAudit.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        domain: { type: "string", description: "Public domain name or URL to audit (e.g. example.com)" },
      },
      required: ["domain"],
    },
    annotations: { priceUsd: PAID_ROUTES.sslAudit.priceUsd, x402Version: 2 },
  },
  {
    name: "whois_rdap_lookup",
    description: `${PAID_ROUTES.whoisRdap.description} Price: ${PAID_ROUTES.whoisRdap.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        domain: { type: "string", description: "Domain name or URL to look up via RDAP (e.g. example.com)" },
      },
      required: ["domain"],
    },
    annotations: { priceUsd: PAID_ROUTES.whoisRdap.priceUsd, x402Version: 2 },
  },
  {
    name: "get_github_releases",
    description: `${PAID_ROUTES.githubReleases.description} Price: ${PAID_ROUTES.githubReleases.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        repo: { type: "string", description: "Public GitHub repository as \"owner/name\" or https://github.com/owner/name" },
        limit: { type: "integer", description: "Max releases to return (1-15, default 5)", minimum: 1, maximum: 15 },
        includePrereleases: { type: "boolean", description: "Include prereleases (default false)" },
      },
      required: ["repo"],
    },
    annotations: { priceUsd: PAID_ROUTES.githubReleases.priceUsd, x402Version: 2 },
  },
  {
    name: "full_site_audit",
    description: `${PAID_ROUTES.fullSiteAudit.description} Price: ${PAID_ROUTES.fullSiteAudit.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Public http(s) URL or domain to audit (e.g. https://example.com)" },
      },
      required: ["url"],
    },
    annotations: { priceUsd: PAID_ROUTES.fullSiteAudit.priceUsd, x402Version: 2, tier: "premium" },
  },
  {
    name: "wallet_forensics",
    description: `${PAID_ROUTES.walletForensics.description} Price: ${PAID_ROUTES.walletForensics.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        address: { type: "string", description: "Base mainnet 0x address or .eth ENS name" },
      },
      required: ["address"],
    },
    annotations: { priceUsd: PAID_ROUTES.walletForensics.priceUsd, x402Version: 2, tier: "premium" },
  },
  {
    name: "deep_repo_audit",
    description: `${PAID_ROUTES.deepRepoAudit.description} Price: ${PAID_ROUTES.deepRepoAudit.priceUsd} USDC on Base (x402 v2).`,
    inputSchema: {
      type: "object",
      properties: {
        repo: { type: "string", description: 'Public GitHub repository as "owner/name" or https://github.com/owner/name' },
      },
      required: ["repo"],
    },
    annotations: { priceUsd: PAID_ROUTES.deepRepoAudit.priceUsd, x402Version: 2, tier: "premium" },
  },
  {
    name: "scan_dependency_vulns",
    description: PAID_ROUTES.dependencyVulns.description + " Price: " + PAID_ROUTES.dependencyVulns.priceUsd + " USDC on Base (x402 v2).",
    inputSchema: {"type": "object", "properties": {"package": {"type": "string", "description": "Single package name; requires version"}, "version": {"type": "string", "description": "Exact installed version of the single package"}, "ecosystem": {"type": "string", "enum": ["npm", "PyPI", "Go", "crates.io", "Maven", "RubyGems", "NuGet", "Packagist", "Pub", "Hex"], "description": "Default package ecosystem (default npm)"}, "packages": {"type": "array", "minItems": 1, "maxItems": 20, "description": "Up to 20 packages, as name@version strings or objects. Alternative to package/version.", "items": {"anyOf": [{"type": "string"}, {"type": "object", "properties": {"name": {"type": "string"}, "version": {"type": "string"}, "ecosystem": {"type": "string", "enum": ["npm", "PyPI", "Go", "crates.io", "Maven", "RubyGems", "NuGet", "Packagist", "Pub", "Hex"], "description": "Default package ecosystem (default npm)"}}, "required": ["name", "version"]}]}}}, "required": []},
    annotations: { priceUsd: PAID_ROUTES.dependencyVulns.priceUsd, x402Version: 2 },
  },
  {
    name: "search_knowledge",
    description: PAID_ROUTES.knowledgeSearch.description + " Price: " + PAID_ROUTES.knowledgeSearch.priceUsd + " USDC on Base (x402 v2).",
    inputSchema: {"type": "object", "properties": {"q": {"type": "string", "minLength": 2, "maxLength": 200, "description": "Search query, 2-200 characters"}, "limit": {"type": "integer", "minimum": 1, "maximum": 5, "default": 3, "description": "Results per source (1-5, default 3)"}, "lang": {"type": "string", "default": "en", "description": "Wikipedia language code, e.g. en, sk, de"}, "sort": {"type": "string", "enum": ["relevance", "recent"], "default": "relevance", "description": "Hacker News and arXiv sorting"}, "sinceDays": {"type": "integer", "minimum": 1, "maximum": 3650, "description": "Only Hacker News stories and arXiv papers from the last N days"}, "sources": {"type": "array", "items": {"type": "string", "enum": ["wikipedia", "hackernews", "arxiv"]}, "minItems": 1, "description": "Sources to search (default all)"}}, "required": ["q"]},
    annotations: { priceUsd: PAID_ROUTES.knowledgeSearch.priceUsd, x402Version: 2 },
  },
  {
    name: "get_weather_forecast",
    description: PAID_ROUTES.weather.description + " Price: " + PAID_ROUTES.weather.priceUsd + " USDC on Base (x402 v2).",
    inputSchema: {"type": "object", "properties": {"city": {"type": "string", "minLength": 2, "maxLength": 100, "description": "City name, optionally with country or region, e.g. London or Paris, France. Alternative to latitude/longitude."}, "latitude": {"type": "number", "minimum": -90, "maximum": 90, "description": "Latitude in degrees; use together with longitude instead of city"}, "longitude": {"type": "number", "minimum": -180, "maximum": 180, "description": "Longitude in degrees; use together with latitude instead of city"}, "days": {"type": "integer", "minimum": 1, "maximum": 7, "default": 3, "description": "Number of calendar days to forecast, including today (1-7, default 3)"}, "hours": {"type": "integer", "minimum": 0, "maximum": 24, "default": 6, "description": "Number of upcoming forecast entries to include (0-24, default 6)"}, "units": {"type": "string", "enum": ["metric", "imperial"], "default": "metric", "description": "metric: Celsius, km/h, mm; imperial: Fahrenheit, mph, inches"}, "timezone": {"type": "string", "default": "UTC", "description": "IANA time zone used to group daily forecasts, e.g. Europe/Bratislava (default UTC)"}}, "required": []},
    annotations: { priceUsd: PAID_ROUTES.weather.priceUsd, x402Version: 2 },
  },
  {
    name: "convert_currency",
    description: PAID_ROUTES.currencyConvert.description + " Price: " + PAID_ROUTES.currencyConvert.priceUsd + " USDC on Base (x402 v2).",
    inputSchema: {"type": "object", "properties": {"amount": {"type": "number", "minimum": 0, "maximum": 1000000000000, "default": 1, "description": "Non-negative amount to convert (default 1, maximum 1000000000000)"}, "from": {"type": "string", "default": "EUR", "description": "Source currency or crypto ticker, e.g. EUR, USD, GBP, BTC, ETH, SOL, USDC, USDT (default EUR)"}, "date": {"type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$", "description": "Optional historical date YYYY-MM-DD since 1999-01-04; weekends use previous ECB working day"}, "to": {"anyOf": [{"type": "string"}, {"type": "array", "minItems": 1, "maxItems": 10, "items": {"type": "string"}}], "description": "Target currency code or array of up to 10 codes, e.g. [USD, GBP, USDC, BTC] (default USD)"}}, "required": []},
    annotations: { priceUsd: PAID_ROUTES.currencyConvert.priceUsd, x402Version: 2 },
  },
  {
    name: "analyze_crypto_market",
    description: PAID_ROUTES.cryptoAnalysis.description + " Price: " + PAID_ROUTES.cryptoAnalysis.priceUsd + " USDC on Base (x402 v2).",
    inputSchema: {"type": "object", "properties": {"symbol": {"type": "string", "default": "BTC", "description": "Cryptocurrency ticker or name: BTC, ETH, SOL, XRP, ADA, DOGE, AVAX, DOT, LINK, LTC, BCH, XLM, ATOM, UNI, ARB, OP, SUI, SHIB, PEPE, BNB, TRX (default BTC)"}, "interval": {"type": "string", "enum": ["1h", "4h", "1d"], "default": "1d", "description": "Candlestick interval: 1h, 4h or 1d (default 1d)"}, "candles": {"type": "integer", "minimum": 0, "maximum": 30, "default": 0, "description": "Number of recent OHLCV candles to include (0-30, default 0)"}}, "required": []},
    annotations: { priceUsd: PAID_ROUTES.cryptoAnalysis.priceUsd, x402Version: 2 },
  },
  {
    name: "search_news",
    description: PAID_ROUTES.newsSearch.description + " Price: " + PAID_ROUTES.newsSearch.priceUsd + " USDC on Base (x402 v2).",
    inputSchema: {"type": "object", "properties": {"q": {"type": "string", "minLength": 2, "maxLength": 200, "description": "Optional topic, company, person or event. Omit to get current top headlines."}, "category": {"type": "string", "enum": ["top", "world", "business", "technology", "science", "health", "crypto"], "default": "top", "description": "News category (default top). When combined with q, narrows the search to this category."}, "lang": {"type": "string", "enum": ["en", "sk", "cs", "de", "fr", "es", "it", "pt", "pl", "nl", "ja", "uk"], "default": "en", "description": "Language code (default en)"}, "limit": {"type": "integer", "minimum": 1, "maximum": 20, "default": 10, "description": "Maximum number of grouped news stories (1-20, default 10)"}, "sinceHours": {"type": "integer", "minimum": 1, "maximum": 720, "default": 168, "description": "Only include articles published within this many hours (1-720, default 168)"}, "sort": {"type": "string", "enum": ["relevance", "newest"], "description": "relevance (provider ranking) or newest (default relevance)"}}, "required": []},
    annotations: { priceUsd: PAID_ROUTES.newsSearch.priceUsd, x402Version: 2 },
  },
  {
    name: "search_prediction_markets",
    description: PAID_ROUTES.predictionMarkets.description + " Price: " + PAID_ROUTES.predictionMarkets.priceUsd + " USDC on Base (x402 v2).",
    inputSchema: {"type": "object", "properties": {"q": {"type": "string", "minLength": 2, "maxLength": 120, "description": "Optional topic to search, e.g. bitcoin, election or artificial intelligence. Omit for trending markets."}, "source": {"type": "string", "enum": ["all", "polymarket", "manifold"], "default": "all", "description": "Prediction market provider (default all)"}, "limit": {"type": "integer", "minimum": 1, "maximum": 20, "default": 6, "description": "Maximum number of markets returned (1-20, default 6)"}, "sort": {"type": "string", "enum": ["volume24h", "liquidity", "ending", "movers"], "default": "volume24h", "description": "Sort by 24-hour volume, liquidity, earliest closing time or 24-hour probability change"}, "minLiquidity": {"type": "number", "minimum": 0, "maximum": 1000000000, "description": "Minimum liquidity in the provider's own currency (Polymarket USD, Manifold MANA)"}, "includeMultipleChoice": {"type": "boolean", "default": false, "description": "Include Manifold multiple-choice markets and their answers (default false). Polymarket individual market outcomes are always included."}, "slug": {"type": "string", "pattern": "^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$", "description": "Exact Polymarket market slug, including closed markets. Cannot be combined with q."}}, "required": []},
    annotations: { priceUsd: PAID_ROUTES.predictionMarkets.priceUsd, x402Version: 2 },
  },
  {
    name: "get_crypto_briefing",
    description: PAID_ROUTES.cryptoBriefing.description + " Price: " + PAID_ROUTES.cryptoBriefing.priceUsd + " USDC on Base (x402 v2).",
    inputSchema: {"type": "object", "properties": {"symbols": {"anyOf": [{"type": "string"}, {"type": "array", "minItems": 1, "maxItems": 5, "items": {"type": "string"}}], "description": "1 to 5 comma-separated cryptocurrencies: BTC, ETH, SOL, XRP, ADA, DOGE, AVAX, DOT, LINK, LTC, BNB, SUI (default BTC,ETH,SOL). An array of tickers is also accepted."}, "limit": {"type": "integer", "minimum": 1, "maximum": 15, "default": 8, "description": "Maximum number of news stories (1-15, default 8)"}, "sinceHours": {"type": "integer", "minimum": 1, "maximum": 168, "default": 48, "description": "Only include news published within this many hours (1-168, default 48)"}}, "required": []},
    annotations: { priceUsd: PAID_ROUTES.cryptoBriefing.priceUsd, x402Version: 2 },
  },
] as const;

const TOOL_ROUTE_MAP: Record<string, PaidRouteConfig> = {
  fetch_markdown: PAID_ROUTES.md,
  extract_page_meta: PAID_ROUTES.pageMeta,
  validate_data: PAID_ROUTES.validate,
  dns_lookup: PAID_ROUTES.dns,
  audit_mcp_package: PAID_ROUTES.mcpAudit,
  audit_web_security: PAID_ROUTES.webSecurity,
  extract_structured_data: PAID_ROUTES.extractData,
  peek_base_onchain: PAID_ROUTES.basePeek,
  check_token_safety: PAID_ROUTES.tokenSafety,
  estimate_gas_quote: PAID_ROUTES.gasQuote,
  audit_github_repo: PAID_ROUTES.githubAudit,
  lint_openapi_spec: PAID_ROUTES.openapiLint,
  crawl_sitemap: PAID_ROUTES.sitemapCrawl,
  diff_pages: PAID_ROUTES.pageDiff,
  parse_rss_feed: PAID_ROUTES.rssDigest,
  decode_base_tx: PAID_ROUTES.baseTxDecode,
  resolve_ens_name: PAID_ROUTES.ensResolve,
  inspect_domain_intel: PAID_ROUTES.domainIntel,
  inspect_jwt: PAID_ROUTES.jwtInspect,
  explain_cron: PAID_ROUTES.cronExplain,
  check_base_balances: PAID_ROUTES.baseBalances,
  probe_http_endpoint: PAID_ROUTES.httpProbe,
  audit_email_auth: PAID_ROUTES.emailAuth,
  audit_ai_readiness: PAID_ROUTES.aiReadiness,
  audit_x402_endpoint: PAID_ROUTES.x402Audit,
  get_chain_tvl: PAID_ROUTES.chainTvl,
  detect_tech_stack: PAID_ROUTES.techStack,
  inspect_base_contract: PAID_ROUTES.contractInfo,
  get_dex_quote: PAID_ROUTES.dexQuote,
  audit_ssl_tls: PAID_ROUTES.sslAudit,
  whois_rdap_lookup: PAID_ROUTES.whoisRdap,
  get_github_releases: PAID_ROUTES.githubReleases,
  full_site_audit: PAID_ROUTES.fullSiteAudit,
  wallet_forensics: PAID_ROUTES.walletForensics,
  deep_repo_audit: PAID_ROUTES.deepRepoAudit,
  scan_dependency_vulns: PAID_ROUTES.dependencyVulns,
  convert_currency: PAID_ROUTES.currencyConvert,
  get_weather_forecast: PAID_ROUTES.weather,
  search_knowledge: PAID_ROUTES.knowledgeSearch,
  analyze_crypto_market: PAID_ROUTES.cryptoAnalysis,
  search_news: PAID_ROUTES.newsSearch,
  search_prediction_markets: PAID_ROUTES.predictionMarkets,
  get_crypto_briefing: PAID_ROUTES.cryptoBriefing,
};

function rpcResult(id: string | number | null | undefined, result: unknown) {
  return { jsonrpc: "2.0", id: id ?? null, result };
}

function rpcError(
  id: string | number | null | undefined,
  code: number,
  message: string,
  data?: unknown
) {
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    error: { code, message, ...(data !== undefined ? { data } : {}) },
  };
}

export async function handleMcpRequest(
  c: Context<{ Bindings: Env }>
): Promise<Response> {
  let req: JsonRpcRequest;
  try {
    req = (await c.req.json()) as JsonRpcRequest;
  } catch {
    return c.json(rpcError(null, -32700, "Parse error: invalid JSON"), 400);
  }

  if (!req || req.jsonrpc !== "2.0" || typeof req.method !== "string") {
    return c.json(rpcError(req?.id, -32600, "Invalid JSON-RPC 2.0 request"), 400);
  }

  // Free MCP lifecycle & discovery methods
  if (req.method === "initialize") {
    return c.json(
      rpcResult(req.id, {
        protocolVersion: "2025-03-26",
        capabilities: { tools: { listChanged: false } },
        serverInfo: {
          name: c.env.SERVICE_NAME || "Agent Utils x402 API",
          version: "2.4.0",
        },
      })
    );
  }

  if (req.method === "notifications/initialized") {
    return new Response(null, { status: 204 });
  }

  if (req.method === "ping") {
    return c.json(rpcResult(req.id, {}));
  }

  if (req.method === "tools/list") {
    return c.json(rpcResult(req.id, { tools: MCP_TOOLS }));
  }

  // Paid MCP tool execution
  if (req.method === "tools/call") {
    const params = req.params ?? {};
    const toolName = typeof params.name === "string" ? params.name : "";
    const args = (params.arguments ?? {}) as Record<string, unknown>;

    const baseRouteCfg = TOOL_ROUTE_MAP[toolName];
    if (!baseRouteCfg) {
      return c.json(
        rpcError(req.id, -32602, `Unknown MCP tool: "${toolName}"`),
        400
      );
    }

    const urlObj = new URL(c.req.url);
    const resourceUrl = `${urlObj.origin}/mcp#${toolName}`;
    const mcpRouteCfg: PaidRouteConfig = {
      ...baseRouteCfg,
      bazaar: {
        ...baseRouteCfg.bazaar,
        info: {
          ...baseRouteCfg.bazaar.info,
          input: {
            type: "mcp",
            toolName,
            arguments: args,
          },
        },
      },
    };

    const verified = await verifyIncomingPayment(c, resourceUrl, mcpRouteCfg);
    if (!verified.ok) {
      return verified.response;
    }

    let toolOutput: unknown;
    try {
      if (toolName === "fetch_markdown") {
        if (typeof args.url !== "string") throw new Error("Missing required argument: url");
        const maxChars = typeof args.maxChars === "number" ? args.maxChars : 50_000;
        toolOutput = await fetchUrlAsMarkdown(args.url, maxChars);
      } else if (toolName === "extract_page_meta") {
        if (typeof args.url !== "string") throw new Error("Missing required argument: url");
        const maxLinks = typeof args.maxLinks === "number" ? args.maxLinks : 50;
        toolOutput = await fetchPageMeta(args.url, maxLinks);
      } else if (toolName === "validate_data") {
        const type = args.type;
        if (type === "iban") {
          toolOutput = validateIban(String(args.value ?? ""));
        } else if (type === "ean") {
          toolOutput = validateEan(String(args.value ?? ""));
        } else if (type === "email") {
          toolOutput = await validateEmail(String(args.value ?? ""), Boolean(args.checkMx));
        } else if (type === "json_schema") {
          toolOutput = validateJsonSchema(args.value, args.schema);
        } else {
          throw new Error(`Unsupported validation type: "${String(type)}"`);
        }
      } else if (toolName === "dns_lookup") {
        if (typeof args.domain !== "string") throw new Error("Missing required argument: domain");
        const types = Array.isArray(args.types)
          ? args.types.map(String)
          : undefined;
        const checkEmailAuth =
          args.checkEmailAuth === undefined ? true : Boolean(args.checkEmailAuth);
        toolOutput = await dnsLookup(args.domain, types, checkEmailAuth);
      } else if (toolName === "audit_mcp_package") {
        if (typeof args.package !== "string") throw new Error("Missing required argument: package");
        const version = typeof args.version === "string" ? args.version : undefined;
        toolOutput = await auditMcpPackage(args.package, version);
      } else if (toolName === "audit_web_security") {
        if (typeof args.url !== "string") throw new Error("Missing required argument: url");
        toolOutput = await auditWebSecurity(args.url);
      } else if (toolName === "extract_structured_data") {
        if (typeof args.url !== "string") throw new Error("Missing required argument: url");
        toolOutput = await fetchAndExtractData(args.url);
      } else if (toolName === "peek_base_onchain") {
        const address = typeof args.address === "string" ? args.address : undefined;
        const tx = typeof args.tx === "string" ? args.tx : undefined;
        toolOutput = await peekBaseOnchain({ address, tx });
      } else if (toolName === "check_token_safety") {
        if (typeof args.address !== "string") throw new Error("Missing required argument: address");
        const chain =
          typeof args.chain === "string" || typeof args.chain === "number"
            ? args.chain
            : typeof args.chainId === "string" || typeof args.chainId === "number"
              ? args.chainId
              : undefined;
        toolOutput = await analyzeTokenSafety({ address: args.address, chain });
      } else if (toolName === "estimate_gas_quote") {
        const chain = typeof args.chain === "string" ? args.chain : undefined;
        const gasLimit =
          typeof args.gasLimit === "number"
            ? args.gasLimit
            : typeof args.gasLimit === "string"
              ? Number(args.gasLimit)
              : undefined;
        toolOutput = await estimateGasQuote({ chain, gasLimit });
      } else if (toolName === "audit_github_repo") {
        if (typeof args.repo !== "string") {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "repo"'), 400);
        }
        toolOutput = await auditGithubRepo({ repo: args.repo });
      } else if (toolName === "lint_openapi_spec") {
        const url = typeof args.url === "string" ? args.url : undefined;
        const spec = args.spec;
        if (!url && spec === undefined) {
          return c.json(rpcError(req.id, -32602, 'Provide either "url" or "spec"'), 400);
        }
        toolOutput = await lintOpenApi({ url, spec });
      } else if (toolName === "crawl_sitemap") {
        if (typeof args.url !== "string") {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "url"'), 400);
        }
        const maxUrls =
          typeof args.maxUrls === "number"
            ? args.maxUrls
            : typeof args.maxUrls === "string"
              ? Number(args.maxUrls)
              : undefined;
        toolOutput = await crawlSitemap({ url: args.url, maxUrls });
      } else if (toolName === "diff_pages") {
        const before = typeof args.before === "string" ? args.before : undefined;
        const after = typeof args.after === "string" ? args.after : undefined;
        const urlA = typeof args.urlA === "string" ? args.urlA : undefined;
        const urlB = typeof args.urlB === "string" ? args.urlB : undefined;
        const maxDiffLines =
          typeof args.maxDiffLines === "number" ? args.maxDiffLines : undefined;
        const ignoreWhitespace =
          typeof args.ignoreWhitespace === "boolean" ? args.ignoreWhitespace : undefined;
        toolOutput = await diffPages({
          before,
          after,
          urlA,
          urlB,
          maxDiffLines,
          ignoreWhitespace,
        });
      } else if (toolName === "parse_rss_feed") {
        if (typeof args.url !== "string") {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "url"'), 400);
        }
        const limit =
          typeof args.limit === "number"
            ? args.limit
            : typeof args.limit === "string"
              ? Number(args.limit)
              : undefined;
        toolOutput = await parseRssFeed({ url: args.url, limit });
      } else if (toolName === "decode_base_tx") {
        if (typeof args.txHash !== "string") {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "txHash"'), 400);
        }
        toolOutput = await decodeBaseTx({ txHash: args.txHash });
      } else if (toolName === "resolve_ens_name") {
        if (typeof args.query !== "string") {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "query"'), 400);
        }
        toolOutput = await resolveEnsName({ query: args.query });
      } else if (toolName === "inspect_domain_intel") {
        if (typeof args.domain !== "string") {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "domain"'), 400);
        }
        toolOutput = await inspectDomainIntel({ domain: args.domain });
      } else if (toolName === "inspect_jwt") {
        if (typeof args.token !== "string") {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "token"'), 400);
        }
        toolOutput = inspectJwt({ token: args.token });
      } else if (toolName === "explain_cron") {
        if (typeof args.expression !== "string") {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "expression"'), 400);
        }
        const count =
          typeof args.count === "number"
            ? args.count
            : typeof args.count === "string"
              ? Number(args.count)
              : undefined;
        const from = typeof args.from === "string" ? args.from : undefined;
        toolOutput = explainCron({ expression: args.expression, count, from });
      } else if (toolName === "check_base_balances") {
        if (typeof args.address !== "string") {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "address"'), 400);
        }
        toolOutput = await checkBaseBalances({ address: args.address });
      } else if (toolName === "probe_http_endpoint") {
        if (typeof args.url !== "string") {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "url"'), 400);
        }
        const method = typeof args.method === "string" ? args.method : undefined;
        toolOutput = await probeHttpEndpoint({ url: args.url, method });
      } else if (toolName === "audit_email_auth") {
        if (typeof args.domain !== "string") {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "domain"'), 400);
        }
        const selectors = Array.isArray(args.selectors)
          ? args.selectors.filter((s): s is string => typeof s === "string")
          : typeof args.selectors === "string"
            ? args.selectors.split(",").map((s) => s.trim()).filter(Boolean)
            : undefined;
        toolOutput = await auditEmailAuth({ domain: args.domain, selectors });
      } else if (toolName === "audit_ai_readiness") {
        if (typeof args.url !== "string") {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "url"'), 400);
        }
        toolOutput = await auditAiReadiness({ url: args.url });
      } else if (toolName === "audit_x402_endpoint") {
        if (typeof args.url !== "string") {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "url"'), 400);
        }
        const method = typeof args.method === "string" ? args.method : undefined;
        toolOutput = await auditX402Endpoint({ url: args.url, method });
      } else if (toolName === "get_chain_tvl") {
        const chain = typeof args.chain === "string" ? args.chain : undefined;
        const limit =
          typeof args.limit === "number"
            ? args.limit
            : typeof args.limit === "string" && args.limit.trim()
              ? Number(args.limit)
              : undefined;
        const minTvlUsd =
          typeof args.minTvlUsd === "number"
            ? args.minTvlUsd
            : typeof args.minTvlUsd === "string" && args.minTvlUsd.trim()
              ? Number(args.minTvlUsd)
              : undefined;
        toolOutput = await getChainTvl({ chain, limit, minTvlUsd });
      } else if (toolName === "detect_tech_stack") {
        const url = typeof args.url === "string" ? args.url : "";
        if (!url.trim()) {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "url"'), 400);
        }
        toolOutput = await detectTechStack({ url });
      } else if (toolName === "inspect_base_contract") {
        const address = typeof args.address === "string" ? args.address : "";
        if (!address.trim()) {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "address"'), 400);
        }
        toolOutput = await inspectBaseContract({ address });
      } else if (toolName === "get_dex_quote") {
        const query = typeof args.query === "string" ? args.query : "";
        if (!query.trim()) {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "query"'), 400);
        }
        const chain = typeof args.chain === "string" ? args.chain : undefined;
        const limit = typeof args.limit === "number" ? args.limit : undefined;
        toolOutput = await getDexQuote({ query, chain, limit });
      } else if (toolName === "audit_ssl_tls") {
        const domain = typeof args.domain === "string" ? args.domain : "";
        if (!domain.trim()) {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "domain"'), 400);
        }
        toolOutput = await auditSslTls({ domain });
      } else if (toolName === "whois_rdap_lookup") {
        const domain = typeof args.domain === "string" ? args.domain : "";
        if (!domain.trim()) {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "domain"'), 400);
        }
        toolOutput = await lookupDomainRdap({ domain });
      } else if (toolName === "get_github_releases") {
        const repo = typeof args.repo === "string" ? args.repo : "";
        if (!repo.trim()) {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "repo"'), 400);
        }
        toolOutput = await getGithubReleases({ repo, limit: args.limit, includePrereleases: args.includePrereleases });
      } else if (toolName === "full_site_audit") {
        const url = typeof args.url === "string" ? args.url : "";
        if (!url.trim()) {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "url"'), 400);
        }
        toolOutput = await runFullSiteAudit({ url });
      } else if (toolName === "wallet_forensics") {
        const address = typeof args.address === "string" ? args.address : "";
        if (!address.trim()) {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "address"'), 400);
        }
        toolOutput = await runWalletForensics({ address });
      } else if (toolName === "deep_repo_audit") {
        const repo = typeof args.repo === "string" ? args.repo : "";
        if (!repo.trim()) {
          return c.json(rpcError(req.id, -32602, 'Missing required argument "repo"'), 400);
        }
        toolOutput = await runDeepRepoAudit({ repo });
      } else if (toolName === "scan_dependency_vulns") {
        toolOutput = await scanDependencyVulns(args);
      } else if (toolName === "search_knowledge") {
        toolOutput = await searchKnowledge(args);
      } else if (toolName === "get_weather_forecast") {
        toolOutput = await getWeather(args);
      } else if (toolName === "convert_currency") {
        toolOutput = await convertCurrency(args);
      } else if (toolName === "analyze_crypto_market") {
        toolOutput = await analyzeCrypto(args);
      } else if (toolName === "search_news") {
        toolOutput = await searchNews(args);
      } else if (toolName === "search_prediction_markets") {
        toolOutput = await searchPredictionMarkets(args);
      } else if (toolName === "get_crypto_briefing") {
        toolOutput = await getCryptoBriefing(args);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Tool execution failed";
      const code = err instanceof SsrfError || err instanceof DependencyVulnsInputError || err instanceof KnowledgeSearchInputError || err instanceof WeatherInputError || err instanceof CurrencyConvertInputError || err instanceof CryptoAnalysisInputError || err instanceof NewsSearchInputError || err instanceof PredictionMarketsInputError || err instanceof CryptoBriefingInputError ? -32602 : -32000;
      return c.json(rpcError(req.id, code, msg), 400);
    }

    // Settle only after tool execution succeeds
    const settlement = await settleWithFacilitator(
      c.env.FACILITATOR_URL,
      verified.payment.paymentPayload,
      verified.payment.paymentRequirements
    );

    if (!settlement.success) {
      const reqObj = buildPaymentRequired(
        c.env,
        resourceUrl,
        mcpRouteCfg,
        `Payment settlement failed: ${settlement.errorReason || "settlement error"}`
      );
      return create402Response(c, reqObj);
    }

    return new Response(
      JSON.stringify(
        rpcResult(req.id, {
          content: [{ type: "text", text: JSON.stringify(toolOutput, null, 2) }],
          structuredContent: toolOutput,
          isError: false,
        })
      ),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "PAYMENT-RESPONSE": encodeBase64Json(settlement),
          "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE",
        },
      }
    );
  }

  return c.json(rpcError(req.id, -32601, `Method not found: "${req.method}"`), 404);
}
