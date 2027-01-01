import type { PaidRouteConfig } from "./types";

export const PAID_ROUTES: Record<
  "md" | "pageMeta" | "validate" | "dns" | "mcpAudit" | "webSecurity" | "extractData" | "basePeek" | "tokenSafety" | "gasQuote" | "githubAudit" | "openapiLint" | "sitemapCrawl" | "pageDiff" | "rssDigest" | "baseTxDecode" | "ensResolve" | "domainIntel" | "jwtInspect" | "cronExplain" | "baseBalances" | "httpProbe" | "emailAuth" | "aiReadiness"
  | "x402Audit"
  | "chainTvl"
  | "techStack"
  | "contractInfo"
  | "dexQuote"
  | "sslAudit"
  | "whoisRdap"
  | "githubReleases"
  | "fullSiteAudit"
  | "walletForensics"
  | "deepRepoAudit"
  | "dependencyVulns"
  | "knowledgeSearch"
  | "weather"
  | "currencyConvert"
  | "cryptoAnalysis"
  | "newsSearch"
  | "predictionMarkets"
  | "cryptoBriefing",
  PaidRouteConfig
> = {
  md: {
    priceUsd: "$0.003",
    amountAtomic: "3000", // 0.003 USDC (6 decimals)
    description:
      "Use when you need to fetch any public web page URL and convert its HTML into clean, compact Markdown without scripts, styles, navigation, or boilerplate.",
    tags: ["markdown", "web", "scraping", "html-to-markdown", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            url: "https://example.com",
            maxChars: "50000",
          },
        },
        output: {
          type: "json",
          example: {
            url: "https://example.com/",
            status: 200,
            contentType: "text/html; charset=UTF-8",
            title: "Example Domain",
            markdown: "# Example Domain\n\nThis domain is for use in illustrative examples.",
            charCount: 74,
            truncated: false,
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                  maxChars: { type: "string" },
                },
                required: ["url"],
              },
              body: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                  maxChars: { type: "integer", minimum: 500, maximum: 200000 },
                },
                required: ["url"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
              example: { type: "object" },
            },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },

  pageMeta: {
    priceUsd: "$0.002",
    amountAtomic: "2000", // 0.002 USDC
    description:
      "Use when you need structured metadata from a public web page URL: title, description, OpenGraph tags, Twitter cards, canonical URL, language, favicon, and resolved links.",
    tags: ["metadata", "opengraph", "seo", "links", "web", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            url: "https://example.com",
            maxLinks: "50",
          },
        },
        output: {
          type: "json",
          example: {
            url: "https://example.com/",
            status: 200,
            title: "Example Domain",
            description: null,
            canonical: "https://example.com/",
            language: "en",
            favicon: "https://example.com/favicon.ico",
            openGraph: {},
            twitter: {},
            links: [
              {
                text: "More information...",
                href: "https://www.iana.org/domains/example",
                external: true,
              },
            ],
            linkCount: 1,
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                  maxLinks: { type: "string" },
                },
                required: ["url"],
              },
              body: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                  maxLinks: { type: "integer", minimum: 1, maximum: 200 },
                },
                required: ["url"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
              example: { type: "object" },
            },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },

  validate: {
    priceUsd: "$0.002",
    amountAtomic: "2000", // 0.002 USDC
    description:
      "Use when you need deterministic validation of IBAN bank numbers (MOD-97 + country length), EAN/UPC barcodes (GS1 check digit), email addresses (syntax + optional MX DNS check), or JSON payloads against a JSON Schema.",
    tags: ["validation", "iban", "ean", "email", "json-schema", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "POST",
          bodyType: "json",
          body: {
            type: "iban",
            value: "SK3112000000198742637541",
          },
        },
        output: {
          type: "json",
          example: {
            type: "iban",
            valid: true,
            country: "SK",
            normalized: "SK3112000000198742637541",
            formatted: "SK31 1200 0000 1987 4263 7541",
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", const: "POST" },
              bodyType: { type: "string", const: "json" },
              body: {
                type: "object",
                properties: {
                  type: {
                    type: "string",
                    enum: ["iban", "ean", "email", "json_schema"],
                  },
                  value: {},
                  checkMx: { type: "boolean" },
                  schema: { type: "object" },
                },
                required: ["type", "value"],
              },
            },
            required: ["type", "method", "bodyType", "body"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
              example: { type: "object" },
            },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },

  dns: {
    priceUsd: "$0.002",
    amountAtomic: "2000", // 0.002 USDC
    description:
      "Use when you need to look up DNS records (A, AAAA, MX, TXT, CNAME, NS) and inspect SPF and DMARC email authentication policies for any domain via Cloudflare DNS-over-HTTPS.",
    tags: ["dns", "spf", "dmarc", "email-security", "network", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            domain: "cloudflare.com",
            types: "A,MX,TXT",
          },
        },
        output: {
          type: "json",
          example: {
            domain: "cloudflare.com",
            records: {
              A: [{ name: "cloudflare.com", ttl: 300, data: "104.16.132.229" }],
            },
            emailAuth: {
              spf: { found: true, record: "v=spf1 ..." },
              dmarc: { found: true, record: "v=DMARC1; p=reject; ...", policy: "reject" },
            },
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  domain: { type: "string" },
                  types: { type: "string" },
                  checkEmailAuth: { type: "string" },
                },
                required: ["domain"],
              },
              body: {
                type: "object",
                properties: {
                  domain: { type: "string" },
                  types: { type: "array", items: { type: "string" } },
                  checkEmailAuth: { type: "boolean" },
                },
                required: ["domain"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
              example: { type: "object" },
            },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },
  mcpAudit: {
    priceUsd: "$0.015",
    amountAtomic: "15000", // 0.015 USDC (6 decimals)
    description:
      "Use when you need to perform a pre-install security audit of an npm or MCP server package, inspecting lifecycle scripts, suspicious shell patterns, dependency surface, license, repository, and maintainers.",
    tags: ["security", "audit", "npm", "mcp", "supply-chain", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            package: "@modelcontextprotocol/server-filesystem",
            version: "latest",
          },
        },
        output: {
          type: "json",
          example: {
            package: "@modelcontextprotocol/server-filesystem",
            version: "0.6.2",
            verdict: "safe",
            riskScore: 0,
            findings: [],
            scripts: {},
            dependencyCount: 5,
            hasBin: true,
            license: "MIT",
            repository: "https://github.com/modelcontextprotocol/servers",
            maintainersCount: 3,
            isMcpPackage: true,
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  package: { type: "string" },
                  version: { type: "string" },
                },
                required: ["package"],
              },
              body: {
                type: "object",
                properties: {
                  package: { type: "string" },
                  version: { type: "string" },
                },
                required: ["package"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
              example: { type: "object" },
            },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },

  webSecurity: {
    priceUsd: "$0.008",
    amountAtomic: "8000", // 0.008 USDC (6 decimals)
    description:
      "Use when you need to audit a website's security posture including HTTPS enforcement, redirect chain, HTTP security headers (HSTS, CSP, X-Frame-Options, etc.), robots.txt, sitemap.xml, and SPF/DMARC/CAA DNS records.",
    tags: ["security", "headers", "https", "dns", "audit", "web"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            url: "https://cloudflare.com",
          },
        },
        output: {
          type: "json",
          example: {
            url: "https://cloudflare.com/",
            finalUrl: "https://www.cloudflare.com/",
            status: 200,
            httpsEnforced: true,
            redirectChain: [{ url: "https://cloudflare.com/", status: 301 }],
            grade: "A",
            score: 95,
            headers: {
              "strict-transport-security": "max-age=31536000",
              "content-security-policy": "default-src 'self'",
              "x-frame-options": "DENY",
              "x-content-type-options": "nosniff",
              "referrer-policy": "strict-origin-when-cross-origin",
              "permissions-policy": null,
            },
            missingHeaders: ["permissions-policy"],
            robotsTxt: { found: true, status: 200, url: "https://cloudflare.com/robots.txt" },
            sitemapXml: { found: true, status: 200, url: "https://cloudflare.com/sitemap.xml" },
            dnsSecurity: { hasSpf: true, hasDmarc: true, hasCaa: true },
            recommendations: ['Add the "permissions-policy" HTTP response header.'],
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: { url: { type: "string", format: "uri" } },
                required: ["url"],
              },
              body: {
                type: "object",
                properties: { url: { type: "string", format: "uri" } },
                required: ["url"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
              example: { type: "object" },
            },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },

  extractData: {
    priceUsd: "$0.005",
    amountAtomic: "5000", // 0.005 USDC (6 decimals)
    description:
      "Use when you need to deterministically extract structured data from any public web page including JSON-LD / Schema.org blocks, HTML tables as JSON, RSS/Atom feeds, public emails, and social profile links.",
    tags: ["extraction", "json-ld", "tables", "rss", "scraping", "structured-data"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            url: "https://example.com",
          },
        },
        output: {
          type: "json",
          example: {
            url: "https://example.com/",
            title: "Example Domain",
            jsonLd: [],
            tables: [],
            feeds: [],
            contacts: { emails: [], socialLinks: [] },
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: { url: { type: "string", format: "uri" } },
                required: ["url"],
              },
              body: {
                type: "object",
                properties: { url: { type: "string", format: "uri" } },
                required: ["url"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
              example: { type: "object" },
            },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },

  basePeek: {
    priceUsd: "$0.005",
    amountAtomic: "5000", // 0.005 USDC (6 decimals)
    description:
      "Use when you need a fast on-chain lookup on Base mainnet (eip155:8453) for an address (ETH balance, USDC balance, EOA vs contract, nonce) or a transaction hash (status, from, to, value, block, gas used).",
    tags: ["base", "onchain", "evm", "usdc", "blockchain", "web3"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
          },
        },
        output: {
          type: "json",
          example: {
            kind: "address",
            address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
            ethBalance: "0",
            usdcBalance: "0",
            type: "contract",
            nonce: 1,
            basescanUrl: "https://basescan.org/address/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  address: { type: "string" },
                  tx: { type: "string" },
                },
              },
              body: {
                type: "object",
                properties: {
                  address: { type: "string" },
                  tx: { type: "string" },
                },
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
              example: { type: "object" },
            },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },

  tokenSafety: {
    priceUsd: "$0.015",
    amountAtomic: "15000", // 0.015 USDC (6 decimals)
    description:
      "Use when you need a real-time EVM/Base token security and rug-pull check (honeypot, buy/sell tax, mintable, proxy, blacklist, owner privileges, DEX liquidity, 24h volume, and 0-100 risk score) across Base, Ethereum, Arbitrum, Optimism, Polygon, and BSC.",
    tags: ["token", "security", "rugcheck", "honeypot", "defi", "base", "evm"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
            chain: "base",
          },
        },
        output: {
          type: "json",
          example: {
            address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
            chain: "base",
            chainId: 8453,
            name: "USD Coin",
            symbol: "USDC",
            verdict: "caution",
            riskScore: 28,
            warnings: [
              "Transfers can be paused by admin/owner",
              "Token supply is mintable by privileged role",
              "Upgradeable proxy contract (implementation can change)",
              "Contract includes address blacklist functionality",
            ],
            security: {
              isHoneypot: false,
              isOpenSource: true,
              isProxy: true,
              isMintable: true,
              buyTaxPercent: 0,
              sellTaxPercent: 0,
              holderCount: 13140130,
            },
            market: {
              priceUsd: 1.0,
              totalLiquidityUsd: 150000000,
              volume24hUsd: 80000000,
              pairCount: 30,
              topDex: "uniswap",
            },
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  address: { type: "string" },
                  chain: { type: "string" },
                },
                required: ["address"],
              },
              body: {
                type: "object",
                properties: {
                  address: { type: "string" },
                  chain: { type: "string" },
                },
                required: ["address"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
              example: { type: "object" },
            },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },

  gasQuote: {
    priceUsd: "$0.005",
    amountAtomic: "5000", // 0.005 USDC (6 decimals)
    description:
      "Use when you need live multi-chain EVM gas prices (baseFee, priorityFee, recommendedMaxFee in gwei) and exact USD transaction cost estimates for ETH transfer, ERC-20 transfer, DEX swap, NFT mint, or a custom gasLimit on Base, Ethereum, Arbitrum, Optimism, Polygon, or all chains at once.",
    tags: ["gas", "evm", "fees", "base", "ethereum", "arbitrum", "optimism", "polygon"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            chain: "base",
          },
        },
        output: {
          type: "json",
          example: {
            chain: "base",
            chainId: 8453,
            nativeSymbol: "ETH",
            nativePriceUsd: 1519.48,
            blockNumber: 74121707,
            gasPriceGwei: 0.006,
            baseFeeGwei: 0.005,
            priorityFeeGwei: 0.001,
            recommendedMaxFeeGwei: 0.011,
            estimates: {
              nativeTransfer: { gasLimit: 21000, nativeCost: 0.000000126, usdCost: 0.000191 },
              erc20Transfer: { gasLimit: 65000, nativeCost: 0.00000039, usdCost: 0.000593 },
              dexSwap: { gasLimit: 180000, nativeCost: 0.00000108, usdCost: 0.001641 },
              nftMint: { gasLimit: 150000, nativeCost: 0.0000009, usdCost: 0.001368 },
            },
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  chain: { type: "string" },
                  gasLimit: { type: "string" },
                },
              },
              body: {
                type: "object",
                properties: {
                  chain: { type: "string" },
                  gasLimit: { type: "integer", minimum: 21000, maximum: 30000000 },
                },
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
              example: { type: "object" },
            },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },
  githubAudit: {
    priceUsd: "$0.010",
    amountAtomic: "10000", // 0.010 USDC
    description:
      "Use when you need a health, maintenance, and governance audit of any public GitHub repository (stars, forks, open issues ratio, license, SECURITY.md, README, Code of Conduct, staleness, and 0-100 score/grade) before adopting a dependency.",
    tags: ["github", "security", "open-source", "repository", "audit", "due-diligence", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            repo: "honojs/hono",
          },
        },
        output: {
          type: "json",
          example: {
            repo: "honojs/hono",
            htmlUrl: "https://github.com/honojs/hono",
            description: "Web framework built on Web Standards",
            score: 92,
            grade: "A",
            stars: 24500,
            forks: 780,
            openIssues: 120,
            openIssuesToStarsRatio: 0.0049,
            license: "MIT",
            hasSecurityPolicy: true,
            hasReadme: true,
            hasCodeOfConduct: true,
            hasContributing: true,
            communityHealthPercentage: 100,
            archived: false,
            fork: false,
            defaultBranch: "main",
            language: "TypeScript",
            topics: ["cloudflare-workers", "web-framework"],
            pushedAt: "2026-12-20T10:00:00Z",
            daysSinceLastPush: 3,
            findings: ["Actively maintained (last push 3 days ago).", "Open-source license detected: MIT."],
            warnings: [],
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  repo: { type: "string" },
                },
                required: ["repo"],
              },
              body: {
                type: "object",
                properties: {
                  repo: { type: "string" },
                },
                required: ["repo"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
              example: { type: "object" },
            },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },
  openapiLint: {
    priceUsd: "$0.005",
    amountAtomic: "5000", // 0.005 USDC
    description:
      "Use when you need to lint and score an OpenAPI 3.x JSON specification (by URL or inline JSON) for schema quality, operationIds, error responses, and AI-agent / x402 payment readiness.",
    tags: ["openapi", "swagger", "lint", "api-quality", "x402", "schema", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            url: "https://x402-agent-utils.quantmesh.workers.dev/openapi.json",
          },
        },
        output: {
          type: "json",
          example: {
            source: "https://x402-agent-utils.quantmesh.workers.dev/openapi.json",
            openapiVersion: "3.1.0",
            title: "Agent Utils x402 API",
            score: 100,
            grade: "A",
            agentReadiness: {
              hasUseWhenDescriptions: true,
              hasX402PaymentDocs: true,
              hasStructuredJsonSchemas: true,
              score: 100,
            },
            stats: {
              paths: 14,
              operations: 27,
              schemas: 0,
              operationsWithId: 27,
              operationsWithDescription: 27,
              operationsWith402: 27,
            },
            errors: [],
            warnings: [],
            recommendations: [],
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                },
              },
              body: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                  spec: { type: "object" },
                },
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
              example: { type: "object" },
            },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },
  sitemapCrawl: {
    priceUsd: "$0.005",
    amountAtomic: "5000", // 0.005 USDC
    description:
      "Use when you need to discover a website's robots.txt crawl rules, sitemap index files, and structured page URLs (with lastmod, priority, changefreq) before scraping or indexing.",
    tags: ["sitemap", "robots-txt", "seo", "crawling", "web", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            url: "https://example.com",
            maxUrls: "50",
          },
        },
        output: {
          type: "json",
          example: {
            origin: "https://example.com",
            robotsTxtUrl: "https://example.com/robots.txt",
            robotsFound: true,
            robots: {
              rulesCount: 1,
              userAgents: ["*"],
              allowCount: 1,
              disallowCount: 0,
              sitemaps: ["https://example.com/sitemap.xml"],
              rules: [{ userAgent: "*", allow: ["/"], disallow: [] }],
            },
            sitemapsFetched: ["https://example.com/sitemap.xml"],
            totalUrlsFound: 2,
            returnedCount: 2,
            truncated: false,
            urls: [
              { loc: "https://example.com/", lastmod: "2026-12-01", priority: "1.0" },
            ],
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                  maxUrls: { type: "string" },
                },
                required: ["url"],
              },
              body: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                  maxUrls: { type: "integer", minimum: 1, maximum: 200 },
                },
                required: ["url"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
              example: { type: "object" },
            },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },
  pageDiff: {
    priceUsd: "$0.005",
    amountAtomic: "5000", // 0.005 USDC
    description:
      "Use when you need a fast line-level diff, similarity score, added/removed lines, and concise hunks between two text/markdown/JSON snapshots or two live public web page URLs.",
    tags: ["diff", "monitoring", "web", "change-detection", "text", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "POST",
          body: {
            before: "Price: $10\nStatus: Active",
            after: "Price: $12\nStatus: Active",
          },
        },
        output: {
          type: "json",
          example: {
            mode: "text",
            changed: true,
            similarity: 0.5,
            beforeLineCount: 2,
            afterLineCount: 2,
            addedCount: 1,
            removedCount: 1,
            unchangedCount: 1,
            addedLines: ["Price: $12"],
            removedLines: ["Price: $10"],
            hunks: [
              { beforeStart: 1, afterStart: 1, lines: ["-Price: $10", "+Price: $12", " Status: Active"] },
            ],
            truncated: false,
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  urlA: { type: "string", format: "uri" },
                  urlB: { type: "string", format: "uri" },
                },
              },
              body: {
                type: "object",
                properties: {
                  before: { type: "string" },
                  after: { type: "string" },
                  urlA: { type: "string", format: "uri" },
                  urlB: { type: "string", format: "uri" },
                  maxDiffLines: { type: "integer", minimum: 1, maximum: 300 },
                  ignoreWhitespace: { type: "boolean" },
                },
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
              example: { type: "object" },
            },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },
  rssDigest: {
    priceUsd: "$0.003",
    amountAtomic: "3000", // 0.003 USDC
    description:
      "Use when you need to fetch any public RSS 2.0 or Atom feed URL and parse it into clean, structured JSON with feed metadata and HTML-stripped item summaries.",
    tags: ["rss", "atom", "feed", "news", "xml", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            url: "https://blog.cloudflare.com/rss/",
            limit: "10",
          },
        },
        output: {
          type: "json",
          example: {
            url: "https://blog.cloudflare.com/rss/",
            format: "rss",
            title: "The Cloudflare Blog",
            description: "Updates from Cloudflare",
            link: "https://blog.cloudflare.com/",
            language: "en",
            lastBuildDate: "Wed, 23 Dec 2026 12:00:00 GMT",
            totalItemsFound: 20,
            returnedCount: 10,
            items: [
              {
                title: "Example Post",
                link: "https://blog.cloudflare.com/example/",
                pubDate: "Wed, 23 Dec 2026 12:00:00 GMT",
                author: "Cloudflare",
                summary: "Clean summary without HTML tags.",
                categories: ["Developers"],
              },
            ],
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                  limit: { type: "string" },
                },
                required: ["url"],
              },
              body: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                  limit: { type: "integer", minimum: 1, maximum: 50 },
                },
                required: ["url"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: { type: { type: "string", const: "json" }, example: { type: "object" } },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },
  baseTxDecode: {
    priceUsd: "$0.005",
    amountAtomic: "5000", // 0.005 USDC
    description:
      "Use when you need to decode a Base mainnet transaction hash into status, gas fee in ETH and USD, 4-byte method selector name, and human-readable ERC-20 Transfer/Approval events including Base USDC.",
    tags: ["base", "ethereum", "transaction", "decode", "erc20", "usdc", "crypto"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            txHash: "0x0000000000000000000000000000000000000000000000000000000000000000",
          },
        },
        output: {
          type: "json",
          example: {
            txHash: "0x0000000000000000000000000000000000000000000000000000000000000000",
            network: "base",
            status: "success",
            blockNumber: 25000000,
            from: "0x1111111111111111111111111111111111111111",
            to: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
            nonce: 1,
            valueWei: "0",
            valueEth: "0",
            gasLimit: 80000,
            gasUsed: 52000,
            effectiveGasPriceGwei: 0.005,
            feeEth: "0.00000026",
            feeUsd: 0.0004,
            ethPriceUsd: 1520,
            methodSelector: "0xa9059cbb",
            methodName: "transfer(address,uint256)",
            erc20Events: [
              {
                type: "Transfer",
                tokenAddress: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
                tokenSymbol: "USDC",
                tokenDecimals: 6,
                from: "0x1111111111111111111111111111111111111111",
                to: "0x2222222222222222222222222222222222222222",
                amountRaw: "2000",
                amountFormatted: "0.002",
                logIndex: 0,
              },
            ],
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: { txHash: { type: "string" } },
                required: ["txHash"],
              },
              body: {
                type: "object",
                properties: { txHash: { type: "string" } },
                required: ["txHash"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: { type: { type: "string", const: "json" }, example: { type: "object" } },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },
  ensResolve: {
    priceUsd: "$0.003",
    amountAtomic: "3000", // 0.003 USDC
    description:
      "Use when you need forward or reverse resolution for Ethereum ENS (.eth) names, Base Basenames (.base.eth), or 0x EVM addresses with avatar metadata.",
    tags: ["ens", "basenames", "ethereum", "base", "identity", "crypto"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: { query: "vitalik.eth" },
        },
        output: {
          type: "json",
          example: {
            query: "vitalik.eth",
            direction: "forward",
            resolved: true,
            name: "vitalik.eth",
            displayName: "vitalik.eth",
            address: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045",
            network: "ethereum",
            avatar: "https://metadata.ens.domains/mainnet/avatar/vitalik.eth",
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: { query: { type: "string" } },
                required: ["query"],
              },
              body: {
                type: "object",
                properties: { query: { type: "string" } },
                required: ["query"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: { type: { type: "string", const: "json" }, example: { type: "object" } },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },
  domainIntel: {
    priceUsd: "$0.008",
    amountAtomic: "8000", // 0.008 USDC
    description:
      "Use when you need a complete domain intelligence report combining Cloudflare DNS (A, AAAA, NS, MX, TXT, DNSSEC), email authentication score (SPF/DMARC), authoritative RDAP registration age/registrar/expiry, and risk flags.",
    tags: ["domain", "rdap", "whois", "dns", "security", "intel", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: { domain: "cloudflare.com" },
        },
        output: {
          type: "json",
          example: {
            domain: "cloudflare.com",
            tld: "com",
            dns: {
              a: ["104.16.132.229"],
              aaaa: ["2606:4700::6810:84e5"],
              ns: ["ns3.cloudflare.com"],
              mx: ["10 mail.cloudflare.com."],
              txt: ["v=spf1 include:_spf.mx.cloudflare.net -all"],
              dnssecValidated: true,
            },
            emailAuth: {
              hasSpf: true,
              spfRecord: "v=spf1 include:_spf.mx.cloudflare.net -all",
              hasDmarc: true,
              dmarcPolicy: "reject",
              score: 100,
            },
            rdapAvailable: true,
            rdap: {
              registrar: "Cloudflare, Inc.",
              createdAt: "2009-02-17T22:07:54Z",
              updatedAt: "2024-01-10T00:00:00Z",
              expiresAt: "2033-02-17T22:07:54Z",
              ageDays: 6150,
              daysUntilExpiry: 2600,
              statuses: ["client delete prohibited"],
            },
            riskFlags: [],
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: { domain: { type: "string" } },
                required: ["domain"],
              },
              body: {
                type: "object",
                properties: { domain: { type: "string" } },
                required: ["domain"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: { type: { type: "string", const: "json" }, example: { type: "object" } },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },
  jwtInspect: {
    priceUsd: "$0.002",
    amountAtomic: "2000", // 0.002 USDC
    description:
      "Use when you need to safely decode a JWT header and payload via POST, check alg security (e.g. alg:none), evaluate exp/nbf/iat expiration timing, and score token hygiene without leaking tokens in URLs.",
    tags: ["jwt", "auth", "security", "developer", "decode", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "POST",
          body: {
            token: "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwiaXNzIjoiZXhhbXBsZSIsImF1ZCI6ImFwaSIsImV4cCI6MTkwMDAwMDAwMH0.sig",
          },
        },
        output: {
          type: "json",
          example: {
            header: { alg: "RS256", typ: "JWT" },
            payload: { sub: "1234567890", iss: "example", aud: "api", exp: 1900000000 },
            signaturePresent: true,
            signatureVerified: false,
            verificationNote:
              "Structural inspection only; cryptographic signature was not verified because no secret or JWKS was provided.",
            timing: {
              issuedAt: null,
              notBefore: null,
              expiresAt: "2030-03-17T17:46:40.000Z",
              isExpired: false,
              expiresInSeconds: 101800000,
              notYetValid: null,
              ageSeconds: null,
            },
            standardClaims: { iss: "example", sub: "1234567890", aud: "api", jti: null },
            securityScore: 100,
            grade: "A",
            findings: [],
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", const: "POST" },
              body: {
                type: "object",
                properties: { token: { type: "string" } },
                required: ["token"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: { type: { type: "string", const: "json" }, example: { type: "object" } },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },
  cronExplain: {
    priceUsd: "$0.002",
    amountAtomic: "2000", // 0.002 USDC
    description:
      "Use when you need to validate a 5-field cron expression (or @macro), translate it into plain English, flag high-frequency pitfalls, and calculate the next exact UTC execution timestamps.",
    tags: ["cron", "schedule", "devops", "developer", "time", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: { expression: "0 9 * * 1-5", count: "5" },
        },
        output: {
          type: "json",
          example: {
            expression: "0 9 * * 1-5",
            normalizedExpression: "0 9 * * 1-5",
            description: "At 09:00 UTC, Monday through Friday",
            fields: { minute: "0", hour: "9", dayOfMonth: "*", month: "*", dayOfWeek: "1-5" },
            highFrequencyWarning: false,
            warnings: [],
            from: "2026-12-23T12:00:00.000Z",
            nextRunsUtc: [
              "2026-12-24T09:00:00.000Z",
              "2026-12-25T09:00:00.000Z",
              "2026-12-28T09:00:00.000Z",
              "2026-12-29T09:00:00.000Z",
              "2026-12-30T09:00:00.000Z",
            ],
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  expression: { type: "string" },
                  count: { type: "string" },
                  from: { type: "string" },
                },
                required: ["expression"],
              },
              body: {
                type: "object",
                properties: {
                  expression: { type: "string" },
                  count: { type: "integer", minimum: 1, maximum: 20 },
                  from: { type: "string", format: "date-time" },
                },
                required: ["expression"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: { type: { type: "string", const: "json" }, example: { type: "object" } },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },
  baseBalances: {
    priceUsd: "$0.004",
    amountAtomic: "4000", // 0.004 USDC (6 decimals)
    description:
      "Use when you need a single-call Base mainnet portfolio check: returns ETH plus top ERC-20 token balances (USDC, WETH, cbBTC, DAI, USDbC) with USD values, gas readiness, and x402 USDC readiness.",
    tags: ["base", "balances", "usdc", "portfolio", "erc20", "wallet", "onchain"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: { address: "0x0c6ebca299ffee8114cdbf896aebdda376027df8" },
        },
        output: {
          type: "json",
          example: {
            address: "0x0c6ebca299ffee8114cdbf896aebdda376027df8",
            network: "base",
            chainId: 8453,
            pricesUsd: { eth: 2500, btc: 95000 },
            balances: [
              { symbol: "ETH", name: "Ether", contract: null, decimals: 18, raw: "0", formatted: "0", priceUsd: 2500, valueUsd: 0 },
              { symbol: "USDC", name: "USD Coin", contract: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6, raw: "2000", formatted: "0.002", priceUsd: 1, valueUsd: 0.002 },
            ],
            totalUsd: 0.002,
            hasGasForTx: false,
            hasUsdcForX402: true,
            nonZeroCount: 1,
            basescanUrl: "https://basescan.org/address/0x0c6ebca299ffee8114cdbf896aebdda376027df8",
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: { address: { type: "string" } },
                required: ["address"],
              },
              body: {
                type: "object",
                properties: { address: { type: "string" } },
                required: ["address"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: { type: { type: "string", const: "json" }, example: { type: "object" } },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },
  httpProbe: {
    priceUsd: "$0.003",
    amountAtomic: "3000", // 0.003 USDC (6 decimals)
    description:
      "Use when you need to probe any public HTTP/HTTPS endpoint for live status, latency, full redirect chain (up to 5 SSRF-checked hops), CORS, rate-limit headers, caching, and x402 payment detection.",
    tags: ["http", "probe", "uptime", "redirects", "cors", "x402", "latency", "api"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: { url: "https://example.com", method: "GET" },
        },
        output: {
          type: "json",
          example: {
            url: "https://example.com/",
            finalUrl: "https://example.com/",
            method: "GET",
            status: 200,
            ok: true,
            latencyMs: 92,
            redirectCount: 0,
            redirectChain: [],
            contentType: "text/html; charset=utf-8",
            contentLength: 1256,
            server: "cloudflare",
            cors: { accessControlAllowOrigin: null, accessControlAllowMethods: null, accessControlAllowHeaders: null },
            rateLimit: null,
            cacheControl: "max-age=604800",
            x402Detected: false,
            https: true,
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                  method: { type: "string", enum: ["GET", "HEAD"] },
                },
                required: ["url"],
              },
              body: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                  method: { type: "string", enum: ["GET", "HEAD"] },
                },
                required: ["url"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: { type: { type: "string", const: "json" }, example: { type: "object" } },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },

  emailAuth: {
    priceUsd: "$0.010",
    amountAtomic: "10000", // 0.010 USDC
    description:
      "Use when you need a full email deliverability and spoofing security audit for any domain via DNS-over-HTTPS: MX provider detection, deep SPF lookup count (RFC 7208 10-lookup check) and all-policy, DMARC policy/enforcement/reporting, common + custom DKIM selector detection, MTA-STS, TLS-RPT, BIMI, plus 0-100 score, grade, spoofing risk, and actionable fixes.",
    tags: ["email", "spf", "dmarc", "dkim", "security", "deliverability", "dns", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            domain: "github.com",
            selectors: "google,selector1",
          },
        },
        output: {
          type: "json",
          example: {
            domain: "github.com",
            score: 95,
            grade: "A+",
            spoofingRisk: "low",
            mx: { present: true, nullMx: false, provider: "Google Workspace", records: [{ priority: 1, host: "aspmx.l.google.com" }] },
            spf: { present: true, allPolicy: "softfail", directLookups: 4, estimatedTotalLookups: 7, exceedsLookupLimit: false },
            dmarc: { present: true, policy: "reject", pct: 100, enforcement: "enforced" },
            dkim: { detected: true, foundSelectors: [{ selector: "google", keyType: "rsa", revoked: false }] },
            issues: [],
            recommendations: [],
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  domain: { type: "string" },
                  selectors: { type: "string" },
                },
                required: ["domain"],
              },
              body: {
                type: "object",
                properties: {
                  domain: { type: "string" },
                  selectors: { type: "array", items: { type: "string" } },
                },
                required: ["domain"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: { type: { type: "string", const: "json" }, example: { type: "object" } },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },

  aiReadiness: {
    priceUsd: "$0.012",
    amountAtomic: "12000", // 0.012 USDC
    description:
      "Use when you need to audit any website's AI-agent and LLM readiness: parses robots.txt rules for 10 major AI crawlers (GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot, Google-Extended, GrokBot, etc.), checks /llms.txt, /llms-full.txt, /sitemap.xml, /.well-known/x402, /.well-known/agent.json, and homepage JSON-LD/OpenGraph/semantic HTML, returning a 0-100 score, grade, and prioritized recommendations.",
    tags: ["ai-readiness", "llms-txt", "robots-txt", "seo", "aeo", "x402", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            url: "https://example.com",
          },
        },
        output: {
          type: "json",
          example: {
            url: "https://example.com/",
            origin: "https://example.com",
            aiReadinessScore: 78,
            grade: "B",
            robots: { present: true, crawlerSummary: { totalChecked: 10, allowed: 10, partial: 0, disallowed: 0 } },
            llmsTxt: { present: true, status: 200, charCount: 2400, title: "Example Docs", headingCount: 5, linkCount: 12 },
            sitemap: { present: true, status: 200 },
            agentProtocols: { x402: { present: false, version: null, resourceCount: 0 }, a2aAgentCard: { present: false, name: null } },
            recommendations: [],
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                },
                required: ["url"],
              },
              body: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                },
                required: ["url"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: { type: { type: "string", const: "json" }, example: { type: "object" } },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },

  x402Audit: {
    priceUsd: "$0.012",
    amountAtomic: "12000", // 0.012 USDC
    description:
      "Use when you need to audit any x402 pay-per-request endpoint before paying or listing it: probes HTTP 402 latency, decodes x402 v2 PAYMENT-REQUIRED header or v1 JSON body, validates network/asset/payTo/scheme/amount, bazaar schema, description quality, /.well-known/x402 and /openapi.json, returning a 0-100 score, grade, issues, and recommendations.",
    tags: ["x402", "audit", "payments", "base", "usdc", "bazaar", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            url: "https://x402-agent-utils.quantmesh.workers.dev/api/md",
            method: "GET",
          },
        },
        output: {
          type: "json",
          example: {
            url: "https://x402-agent-utils.quantmesh.workers.dev/api/md",
            status: 402,
            latencyMs: 95,
            score: 100,
            grade: "A",
            x402Version: 2,
            payable: true,
            acceptsCount: 1,
            priceSummary: [{ network: "eip155:8453", scheme: "exact", amountAtomic: "3000", priceUsdEstimate: "$0.003" }],
            issues: [],
            recommendations: [],
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                  method: { type: "string", enum: ["GET", "POST"] },
                },
                required: ["url"],
              },
              body: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                  method: { type: "string", enum: ["GET", "POST"] },
                },
                required: ["url"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: { type: { type: "string", const: "json" }, example: { type: "object" } },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },

  chainTvl: {
    priceUsd: "$0.005",
    amountAtomic: "5000", // 0.005 USDC
    description:
      "Use when you need live DeFi Total Value Locked (TVL) rankings and market share across blockchains (Ethereum, Base, Solana, Arbitrum, BSC, etc.) from DefiLlama, with optional chain lookup, minTvlUsd filter, and top-N leaderboard.",
    tags: ["defi", "tvl", "chains", "base", "ethereum", "solana", "defillama", "crypto"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: {
            chain: "Base",
            limit: "15",
            minTvlUsd: "0",
          },
        },
        output: {
          type: "json",
          example: {
            source: "defillama",
            totalChainsCount: 350,
            totalDefiTvlUsd: 115000000000,
            matchedChain: { rank: 6, name: "Base", tvlUsd: 3500000000, marketSharePct: 3.04, tokenSymbol: null, chainId: 8453 },
            topChains: [{ rank: 1, name: "Ethereum", tvlUsd: 60000000000, marketSharePct: 52.17, tokenSymbol: "ETH", chainId: 1 }],
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  chain: { type: "string" },
                  limit: { type: "string" },
                  minTvlUsd: { type: "string" },
                },
              },
              body: {
                type: "object",
                properties: {
                  chain: { type: "string" },
                  limit: { type: "integer", minimum: 1, maximum: 50 },
                  minTvlUsd: { type: "number", minimum: 0 },
                },
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: { type: { type: "string", const: "json" }, example: { type: "object" } },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },

  techStack: {
    priceUsd: "$0.008",
    amountAtomic: "8000", // 0.008 USDC
    description:
      "Use when you need to fingerprint a public website's technology stack from HTTP headers and HTML: CDN/hosting (Cloudflare, Vercel, Netlify, Fastly, AWS CloudFront), frontend frameworks (Next.js, Nuxt, Astro, React, Vue, Tailwind), CMS/ecommerce (WordPress, Shopify, Webflow, Stripe), and analytics/tag managers (GA4, GTM, PostHog, Plausible).",
    tags: ["tech-stack", "fingerprint", "wappalyzer", "headers", "cdn", "framework", "web", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: { url: "https://example.com" },
        },
        output: {
          type: "json",
          example: {
            url: "https://example.com/",
            finalUrl: "https://example.com/",
            status: 200,
            categories: {
              cdn: ["Cloudflare"],
              framework: ["Next.js", "Tailwind CSS"],
              cms: [],
              ecommerce: [],
              analytics: ["Plausible Analytics"],
              hosting: ["Vercel"],
              other: [],
            },
            technologies: [
              { name: "Cloudflare", category: "cdn", confidence: "high", evidence: "Header cf-ray" },
              { name: "Next.js", category: "framework", confidence: "high", evidence: "Asset path /_next/static/" },
            ],
            headers: { server: "cloudflare", poweredBy: "Next.js", via: null, cacheControl: "public, max-age=0" },
            summary: "Detected 2 technologies on example.com: Cloudflare, Next.js.",
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: { url: { type: "string", format: "uri" } },
                required: ["url"],
              },
              body: {
                type: "object",
                properties: { url: { type: "string", format: "uri" } },
                required: ["url"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: { type: { type: "string", const: "json" }, example: { type: "object" } },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },

  contractInfo: {
    priceUsd: "$0.008",
    amountAtomic: "8000", // 0.008 USDC
    description:
      "Use when you need to inspect any Base mainnet (eip155:8453) smart contract or EOA address: bytecode size & hash, EIP-1967/EIP-1167 upgradeable proxy & implementation slots, ERC-20/ERC-721/ERC-1155 token standard & supply metadata, plus Blockscout verification status and top read/write ABI functions.",
    tags: ["base", "evm", "smart-contract", "abi", "proxy", "erc20", "erc721", "onchain", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" },
        },
        output: {
          type: "json",
          example: {
            address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
            network: "base",
            chainId: 8453,
            isContract: true,
            bytecodeSize: 1024,
            proxy: { isProxy: true, proxyType: "eip1967", implementation: "0x2ce6311ddae708829bc0784c967b7d87d19fd78b", admin: null },
            tokenStandard: "ERC-20",
            erc20: { name: "USD Coin", symbol: "USDC", decimals: 6, totalSupplyRaw: "3500000000000000", totalSupplyFormatted: "3500000000" },
            verification: { source: "blockscout", available: true, isVerified: true, contractName: "FiatTokenProxy", abiFunctionCount: 12, readFunctions: ["implementation", "admin"], writeFunctions: ["upgradeTo"] },
            summary: "FiatTokenProxy (ERC-20) on Base | 1024 bytes | proxy (eip1967 -> 0x2ce6311ddae708829bc0784c967b7d87d19fd78b) | verified on Blockscout (12 ABI functions)",
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: { address: { type: "string" } },
                required: ["address"],
              },
              body: {
                type: "object",
                properties: { address: { type: "string" } },
                required: ["address"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: { type: { type: "string", const: "json" }, example: { type: "object" } },
            required: ["type"],
          },
        },
        required: ["input"],
      },
    },
  },

  dexQuote: {
    priceUsd: "$0.005",
    amountAtomic: "5000", // 0.005 USDC
    description:
      "Use when you need live multi-chain DEX price, USD liquidity, 24h volume, FDV/market cap, and buy/sell activity for any token address (Base, Ethereum, Arbitrum, Solana) or ticker/name via DexScreener.",
    tags: ["dex", "price", "liquidity", "defi", "dexscreener", "base", "solana", "token", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: { query: "USDC", chain: "base", limit: "5" },
        },
        output: {
          type: "json",
          example: {
            query: "USDC",
            lookupType: "search",
            chainFilter: "base",
            totalMatched: 12,
            returnedCount: 1,
            topPair: {
              chainId: "base",
              dexId: "aerodrome",
              pairAddress: "0x...",
              baseToken: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", symbol: "USDC", name: "USD Coin" },
              quoteToken: { symbol: "WETH" },
              priceUsd: 1.0,
              liquidityUsd: 42500000,
              fdv: 3200000000,
              marketCap: 3200000000,
              volume24hUsd: 18500000,
              priceChange: { m5: 0, h1: 0.01, h6: 0, h24: 0.02 },
              txns24h: { buys: 4200, sells: 4100 },
              url: "https://dexscreener.com/base/0x...",
            },
            pairs: [],
            summary: "Top pair for USDC/WETH on base (aerodrome): price $1, liquidity $42,500,000 (12 matched).",
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  query: { type: "string", description: "Token address (EVM 0x... or Solana mint) or ticker/name" },
                  chain: { type: "string", description: "Optional chain filter (e.g. base, solana, ethereum, arbitrum)" },
                  limit: { type: "string", description: "Max pairs to return (1-10, default 5)" },
                },
                required: ["query"],
              },
              body: {
                type: "object",
                properties: {
                  query: { type: "string" },
                  chain: { type: "string" },
                  limit: { type: "integer", minimum: 1, maximum: 10 },
                },
                required: ["query"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
            },
          },
        },
        required: ["input"],
      },
    },
  },

  sslAudit: {
    priceUsd: "$0.006",
    amountAtomic: "6000", // 0.006 USDC
    description:
      "Use when you need to audit a public domain's SSL/TLS posture: live HTTPS reachability, HTTP-to-HTTPS redirect, HSTS (max-age, includeSubDomains, preload), CSP/X-Frame-Options, Certificate Transparency (crt.sh) leaf cert expiry/SANs/wildcard, and a 0-100 A-F grade.",
    tags: ["ssl", "tls", "certificate", "hsts", "security", "ct-logs", "domain", "agent-utils"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: { domain: "example.com" },
        },
        output: {
          type: "json",
          example: {
            domain: "example.com",
            httpsReachable: true,
            httpsStatus: 200,
            httpsError: null,
            httpStatus: 301,
            httpRedirectsToHttps: true,
            httpRedirectLocation: "https://example.com/",
            hsts: { present: true, maxAge: 31536000, includeSubDomains: true, preload: false, raw: "max-age=31536000; includeSubDomains" },
            securityHeaders: { csp: true, xFrameOptions: "DENY" },
            ctAvailable: true,
            certificate: {
              issuer: "C=US, O=DigiCert Inc, CN=DigiCert Global G2 TLS RSA SHA256 2020 CA1",
              commonName: "www.example.org",
              notBefore: "2026-01-01T00:00:00",
              notAfter: "2027-01-01T00:00:00",
              daysUntilExpiry: 200,
              isExpired: false,
              isExpiringSoon: false,
              isWildcard: false,
              sanCount: 2,
              sampleSans: ["example.com", "www.example.com"],
              recentCertCount: 4,
            },
            score: 100,
            grade: "A",
            issues: [],
            summary: "SSL/TLS audit for example.com: Grade A (100/100). HTTPS reachable (HTTP 200), HTTP->HTTPS redirect yes, HSTS enabled.",
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  domain: { type: "string", description: "Public domain name or URL to audit" },
                },
                required: ["domain"],
              },
              body: {
                type: "object",
                properties: {
                  domain: { type: "string" },
                },
                required: ["domain"],
              },
            },
            required: ["type", "method"],
          },
          output: {
            type: "object",
            properties: {
              type: { type: "string", const: "json" },
            },
          },
        },
        required: ["input"],
      },
    },
  },
  whoisRdap: {
    "priceUsd": "$0.004",
    "amountAtomic": "4000",
    "description": "Use when you need authoritative WHOIS/RDAP registration data for a domain: registrar and IANA ID, registration/last-changed/expiry dates, days until expiry, domain age, status codes, nameservers, DNSSEC signing and whether the domain is registered.",
    "tags": [
      "whois",
      "rdap",
      "domain",
      "registration",
      "expiry",
      "dnssec",
      "agent-utils"
    ],
    "bazaar": {
      "info": {
        "input": {
          "type": "http",
          "method": "GET",
          "queryParams": {
            "domain": "example.com"
          }
        },
        "output": {
          "type": "json",
          "example": {
            "domain": "example.com",
            "inputHost": "example.com",
            "registered": true,
            "registrar": "RESERVED-Internet Assigned Numbers Authority",
            "events": {
              "registeredAt": "1995-08-14T04:00:00Z",
              "expiresAt": "2027-08-13T04:00:00Z",
              "daysUntilExpiry": 228
            },
            "nameservers": [
              "a.iana-servers.net",
              "b.iana-servers.net"
            ],
            "dnssecSigned": true,
            "summary": "example.com is registered; expires 2027-08-13."
          }
        }
      },
      "schema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "input": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string",
                "const": "http"
              },
              "method": {
                "type": "string",
                "enum": [
                  "GET",
                  "POST"
                ]
              },
              "queryParams": {
                "type": "object",
                "properties": {
                  "domain": {
                    "type": "string"
                  }
                },
                "required": [
                  "domain"
                ]
              },
              "body": {
                "type": "object",
                "properties": {
                  "domain": {
                    "type": "string"
                  }
                },
                "required": [
                  "domain"
                ]
              }
            },
            "required": [
              "type",
              "method"
            ]
          },
          "output": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string",
                "const": "json"
              }
            }
          }
        },
        "required": [
          "input"
        ]
      }
    }
  },
  githubReleases: {
    "priceUsd": "$0.005",
    "amountAtomic": "5000",
    "description": "Use when you need the release history of a public GitHub repository: latest release tag, recent releases with publish dates, prerelease flags, asset counts and notes preview, plus average release cadence in days.",
    "tags": [
      "github",
      "releases",
      "changelog",
      "versions",
      "open-source",
      "agent-utils"
    ],
    "bazaar": {
      "info": {
        "input": {
          "type": "http",
          "method": "GET",
          "queryParams": {
            "repo": "cloudflare/workers-sdk",
            "limit": "5"
          }
        },
        "output": {
          "type": "json",
          "example": {
            "repo": "cloudflare/workers-sdk",
            "htmlUrl": "https://github.com/cloudflare/workers-sdk",
            "includePrereleases": false,
            "latestRelease": {
              "tag": "wrangler@4.0.0",
              "publishedAt": "2026-01-10T12:00:00Z",
              "prerelease": false
            },
            "releases": [],
            "totalReturned": 5,
            "cadenceDaysAvg": 7.5,
            "summary": "cloudflare/workers-sdk: latest release wrangler@4.0.0."
          }
        }
      },
      "schema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "input": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string",
                "const": "http"
              },
              "method": {
                "type": "string",
                "enum": [
                  "GET",
                  "POST"
                ]
              },
              "queryParams": {
                "type": "object",
                "properties": {
                  "repo": {
                    "type": "string"
                  },
                  "limit": {
                    "type": "integer"
                  },
                  "includePrereleases": {
                    "type": "boolean"
                  }
                },
                "required": [
                  "repo"
                ]
              },
              "body": {
                "type": "object",
                "properties": {
                  "repo": {
                    "type": "string"
                  },
                  "limit": {
                    "type": "integer"
                  },
                  "includePrereleases": {
                    "type": "boolean"
                  }
                },
                "required": [
                  "repo"
                ]
              }
            },
            "required": [
              "type",
              "method"
            ]
          },
          "output": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string",
                "const": "json"
              }
            }
          }
        },
        "required": [
          "input"
        ]
      }
    }
  },

  fullSiteAudit: {
    priceUsd: "$0.10",
    amountAtomic: "100000",
    description:
      "Use when you need a premium composite website audit: orchestrates HTTP probe, SSL/TLS audit, security headers, DNS & email auth (SPF/DMARC/DKIM), tech stack, SEO metadata, and AI readiness (robots.txt/llms.txt) into a 0-100 score, A-F grade, and prioritized action plan.",
    tags: ["premium", "web", "security", "ssl", "dns", "seo", "ai-readiness", "audit"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: { url: "https://example.com" },
        },
        output: {
          type: "json",
          example: {
            domain: "example.com",
            overallScore: 84,
            grade: "B",
            actionPlan: [{ priority: "MEDIUM", category: "ai-readiness", issue: "No /llms.txt file found" }],
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  url: { type: "string", description: "Public http(s) URL or domain to audit" },
                },
                required: ["url"],
              },
            },
          },
        },
      },
    },
  },

  walletForensics: {
    priceUsd: "$0.15",
    amountAtomic: "150000",
    description:
      "Use when you need premium Base mainnet wallet forensics: resolves ENS, fetches ETH & major ERC-20 balances with live USD valuation, inspects contract/proxy status, decodes recent transactions & token transfers, classifies entity profile, and computes trust score & risk signals.",
    tags: ["premium", "base", "wallet", "forensics", "onchain", "security", "erc20"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: { address: "0x0c6ebca299ffee8114cdbf896aebdda376027df8" },
        },
        output: {
          type: "json",
          example: {
            address: "0x0c6ebca299ffee8114cdbf896aebdda376027df8",
            network: "base",
            profile: { entityType: "eoa", classification: "EOA_ACTIVE" },
            trustScore: 85,
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  address: { type: "string", description: "Base 0x address or .eth ENS name" },
                },
                required: ["address"],
              },
            },
          },
        },
      },
    },
  },

  deepRepoAudit: {
    priceUsd: "$0.08",
    amountAtomic: "80000",
    description:
      "Use when you need a premium GitHub repository technical & supply-chain audit: combines repo health, release cadence & semver discipline, CI workflows, SECURITY.md/license, package.json dependency/test checks, and OpenAPI/MCP/x402/llms.txt AI-readiness signals.",
    tags: ["premium", "github", "security", "supply-chain", "ci", "mcp", "audit"],
    bazaar: {
      info: {
        input: {
          type: "http",
          method: "GET",
          queryParams: { repo: "honojs/hono" },
        },
        output: {
          type: "json",
          example: {
            repo: "honojs/hono",
            overallScore: 91,
            grade: "A",
            verdict: "PRODUCTION_READY",
          },
        },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET", "POST"] },
              queryParams: {
                type: "object",
                properties: {
                  repo: { type: "string", description: "GitHub repo as owner/name or URL" },
                },
                required: ["repo"],
              },
            },
          },
        },
      },
    },
  },

  dependencyVulns: {
    "priceUsd": "$0.012",
    "amountAtomic": "12000",
    "description": "Use when you need to check up to 20 exact software dependency versions for known security vulnerabilities, CVEs and malicious packages across npm, PyPI, Go, crates.io, Maven and other ecosystems, with fixed versions from OSV.dev.",
    "tags": [
      "security",
      "vulnerabilities",
      "cve",
      "dependencies",
      "npm",
      "pypi",
      "supply-chain"
    ],
    "bazaar": {
      "info": {
        "input": {
          "type": "http",
          "method": "GET",
          "queryParams": {
            "package": "lodash",
            "version": "4.17.20",
            "ecosystem": "npm"
          }
        },
        "output": {
          "type": "json",
          "example": {
            "verdict": "VULNERABILITIES_FOUND",
            "checkedPackages": 1,
            "affectedPackages": 1
          }
        }
      },
      "schema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "input": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string",
                "const": "http"
              },
              "method": {
                "type": "string",
                "enum": [
                  "GET",
                  "POST"
                ]
              },
              "queryParams": {
                "type": "object",
                "properties": {
                  "package": {
                    "type": "string",
                    "description": "Single package name; requires version"
                  },
                  "version": {
                    "type": "string",
                    "description": "Exact installed version of the single package"
                  },
                  "ecosystem": {
                    "type": "string",
                    "enum": [
                      "npm",
                      "PyPI",
                      "Go",
                      "crates.io",
                      "Maven",
                      "RubyGems",
                      "NuGet",
                      "Packagist",
                      "Pub",
                      "Hex"
                    ],
                    "description": "Default package ecosystem (default npm)"
                  },
                  "packages": {
                    "type": "string",
                    "description": "Comma-separated exact packages, up to 20, e.g. lodash@4.17.20,axios@0.21.1. Alternative to package/version."
                  }
                }
              },
              "bodyType": {
                "type": "string",
                "enum": [
                  "json"
                ]
              },
              "body": {
                "type": "object",
                "properties": {
                  "package": {
                    "type": "string",
                    "description": "Single package name; requires version"
                  },
                  "version": {
                    "type": "string",
                    "description": "Exact installed version of the single package"
                  },
                  "ecosystem": {
                    "type": "string",
                    "enum": [
                      "npm",
                      "PyPI",
                      "Go",
                      "crates.io",
                      "Maven",
                      "RubyGems",
                      "NuGet",
                      "Packagist",
                      "Pub",
                      "Hex"
                    ],
                    "description": "Default package ecosystem (default npm)"
                  },
                  "packages": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": 20,
                    "description": "Up to 20 packages, as name@version strings or objects. Alternative to package/version.",
                    "items": {
                      "anyOf": [
                        {
                          "type": "string"
                        },
                        {
                          "type": "object",
                          "properties": {
                            "name": {
                              "type": "string"
                            },
                            "version": {
                              "type": "string"
                            },
                            "ecosystem": {
                              "type": "string",
                              "enum": [
                                "npm",
                                "PyPI",
                                "Go",
                                "crates.io",
                                "Maven",
                                "RubyGems",
                                "NuGet",
                                "Packagist",
                                "Pub",
                                "Hex"
                              ],
                              "description": "Default package ecosystem (default npm)"
                            }
                          },
                          "required": [
                            "name",
                            "version"
                          ]
                        }
                      ]
                    }
                  }
                }
              }
            }
          },
          "output": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string"
              },
              "example": {
                "type": "object",
                "properties": {
                  "verdict": {
                    "type": "string"
                  },
                  "checkedPackages": {
                    "type": "integer"
                  },
                  "affectedPackages": {
                    "type": "integer"
                  },
                  "packages": {
                    "type": "array",
                    "items": {
                      "type": "object"
                    }
                  }
                },
                "required": [
                  "verdict",
                  "checkedPackages",
                  "affectedPackages",
                  "packages"
                ]
              }
            }
          }
        }
      }
    }
  },

  knowledgeSearch: {
    "priceUsd": "$0.005",
    "amountAtomic": "5000",
    "description": "Use when you need cited background knowledge, technology news and scientific research on a topic: searches Wikipedia, Hacker News and arXiv in parallel and returns compact results with source links.",
    "tags": [
      "search",
      "research",
      "wikipedia",
      "hackernews",
      "arxiv",
      "knowledge"
    ],
    "bazaar": {
      "info": {
        "input": {
          "type": "http",
          "method": "GET",
          "queryParams": {
            "q": "Cloudflare",
            "limit": "3",
            "lang": "en"
          }
        },
        "output": {
          "type": "json",
          "example": {
            "query": "Cloudflare",
            "totalResults": 1
          }
        }
      },
      "schema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "input": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string",
                "const": "http"
              },
              "method": {
                "type": "string",
                "enum": [
                  "GET",
                  "POST"
                ]
              },
              "queryParams": {
                "type": "object",
                "properties": {
                  "q": {
                    "type": "string",
                    "minLength": 2,
                    "maxLength": 200,
                    "description": "Search query, 2-200 characters"
                  },
                  "limit": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 5,
                    "default": 3,
                    "description": "Results per source (1-5, default 3)"
                  },
                  "lang": {
                    "type": "string",
                    "default": "en",
                    "description": "Wikipedia language code, e.g. en, sk, de"
                  },
                  "sort": {
                    "type": "string",
                    "enum": [
                      "relevance",
                      "recent"
                    ],
                    "default": "relevance",
                    "description": "Hacker News and arXiv sorting"
                  },
                  "sinceDays": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 3650,
                    "description": "Only Hacker News stories and arXiv papers from the last N days"
                  },
                  "sources": {
                    "type": "string",
                    "description": "Comma-separated sources: wikipedia, hackernews, arxiv (default all)"
                  }
                },
                "required": [
                  "q"
                ]
              },
              "bodyType": {
                "type": "string",
                "enum": [
                  "json"
                ]
              },
              "body": {
                "type": "object",
                "properties": {
                  "q": {
                    "type": "string",
                    "minLength": 2,
                    "maxLength": 200,
                    "description": "Search query, 2-200 characters"
                  },
                  "limit": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 5,
                    "default": 3,
                    "description": "Results per source (1-5, default 3)"
                  },
                  "lang": {
                    "type": "string",
                    "default": "en",
                    "description": "Wikipedia language code, e.g. en, sk, de"
                  },
                  "sort": {
                    "type": "string",
                    "enum": [
                      "relevance",
                      "recent"
                    ],
                    "default": "relevance",
                    "description": "Hacker News and arXiv sorting"
                  },
                  "sinceDays": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 3650,
                    "description": "Only Hacker News stories and arXiv papers from the last N days"
                  },
                  "sources": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "enum": [
                        "wikipedia",
                        "hackernews",
                        "arxiv"
                      ]
                    },
                    "minItems": 1,
                    "description": "Sources to search (default all)"
                  }
                },
                "required": [
                  "q"
                ]
              }
            }
          },
          "output": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string"
              },
              "example": {
                "type": "object",
                "properties": {
                  "query": {
                    "type": "string"
                  },
                  "partial": {
                    "type": "boolean"
                  },
                  "totalResults": {
                    "type": "integer"
                  },
                  "results": {
                    "type": "array",
                    "items": {
                      "type": "object"
                    }
                  }
                },
                "required": [
                  "query",
                  "totalResults",
                  "results"
                ]
              }
            }
          }
        }
      }
    }
  },

  weather: {
    "priceUsd": "$0.003",
    "amountAtomic": "3000",
    "description": "Use when you need current weather conditions and up to 7 days of weather forecast for any city worldwide or geographic coordinates: temperature, precipitation, wind, humidity, hourly forecasts and daily summaries from MET Norway.",
    "tags": [
      "weather",
      "forecast",
      "temperature",
      "rain",
      "travel",
      "climate"
    ],
    "bazaar": {
      "info": {
        "input": {
          "type": "http",
          "method": "GET",
          "queryParams": {
            "city": "London",
            "days": "3"
          }
        },
        "output": {
          "type": "json",
          "example": {
            "location": {
              "name": "London",
              "latitude": 51.5072,
              "longitude": -0.1276
            },
            "current": {
              "temperature": 8.2,
              "condition": "cloudy"
            }
          }
        }
      },
      "schema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "input": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string",
                "const": "http"
              },
              "method": {
                "type": "string",
                "enum": [
                  "GET",
                  "POST"
                ]
              },
              "queryParams": {
                "type": "object",
                "properties": {
                  "city": {
                    "type": "string",
                    "minLength": 2,
                    "maxLength": 100,
                    "description": "City name, optionally with country or region, e.g. London or Paris, France. Alternative to latitude/longitude."
                  },
                  "latitude": {
                    "type": "number",
                    "minimum": -90,
                    "maximum": 90,
                    "description": "Latitude in degrees; use together with longitude instead of city"
                  },
                  "longitude": {
                    "type": "number",
                    "minimum": -180,
                    "maximum": 180,
                    "description": "Longitude in degrees; use together with latitude instead of city"
                  },
                  "days": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 7,
                    "default": 3,
                    "description": "Number of calendar days to forecast, including today (1-7, default 3)"
                  },
                  "hours": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": 24,
                    "default": 6,
                    "description": "Number of upcoming forecast entries to include (0-24, default 6)"
                  },
                  "units": {
                    "type": "string",
                    "enum": [
                      "metric",
                      "imperial"
                    ],
                    "default": "metric",
                    "description": "metric: Celsius, km/h, mm; imperial: Fahrenheit, mph, inches"
                  },
                  "timezone": {
                    "type": "string",
                    "default": "UTC",
                    "description": "IANA time zone used to group daily forecasts, e.g. Europe/Bratislava (default UTC)"
                  }
                }
              },
              "bodyType": {
                "type": "string",
                "enum": [
                  "json"
                ]
              },
              "body": {
                "type": "object",
                "properties": {
                  "city": {
                    "type": "string",
                    "minLength": 2,
                    "maxLength": 100,
                    "description": "City name, optionally with country or region, e.g. London or Paris, France. Alternative to latitude/longitude."
                  },
                  "latitude": {
                    "type": "number",
                    "minimum": -90,
                    "maximum": 90,
                    "description": "Latitude in degrees; use together with longitude instead of city"
                  },
                  "longitude": {
                    "type": "number",
                    "minimum": -180,
                    "maximum": 180,
                    "description": "Longitude in degrees; use together with latitude instead of city"
                  },
                  "days": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 7,
                    "default": 3,
                    "description": "Number of calendar days to forecast, including today (1-7, default 3)"
                  },
                  "hours": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": 24,
                    "default": 6,
                    "description": "Number of upcoming forecast entries to include (0-24, default 6)"
                  },
                  "units": {
                    "type": "string",
                    "enum": [
                      "metric",
                      "imperial"
                    ],
                    "default": "metric",
                    "description": "metric: Celsius, km/h, mm; imperial: Fahrenheit, mph, inches"
                  },
                  "timezone": {
                    "type": "string",
                    "default": "UTC",
                    "description": "IANA time zone used to group daily forecasts, e.g. Europe/Bratislava (default UTC)"
                  }
                }
              }
            }
          },
          "output": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string"
              },
              "example": {
                "type": "object",
                "properties": {
                  "location": {
                    "type": "object"
                  },
                  "current": {
                    "type": "object"
                  },
                  "hourly": {
                    "type": "array",
                    "items": {
                      "type": "object"
                    }
                  },
                  "daily": {
                    "type": "array",
                    "items": {
                      "type": "object"
                    }
                  },
                  "advisories": {
                    "type": "array",
                    "items": {
                      "type": "string"
                    }
                  }
                },
                "required": [
                  "location",
                  "current",
                  "hourly",
                  "daily"
                ]
              }
            }
          }
        }
      }
    }
  },

  currencyConvert: {
    "priceUsd": "$0.002",
    "amountAtomic": "2000",
    "description": "Use when you need to convert an amount between fiat currencies and cryptocurrencies such as EUR, USD, GBP, CZK, BTC, ETH, SOL and USDC, using current or historical ECB reference rates and DefiLlama crypto prices, to up to 10 target currencies at once.",
    "tags": [
      "currency",
      "exchange-rates",
      "forex",
      "fx",
      "crypto",
      "conversion",
      "finance"
    ],
    "bazaar": {
      "info": {
        "input": {
          "type": "http",
          "method": "GET",
          "queryParams": {
            "amount": "100",
            "from": "EUR",
            "to": "USD,GBP,USDC"
          }
        },
        "output": {
          "type": "json",
          "example": {
            "from": "EUR",
            "amount": 100,
            "conversions": [
              {
                "currency": "USD",
                "rate": 1.0662,
                "amount": 106.62
              }
            ]
          }
        }
      },
      "schema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "input": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string",
                "const": "http"
              },
              "method": {
                "type": "string",
                "enum": [
                  "GET",
                  "POST"
                ]
              },
              "queryParams": {
                "type": "object",
                "properties": {
                  "amount": {
                    "type": "number",
                    "minimum": 0,
                    "maximum": 1000000000000,
                    "default": 1,
                    "description": "Non-negative amount to convert (default 1, maximum 1000000000000)"
                  },
                  "from": {
                    "type": "string",
                    "default": "EUR",
                    "description": "Source currency or crypto ticker, e.g. EUR, USD, GBP, BTC, ETH, SOL, USDC, USDT (default EUR)"
                  },
                  "date": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}$",
                    "description": "Optional historical date YYYY-MM-DD since 1999-01-04; weekends use previous ECB working day"
                  },
                  "to": {
                    "type": "string",
                    "default": "USD",
                    "description": "Comma-separated target currencies, up to 10, e.g. USD,GBP,USDC,BTC (default USD)"
                  }
                }
              },
              "bodyType": {
                "type": "string",
                "enum": [
                  "json"
                ]
              },
              "body": {
                "type": "object",
                "properties": {
                  "amount": {
                    "type": "number",
                    "minimum": 0,
                    "maximum": 1000000000000,
                    "default": 1,
                    "description": "Non-negative amount to convert (default 1, maximum 1000000000000)"
                  },
                  "from": {
                    "type": "string",
                    "default": "EUR",
                    "description": "Source currency or crypto ticker, e.g. EUR, USD, GBP, BTC, ETH, SOL, USDC, USDT (default EUR)"
                  },
                  "date": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}$",
                    "description": "Optional historical date YYYY-MM-DD since 1999-01-04; weekends use previous ECB working day"
                  },
                  "to": {
                    "anyOf": [
                      {
                        "type": "string"
                      },
                      {
                        "type": "array",
                        "minItems": 1,
                        "maxItems": 10,
                        "items": {
                          "type": "string"
                        }
                      }
                    ],
                    "description": "Target currency code or array of up to 10 codes, e.g. [USD, GBP, USDC, BTC] (default USD)"
                  }
                }
              }
            }
          },
          "output": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string"
              },
              "example": {
                "type": "object",
                "properties": {
                  "from": {
                    "type": "string"
                  },
                  "amount": {
                    "type": "number"
                  },
                  "conversions": {
                    "type": "array",
                    "items": {
                      "type": "object"
                    }
                  },
                  "sources": {
                    "type": "array",
                    "items": {
                      "type": "object"
                    }
                  }
                },
                "required": [
                  "from",
                  "amount",
                  "conversions",
                  "sources"
                ]
              }
            }
          }
        }
      }
    }
  },

  cryptoAnalysis: {
    "priceUsd": "$0.012",
    "amountAtomic": "12000",
    "description": "Use when you need a cryptocurrency market analysis and technical indicators for BTC, ETH, SOL or other major crypto assets: price returns, RSI, MACD, moving averages, Bollinger Bands, volatility, support and resistance, perpetual futures funding rates and open interest, and the Crypto Fear and Greed Index.",
    "tags": [
      "crypto",
      "bitcoin",
      "technical-analysis",
      "trading",
      "rsi",
      "macd",
      "market-data",
      "funding-rates"
    ],
    "bazaar": {
      "info": {
        "input": {
          "type": "http",
          "method": "GET",
          "queryParams": {
            "symbol": "BTC",
            "interval": "1d"
          }
        },
        "output": {
          "type": "json",
          "example": {
            "symbol": "BTC",
            "interval": "1d",
            "market": {
              "price": 51000
            },
            "indicators": {
              "rsi14": 48.2
            },
            "trend": {
              "bias": "neutral",
              "score": 0
            }
          }
        }
      },
      "schema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "input": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string",
                "const": "http"
              },
              "method": {
                "type": "string",
                "enum": [
                  "GET",
                  "POST"
                ]
              },
              "queryParams": {
                "type": "object",
                "properties": {
                  "symbol": {
                    "type": "string",
                    "default": "BTC",
                    "description": "Cryptocurrency ticker or name: BTC, ETH, SOL, XRP, ADA, DOGE, AVAX, DOT, LINK, LTC, BCH, XLM, ATOM, UNI, ARB, OP, SUI, SHIB, PEPE, BNB, TRX (default BTC)"
                  },
                  "interval": {
                    "type": "string",
                    "enum": [
                      "1h",
                      "4h",
                      "1d"
                    ],
                    "default": "1d",
                    "description": "Candlestick interval: 1h, 4h or 1d (default 1d)"
                  },
                  "candles": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": 30,
                    "default": 0,
                    "description": "Number of recent OHLCV candles to include (0-30, default 0)"
                  }
                }
              },
              "bodyType": {
                "type": "string",
                "enum": [
                  "json"
                ]
              },
              "body": {
                "type": "object",
                "properties": {
                  "symbol": {
                    "type": "string",
                    "default": "BTC",
                    "description": "Cryptocurrency ticker or name: BTC, ETH, SOL, XRP, ADA, DOGE, AVAX, DOT, LINK, LTC, BCH, XLM, ATOM, UNI, ARB, OP, SUI, SHIB, PEPE, BNB, TRX (default BTC)"
                  },
                  "interval": {
                    "type": "string",
                    "enum": [
                      "1h",
                      "4h",
                      "1d"
                    ],
                    "default": "1d",
                    "description": "Candlestick interval: 1h, 4h or 1d (default 1d)"
                  },
                  "candles": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": 30,
                    "default": 0,
                    "description": "Number of recent OHLCV candles to include (0-30, default 0)"
                  }
                }
              }
            }
          },
          "output": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string"
              },
              "example": {
                "type": "object",
                "properties": {
                  "symbol": {
                    "type": "string"
                  },
                  "interval": {
                    "type": "string"
                  },
                  "market": {
                    "type": "object"
                  },
                  "indicators": {
                    "type": "object"
                  },
                  "levels": {
                    "type": "object"
                  },
                  "trend": {
                    "type": "object"
                  },
                  "derivatives": {
                    "type": [
                      "object",
                      "null"
                    ]
                  },
                  "fearGreed": {
                    "type": [
                      "object",
                      "null"
                    ]
                  }
                },
                "required": [
                  "symbol",
                  "interval",
                  "market",
                  "indicators",
                  "trend"
                ]
              }
            }
          }
        }
      }
    }
  },

  newsSearch: {
    "priceUsd": "$0.006",
    "amountAtomic": "6000",
    "description": "Use when you need the latest news, breaking headlines or recent news articles about any topic, company, person or event. Aggregates multiple news publishers, deduplicates similar stories and returns publication dates, publishers and source links in 12 languages.",
    "tags": [
      "news",
      "breaking-news",
      "headlines",
      "search",
      "media-monitoring",
      "current-events"
    ],
    "bazaar": {
      "info": {
        "input": {
          "type": "http",
          "method": "GET",
          "queryParams": {
            "q": "artificial intelligence",
            "limit": "5"
          }
        },
        "output": {
          "type": "json",
          "example": {
            "query": "artificial intelligence",
            "articles": [
              {
                "title": "Example headline",
                "url": "https://example.com/news",
                "publisher": "Example News",
                "publishedAt": "2026-12-31T08:00:00Z"
              }
            ]
          }
        }
      },
      "schema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "input": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string",
                "const": "http"
              },
              "method": {
                "type": "string",
                "enum": [
                  "GET",
                  "POST"
                ]
              },
              "queryParams": {
                "type": "object",
                "properties": {
                  "q": {
                    "type": "string",
                    "minLength": 2,
                    "maxLength": 200,
                    "description": "Optional topic, company, person or event. Omit to get current top headlines."
                  },
                  "category": {
                    "type": "string",
                    "enum": [
                      "top",
                      "world",
                      "business",
                      "technology",
                      "science",
                      "health",
                      "crypto"
                    ],
                    "default": "top",
                    "description": "News category (default top). When combined with q, narrows the search to this category."
                  },
                  "lang": {
                    "type": "string",
                    "enum": [
                      "en",
                      "sk",
                      "cs",
                      "de",
                      "fr",
                      "es",
                      "it",
                      "pt",
                      "pl",
                      "nl",
                      "ja",
                      "uk"
                    ],
                    "default": "en",
                    "description": "Language code (default en)"
                  },
                  "limit": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 20,
                    "default": 10,
                    "description": "Maximum number of grouped news stories (1-20, default 10)"
                  },
                  "sinceHours": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 720,
                    "default": 168,
                    "description": "Only include articles published within this many hours (1-720, default 168)"
                  },
                  "sort": {
                    "type": "string",
                    "enum": [
                      "relevance",
                      "newest"
                    ],
                    "description": "relevance (provider ranking) or newest (default relevance)"
                  }
                }
              },
              "bodyType": {
                "type": "string",
                "enum": [
                  "json"
                ]
              },
              "body": {
                "type": "object",
                "properties": {
                  "q": {
                    "type": "string",
                    "minLength": 2,
                    "maxLength": 200,
                    "description": "Optional topic, company, person or event. Omit to get current top headlines."
                  },
                  "category": {
                    "type": "string",
                    "enum": [
                      "top",
                      "world",
                      "business",
                      "technology",
                      "science",
                      "health",
                      "crypto"
                    ],
                    "default": "top",
                    "description": "News category (default top). When combined with q, narrows the search to this category."
                  },
                  "lang": {
                    "type": "string",
                    "enum": [
                      "en",
                      "sk",
                      "cs",
                      "de",
                      "fr",
                      "es",
                      "it",
                      "pt",
                      "pl",
                      "nl",
                      "ja",
                      "uk"
                    ],
                    "default": "en",
                    "description": "Language code (default en)"
                  },
                  "limit": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 20,
                    "default": 10,
                    "description": "Maximum number of grouped news stories (1-20, default 10)"
                  },
                  "sinceHours": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 720,
                    "default": 168,
                    "description": "Only include articles published within this many hours (1-720, default 168)"
                  },
                  "sort": {
                    "type": "string",
                    "enum": [
                      "relevance",
                      "newest"
                    ],
                    "description": "relevance (provider ranking) or newest (default relevance)"
                  }
                }
              }
            }
          },
          "output": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string"
              },
              "example": {
                "type": "object",
                "properties": {
                  "query": {
                    "type": [
                      "string",
                      "null"
                    ]
                  },
                  "totalMatches": {
                    "type": "integer"
                  },
                  "articles": {
                    "type": "array",
                    "items": {
                      "type": "object"
                    }
                  },
                  "publishers": {
                    "type": "array",
                    "items": {
                      "type": "object"
                    }
                  },
                  "sources": {
                    "type": "array",
                    "items": {
                      "type": "object"
                    }
                  }
                },
                "required": [
                  "query",
                  "totalMatches",
                  "articles",
                  "sources"
                ]
              }
            }
          }
        }
      }
    }
  },

  predictionMarkets: {
    "priceUsd": "$0.006",
    "amountAtomic": "6000",
    "description": "Use when you need prediction market odds and probabilities from Polymarket and Manifold for politics, crypto, sports, economics or other events. Returns outcome probabilities, 24-hour changes, trading volume, liquidity, closing dates and source links.",
    "tags": [
      "prediction-markets",
      "polymarket",
      "manifold",
      "odds",
      "probabilities",
      "forecasting",
      "events"
    ],
    "bazaar": {
      "info": {
        "input": {
          "type": "http",
          "method": "GET",
          "queryParams": {
            "q": "bitcoin",
            "limit": "6"
          }
        },
        "output": {
          "type": "json",
          "example": {
            "query": "bitcoin",
            "markets": [
              {
                "provider": "polymarket",
                "question": "Will Bitcoin reach a new high in 2027?",
                "outcomes": [
                  {
                    "name": "Yes",
                    "probability": 0.42
                  },
                  {
                    "name": "No",
                    "probability": 0.58
                  }
                ],
                "currency": "USD"
              }
            ]
          }
        }
      },
      "schema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "input": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string",
                "const": "http"
              },
              "method": {
                "type": "string",
                "enum": [
                  "GET",
                  "POST"
                ]
              },
              "queryParams": {
                "type": "object",
                "properties": {
                  "q": {
                    "type": "string",
                    "minLength": 2,
                    "maxLength": 120,
                    "description": "Optional topic to search, e.g. bitcoin, election or artificial intelligence. Omit for trending markets."
                  },
                  "source": {
                    "type": "string",
                    "enum": [
                      "all",
                      "polymarket",
                      "manifold"
                    ],
                    "default": "all",
                    "description": "Prediction market provider (default all)"
                  },
                  "limit": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 20,
                    "default": 6,
                    "description": "Maximum number of markets returned (1-20, default 6)"
                  },
                  "sort": {
                    "type": "string",
                    "enum": [
                      "volume24h",
                      "liquidity",
                      "ending",
                      "movers"
                    ],
                    "default": "volume24h",
                    "description": "Sort by 24-hour volume, liquidity, earliest closing time or 24-hour probability change"
                  },
                  "minLiquidity": {
                    "type": "number",
                    "minimum": 0,
                    "maximum": 1000000000,
                    "description": "Minimum liquidity in the provider's own currency (Polymarket USD, Manifold MANA)"
                  },
                  "includeMultipleChoice": {
                    "type": "boolean",
                    "default": false,
                    "description": "Include Manifold multiple-choice markets and their answers (default false). Polymarket individual market outcomes are always included."
                  },
                  "slug": {
                    "type": "string",
                    "pattern": "^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$",
                    "description": "Exact Polymarket market slug, including closed markets. Cannot be combined with q."
                  }
                }
              },
              "bodyType": {
                "type": "string",
                "enum": [
                  "json"
                ]
              },
              "body": {
                "type": "object",
                "properties": {
                  "q": {
                    "type": "string",
                    "minLength": 2,
                    "maxLength": 120,
                    "description": "Optional topic to search, e.g. bitcoin, election or artificial intelligence. Omit for trending markets."
                  },
                  "source": {
                    "type": "string",
                    "enum": [
                      "all",
                      "polymarket",
                      "manifold"
                    ],
                    "default": "all",
                    "description": "Prediction market provider (default all)"
                  },
                  "limit": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 20,
                    "default": 6,
                    "description": "Maximum number of markets returned (1-20, default 6)"
                  },
                  "sort": {
                    "type": "string",
                    "enum": [
                      "volume24h",
                      "liquidity",
                      "ending",
                      "movers"
                    ],
                    "default": "volume24h",
                    "description": "Sort by 24-hour volume, liquidity, earliest closing time or 24-hour probability change"
                  },
                  "minLiquidity": {
                    "type": "number",
                    "minimum": 0,
                    "maximum": 1000000000,
                    "description": "Minimum liquidity in the provider's own currency (Polymarket USD, Manifold MANA)"
                  },
                  "includeMultipleChoice": {
                    "type": "boolean",
                    "default": false,
                    "description": "Include Manifold multiple-choice markets and their answers (default false). Polymarket individual market outcomes are always included."
                  },
                  "slug": {
                    "type": "string",
                    "pattern": "^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$",
                    "description": "Exact Polymarket market slug, including closed markets. Cannot be combined with q."
                  }
                }
              }
            }
          },
          "output": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string"
              },
              "example": {
                "type": "object",
                "properties": {
                  "query": {
                    "type": [
                      "string",
                      "null"
                    ]
                  },
                  "totalMatches": {
                    "type": "integer"
                  },
                  "markets": {
                    "type": "array",
                    "items": {
                      "type": "object"
                    }
                  },
                  "matchedMarkets": {
                    "type": "array",
                    "items": {
                      "type": "object"
                    }
                  },
                  "sources": {
                    "type": "array",
                    "items": {
                      "type": "object"
                    }
                  }
                },
                "required": [
                  "query",
                  "totalMatches",
                  "markets",
                  "sources"
                ]
              }
            }
          }
        }
      }
    }
  },

  cryptoBriefing: {
    "priceUsd": "$0.020",
    "amountAtomic": "20000",
    "description": "Use when you need a combined crypto market briefing for one or more cryptocurrencies: current prices, 24-hour and 7-day changes, recent crypto news linked to each asset, headline sentiment, Fear and Greed Index, perpetual funding rates and related prediction market odds.",
    "tags": [
      "crypto",
      "bitcoin",
      "crypto-news",
      "market-overview",
      "market-briefing",
      "sentiment",
      "prediction-markets"
    ],
    "bazaar": {
      "info": {
        "input": {
          "type": "http",
          "method": "GET",
          "queryParams": {
            "symbols": "BTC,ETH,SOL",
            "limit": "8"
          }
        },
        "output": {
          "type": "json",
          "example": {
            "symbols": [
              "BTC",
              "ETH",
              "SOL"
            ],
            "highlights": [
              "Bitcoin is trading at 49408.68 USDT (-3.37% over 24 hours)."
            ],
            "assets": [
              {
                "symbol": "BTC",
                "name": "Bitcoin",
                "market": {
                  "price": 49408.68,
                  "changePercent": -3.37,
                  "quoteCurrency": "USDT"
                }
              }
            ],
            "news": [],
            "fearGreed": {
              "value": 19,
              "classification": "Extreme Fear"
            }
          }
        }
      },
      "schema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "input": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string",
                "const": "http"
              },
              "method": {
                "type": "string",
                "enum": [
                  "GET",
                  "POST"
                ]
              },
              "queryParams": {
                "type": "object",
                "properties": {
                  "symbols": {
                    "type": "string",
                    "default": "BTC,ETH,SOL",
                    "description": "1 to 5 comma-separated cryptocurrencies: BTC, ETH, SOL, XRP, ADA, DOGE, AVAX, DOT, LINK, LTC, BNB, SUI (default BTC,ETH,SOL)"
                  },
                  "limit": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 15,
                    "default": 8,
                    "description": "Maximum number of news stories (1-15, default 8)"
                  },
                  "sinceHours": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 168,
                    "default": 48,
                    "description": "Only include news published within this many hours (1-168, default 48)"
                  }
                }
              },
              "bodyType": {
                "type": "string",
                "enum": [
                  "json"
                ]
              },
              "body": {
                "type": "object",
                "properties": {
                  "symbols": {
                    "anyOf": [
                      {
                        "type": "string"
                      },
                      {
                        "type": "array",
                        "minItems": 1,
                        "maxItems": 5,
                        "items": {
                          "type": "string"
                        }
                      }
                    ],
                    "description": "1 to 5 comma-separated cryptocurrencies: BTC, ETH, SOL, XRP, ADA, DOGE, AVAX, DOT, LINK, LTC, BNB, SUI (default BTC,ETH,SOL). An array of tickers is also accepted."
                  },
                  "limit": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 15,
                    "default": 8,
                    "description": "Maximum number of news stories (1-15, default 8)"
                  },
                  "sinceHours": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 168,
                    "default": 48,
                    "description": "Only include news published within this many hours (1-168, default 48)"
                  }
                }
              }
            }
          },
          "output": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string"
              },
              "example": {
                "type": "object",
                "properties": {
                  "symbols": {
                    "type": "array",
                    "items": {
                      "type": "string"
                    }
                  },
                  "highlights": {
                    "type": "array",
                    "items": {
                      "type": "string"
                    }
                  },
                  "breadth": {
                    "type": "object"
                  },
                  "assets": {
                    "type": "array",
                    "items": {
                      "type": "object"
                    }
                  },
                  "news": {
                    "type": "array",
                    "items": {
                      "type": "object"
                    }
                  },
                  "newsSentiment": {
                    "type": "object"
                  },
                  "fearGreed": {
                    "type": [
                      "object",
                      "null"
                    ]
                  },
                  "derivatives": {
                    "type": [
                      "object",
                      "null"
                    ]
                  },
                  "predictionMarkets": {
                    "type": "array",
                    "items": {
                      "type": "object"
                    }
                  }
                },
                "required": [
                  "symbols",
                  "highlights",
                  "assets",
                  "news",
                  "sources"
                ]
              }
            }
          }
        }
      }
    }
  },
};
