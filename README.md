# Agent Utils x402 API & MCP Server

[![x402-agent-utils MCP server](https://glama.ai/mcp/servers/laco-dev728/x402-agent-utils/badges/score.svg)](https://glama.ai/mcp/servers/laco-dev728/x402-agent-utils)

43 pay-per-request utilities (including 3 premium composite audits at $0.08–$0.15) for AI agents — exposed as both **REST API (x402 v2)** and **Streamable HTTP MCP Server** on Cloudflare Workers, settled per request in **USDC on Base** (`eip155:8453`). Zero API keys, zero subscriptions, zero sign-up.

- **Live API & Docs:** https://x402-agent-utils.quantmesh.workers.dev
- **Remote MCP Endpoint (Streamable HTTP):** `https://x402-agent-utils.quantmesh.workers.dev/mcp`
- **OpenAPI 3.1 Spec:** https://x402-agent-utils.quantmesh.workers.dev/openapi.json
- **x402 Discovery:** https://x402-agent-utils.quantmesh.workers.dev/.well-known/x402
- **Agent2Agent (A2A) Card:** https://x402-agent-utils.quantmesh.workers.dev/.well-known/agent.json
- **LLMs Discovery:** https://x402-agent-utils.quantmesh.workers.dev/llms.txt

Current release: **v2.4.0**.

## Quick Connect (MCP)

### Cursor / Claude Desktop / Windsurf

```json
{
  "mcpServers": {
    "x402-agent-utils": {
      "url": "https://x402-agent-utils.quantmesh.workers.dev/mcp"
    }
  }
}
```

### Glama MCP Directory

Browse all 43 tools, inspect the quality score, or connect directly via Glama:

- **Glama Server Listing:** [laco-dev728/x402-agent-utils](https://glama.ai/mcp/servers/laco-dev728/x402-agent-utils)

## Available Tools (43) — v2.4.0

All 43 tools are available via HTTP (`GET`/`POST`) and via MCP `tools/call`. Unpaid requests return standard **HTTP 402 Payment Required** with x402 v2 `PAYMENT-REQUIRED` headers. Prices range from $0.002 to $0.15 USDC per call.

| Endpoint | MCP tool | Price (Base USDC) | Description |
| --- | --- | --- | --- |
| `/api/md` | `fetch_markdown` | $0.003 | Fetch any public web page URL and convert its HTML into clean, compact Markdown without scripts, styles, navigation, or boilerplate |
| `/api/page-meta` | `extract_page_meta` | $0.002 | Structured metadata from a public web page URL: title, description, OpenGraph tags, Twitter cards, canonical URL, language, favicon, and resolved links |
| `/api/validate` | `validate_data` | $0.002 | Deterministic validation of IBAN bank numbers (MOD-97 + country length), EAN/UPC barcodes (GS1 check digit), email addresses (syntax + optional MX DNS check), or JSON payloads against a JSON Schema |
| `/api/dns` | `dns_lookup` | $0.002 | Look up DNS records (A, AAAA, MX, TXT, CNAME, NS) and inspect SPF and DMARC email authentication policies for any domain via Cloudflare DNS-over-HTTPS |
| `/api/mcp-audit` | `audit_mcp_package` | $0.015 | Perform a pre-install security audit of an npm or MCP server package, inspecting lifecycle scripts, suspicious shell patterns, dependency surface, license, repository, and maintainers |
| `/api/web-security` | `audit_web_security` | $0.008 | Audit a website's security posture including HTTPS enforcement, redirect chain, HTTP security headers (HSTS, CSP, X-Frame-Options, etc.), robots.txt, sitemap.xml, and SPF/DMARC/CAA DNS records |
| `/api/extract-data` | `extract_structured_data` | $0.005 | Deterministically extract structured data from any public web page including JSON-LD / Schema.org blocks, HTML tables as JSON, RSS/Atom feeds, public emails, and social profile links |
| `/api/base-peek` | `peek_base_onchain` | $0.005 | A fast on-chain lookup on Base mainnet (eip155:8453) for an address (ETH balance, USDC balance, EOA vs contract, nonce) or a transaction hash (status, from, to, value, block, gas used) |
| `/api/token-safety` | `check_token_safety` | $0.015 | A real-time EVM/Base token security and rug-pull check (honeypot, buy/sell tax, mintable, proxy, blacklist, owner privileges, DEX liquidity, 24h volume, and 0-100 risk score) across Base, Ethereum, Arbitrum, Optimism, Polygon, and BSC |
| `/api/gas-quote` | `estimate_gas_quote` | $0.005 | Live multi-chain EVM gas prices (baseFee, priorityFee, recommendedMaxFee in gwei) and exact USD transaction cost estimates for ETH transfer, ERC-20 transfer, DEX swap, NFT mint, or a custom gasLimit on Base, Ethereum, Arbitrum, Optimism, Polygon, or all chains at once |
| `/api/github-audit` | `audit_github_repo` | $0.010 | A health, maintenance, and governance audit of any public GitHub repository (stars, forks, open issues ratio, license, SECURITY.md, README, Code of Conduct, staleness, and 0-100 score/grade) before adopting a dependency |
| `/api/openapi-lint` | `lint_openapi_spec` | $0.005 | Lint and score an OpenAPI 3.x JSON specification (by URL or inline JSON) for schema quality, operationIds, error responses, and AI-agent / x402 payment readiness |
| `/api/sitemap-crawl` | `crawl_sitemap` | $0.005 | Discover a website's robots.txt crawl rules, sitemap index files, and structured page URLs (with lastmod, priority, changefreq) before scraping or indexing |
| `/api/page-diff` | `diff_pages` | $0.005 | A fast line-level diff, similarity score, added/removed lines, and concise hunks between two text/markdown/JSON snapshots or two live public web page URLs |
| `/api/rss-digest` | `parse_rss_feed` | $0.003 | Fetch any public RSS 2.0 or Atom feed URL and parse it into clean, structured JSON with feed metadata and HTML-stripped item summaries |
| `/api/base-tx-decode` | `decode_base_tx` | $0.005 | Decode a Base mainnet transaction hash into status, gas fee in ETH and USD, 4-byte method selector name, and human-readable ERC-20 Transfer/Approval events including Base USDC |
| `/api/ens-resolve` | `resolve_ens_name` | $0.003 | Forward or reverse resolution for Ethereum ENS (.eth) names, Base Basenames (.base.eth), or 0x EVM addresses with avatar metadata |
| `/api/domain-intel` | `inspect_domain_intel` | $0.008 | A complete domain intelligence report combining Cloudflare DNS (A, AAAA, NS, MX, TXT, DNSSEC), email authentication score (SPF/DMARC), authoritative RDAP registration age/registrar/expiry, and risk flags |
| `/api/jwt-inspect` | `inspect_jwt` | $0.002 | Safely decode a JWT header and payload via POST, check alg security (e.g. alg:none), evaluate exp/nbf/iat expiration timing, and score token hygiene without leaking tokens in URLs |
| `/api/cron-explain` | `explain_cron` | $0.002 | Validate a 5-field cron expression (or @macro), translate it into plain English, flag high-frequency pitfalls, and calculate the next exact UTC execution timestamps |
| `/api/base-balances` | `check_base_balances` | $0.004 | A single-call Base mainnet portfolio check: returns ETH plus top ERC-20 token balances (USDC, WETH, cbBTC, DAI, USDbC) with USD values, gas readiness, and x402 USDC readiness |
| `/api/http-probe` | `probe_http_endpoint` | $0.003 | Probe any public HTTP/HTTPS endpoint for live status, latency, full redirect chain (up to 5 SSRF-checked hops), CORS, rate-limit headers, caching, and x402 payment detection |
| `/api/email-auth` | `audit_email_auth` | $0.010 | A full email deliverability and spoofing security audit for any domain via DNS-over-HTTPS: MX provider detection, deep SPF lookup count (RFC 7208 10-lookup check) and all-policy, DMARC policy/enforcement/reporting, common + custom DKIM selector detection, MTA-STS, TLS-RPT, BIMI, plus 0-100 score, grade, spoofing risk, and actionable fixes |
| `/api/ai-readiness` | `audit_ai_readiness` | $0.012 | Audit any website's AI-agent and LLM readiness: parses robots.txt rules for 10 major AI crawlers (GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot, Google-Extended, GrokBot, etc.), checks /llms.txt, /llms-full.txt, /sitemap.xml, /.well-known/x402, /.well-known/agent.json, and homepage JSON-LD/OpenGraph/semantic HTML, returning a 0-100 score, grade, and prioritized recommendations |
| `/api/x402-audit` | `audit_x402_endpoint` | $0.012 | Audit any x402 pay-per-request endpoint before paying or listing it: probes HTTP 402 latency, decodes x402 v2 PAYMENT-REQUIRED header or v1 JSON body, validates network/asset/payTo/scheme/amount, bazaar schema, description quality, /.well-known/x402 and /openapi.json, returning a 0-100 score, grade, issues, and recommendations |
| `/api/chain-tvl` | `get_chain_tvl` | $0.005 | Live DeFi Total Value Locked (TVL) rankings and market share across blockchains (Ethereum, Base, Solana, Arbitrum, BSC, etc.) from DefiLlama, with optional chain lookup, minTvlUsd filter, and top-N leaderboard |
| `/api/tech-stack` | `detect_tech_stack` | $0.008 | Fingerprint a public website's technology stack from HTTP headers and HTML: CDN/hosting (Cloudflare, Vercel, Netlify, Fastly, AWS CloudFront), frontend frameworks (Next.js, Nuxt, Astro, React, Vue, Tailwind), CMS/ecommerce (WordPress, Shopify, Webflow, Stripe), and analytics/tag managers (GA4, GTM, PostHog, Plausible) |
| `/api/contract-info` | `inspect_base_contract` | $0.008 | Inspect any Base mainnet (eip155:8453) smart contract or EOA address: bytecode size & hash, EIP-1967/EIP-1167 upgradeable proxy & implementation slots, ERC-20/ERC-721/ERC-1155 token standard & supply metadata, plus Blockscout verification status and top read/write ABI functions |
| `/api/dex-quote` | `get_dex_quote` | $0.005 | Live multi-chain DEX price, USD liquidity, 24h volume, FDV/market cap, and buy/sell activity for any token address (Base, Ethereum, Arbitrum, Solana) or ticker/name via DexScreener |
| `/api/ssl-audit` | `audit_ssl_tls` | $0.006 | Audit a public domain's SSL/TLS posture: live HTTPS reachability, HTTP-to-HTTPS redirect, HSTS (max-age, includeSubDomains, preload), CSP/X-Frame-Options, Certificate Transparency (crt.sh) leaf cert expiry/SANs/wildcard, and a 0-100 A-F grade |
| `/api/whois-rdap` | `whois_rdap_lookup` | $0.004 | Authoritative WHOIS/RDAP registration data for a domain: registrar and IANA ID, registration/last-changed/expiry dates, days until expiry, domain age, status codes, nameservers, DNSSEC signing and whether the domain is registered |
| `/api/github-releases` | `get_github_releases` | $0.005 | The release history of a public GitHub repository: latest release tag, recent releases with publish dates, prerelease flags, asset counts and notes preview, plus average release cadence in days |
| `/api/full-site-audit` | `full_site_audit` | $0.10 | A premium composite website audit: orchestrates HTTP probe, SSL/TLS audit, security headers, DNS & email auth (SPF/DMARC/DKIM), tech stack, SEO metadata, and AI readiness (robots.txt/llms.txt) into a 0-100 score, A-F grade, and prioritized action plan |
| `/api/wallet-forensics` | `wallet_forensics` | $0.15 | Premium Base mainnet wallet forensics: resolves ENS, fetches ETH & major ERC-20 balances with live USD valuation, inspects contract/proxy status, decodes recent transactions & token transfers, classifies entity profile, and computes trust score & risk signals |
| `/api/deep-repo-audit` | `deep_repo_audit` | $0.08 | A premium GitHub repository technical & supply-chain audit: combines repo health, release cadence & semver discipline, CI workflows, SECURITY.md/license, package.json dependency/test checks, and OpenAPI/MCP/x402/llms.txt AI-readiness signals |
| `/api/dependency-vulns` | `scan_dependency_vulns` | $0.012 | Check up to 20 exact dependency versions for known vulnerabilities, CVEs and malicious packages using OSV.dev, including fixed versions (`package` + `version`, `ecosystem`, or `packages`) |
| `/api/knowledge-search` | `search_knowledge` | $0.005 | Search Wikipedia, Hacker News and arXiv in parallel and return compact results with source links (`q`, optional `limit`, `lang`, `sort`, `sinceDays`, `sources`) |
| `/api/weather` | `get_weather_forecast` | $0.003 | Current weather and up to 7 days of hourly and daily forecasts from [MET Norway](https://api.met.no/) (CC BY 4.0): temperature, precipitation, wind and humidity (`city`, or `latitude` + `longitude`; optional `days`, `hours`, `units`, `timezone`) |
| `/api/currency-convert` | `convert_currency` | $0.002 | Convert fiat currencies and cryptocurrencies to up to 10 targets using current or historical ECB reference rates and DefiLlama crypto prices (`amount`, `from`, `to`, optional historical `date` in YYYY-MM-DD format) |
| `/api/crypto-analysis` | `analyze_crypto_market` | $0.012 | Cryptocurrency technical analysis for 21 assets on 1h, 4h or 1d intervals: returns, RSI, MACD, moving averages, Bollinger Bands, volatility, price levels, perpetual funding and open interest, and Fear and Greed (`symbol`, `interval`, `candles`) |
| `/api/news-search` | `search_news` | $0.006 | Latest news and headlines from multiple publishers, grouped into deduplicated stories with source links, in 12 languages (`q`, `category`, `lang`, `limit`, `sinceHours`, `sort`) |
| `/api/prediction-markets` | `search_prediction_markets` | $0.006 | Prediction market odds and outcome probabilities from Polymarket and Manifold, with 24-hour changes, trading volume, liquidity, closing dates and source links (`q`, `source`, `limit`, `sort`, `minLiquidity`, `includeMultipleChoice`, `slug`) |
| `/api/crypto-briefing` | `get_crypto_briefing` | $0.020 | Combined crypto market briefing: prices, 24-hour and 7-day changes, asset-linked news, headline sentiment, Fear and Greed Index, perpetual funding rates and related prediction market odds (`symbols`, `limit`, `sinceHours`) |

## Free Discovery Endpoints

- `GET /health` — service health check
- `GET /openapi.json` — OpenAPI 3.1 specification
- `GET /.well-known/x402` — x402 v2 resource manifest
- `GET /.well-known/agent.json` — Agent2Agent (A2A) Agent Card
- `GET /llms.txt` — LLM-friendly plain-text overview
- `POST /mcp` — Streamable HTTP MCP (`initialize` and `tools/list` are free; `tools/call` settles via x402 v2)

## Self-Hosting on Cloudflare Workers

```bash
npm install
npm test
npm run typecheck
# Set your own PAY_TO_ADDRESS in wrangler.jsonc
npm run deploy
```

## Tech Stack

- **Runtime:** Cloudflare Workers (Edge, ~1 ms cold start)
- **Framework:** Hono + TypeScript
- **Payments:** x402 v2 (USDC on Base Mainnet, `eip155:8453`)
- **Protocols:** Streamable HTTP MCP, OpenAPI 3.1, Agent2Agent (A2A)
- **Security:** Built-in SSRF protection blocking private/internal IP ranges and metadata endpoints

## License

MIT
