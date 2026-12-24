import { assertSafePublicUrl, SsrfError } from "../ssrf";

const PROBE_TIMEOUT_MS = 6_000;
const MAX_PROBE_BYTES = 200_000;
const MAX_REDIRECTS = 2;

const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "anthropic-ai",
  "PerplexityBot",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
  "GrokBot",
] as const;

type CrawlerPolicy = "allowed" | "disallowed" | "partial";

interface ProbeResult {
  ok: boolean;
  status: number | null;
  contentType: string;
  finalUrl: string;
  body: string;
  error?: string;
}

export class AiReadinessInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiReadinessInputError";
  }
}

async function safeProbe(rawUrl: string): Promise<ProbeResult> {
  let currentUrl: string;
  try {
    currentUrl = assertSafePublicUrl(rawUrl).toString();
  } catch (err) {
    if (err instanceof SsrfError) throw err;
    throw new AiReadinessInputError(err instanceof Error ? err.message : "Invalid URL");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);

  try {
    let response: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      response = await fetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "AgentUtils-AIReadiness/1.0 (+https://x402.org)",
          Accept: "text/html,application/json,application/xml,text/plain,*/*;q=0.5",
        },
      });

      if (response.status >= 300 && response.status < 400 && response.headers.has("location")) {
        if (hop === MAX_REDIRECTS) break;
        const resolved = new URL(response.headers.get("location")!, currentUrl).toString();
        currentUrl = assertSafePublicUrl(resolved).toString();
        continue;
      }
      break;
    }

    if (!response) {
      return { ok: false, status: null, contentType: "", finalUrl: currentUrl, body: "", error: "No response" };
    }

    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    let body = "";
    const reader = response.body?.getReader();
    if (!reader) {
      body = (await response.text()).slice(0, MAX_PROBE_BYTES);
    } else {
      const chunks: Uint8Array[] = [];
      let bytesRead = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        if (bytesRead + value.byteLength > MAX_PROBE_BYTES) {
          const remaining = MAX_PROBE_BYTES - bytesRead;
          if (remaining > 0) {
            chunks.push(value.subarray(0, remaining));
            bytesRead += remaining;
          }
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(value);
        bytesRead += value.byteLength;
      }
      const merged = new Uint8Array(bytesRead);
      let offset = 0;
      for (const ch of chunks) {
        merged.set(ch, offset);
        offset += ch.byteLength;
      }
      body = new TextDecoder("utf-8").decode(merged);
    }

    return {
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      contentType,
      finalUrl: currentUrl,
      body,
    };
  } catch (err) {
    if (err instanceof SsrfError) throw err;
    return {
      ok: false,
      status: null,
      contentType: "",
      finalUrl: currentUrl,
      body: "",
      error: err instanceof Error ? err.message : "Fetch failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

function isLikelyHtml(contentType: string, body: string): boolean {
  if (contentType.includes("text/html") || contentType.includes("application/xhtml")) return true;
  const trimmed = body.trimStart().slice(0, 200).toLowerCase();
  return trimmed.startsWith("<!doctype html") || trimmed.startsWith("<html");
}

function parseRobotsTxt(body: string) {
  const groups = new Map<string, { allow: string[]; disallow: string[] }>();
  const sitemaps: string[] = [];
  let currentAgents: string[] = [];
  let sawRuleInGroup = false;

  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const directive = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (directive === "sitemap" && value) {
      sitemaps.push(value);
      continue;
    }

    if (directive === "user-agent") {
      if (sawRuleInGroup) {
        currentAgents = [];
        sawRuleInGroup = false;
      }
      const agent = value.toLowerCase();
      if (agent) {
        currentAgents.push(agent);
        if (!groups.has(agent)) groups.set(agent, { allow: [], disallow: [] });
      }
      continue;
    }

    if (directive === "allow" || directive === "disallow") {
      sawRuleInGroup = true;
      for (const agent of currentAgents) {
        const g = groups.get(agent);
        if (g) g[directive].push(value);
      }
    }
  }

  const wildcard = groups.get("*") || null;
  const crawlers: Record<string, { policy: CrawlerPolicy; explicit: boolean }> = {};

  for (const bot of AI_CRAWLERS) {
    const specific = groups.get(bot.toLowerCase()) || null;
    const rules = specific || wildcard;
    const explicit = specific !== null;

    if (!rules) {
      crawlers[bot] = { policy: "allowed", explicit: false };
      continue;
    }

    const nonEmptyDisallows = rules.disallow.filter((d) => d.length > 0);
    const blocksRoot = nonEmptyDisallows.some((d) => d === "/" || d === "/*");
    const allowsRoot = rules.allow.some((a) => a === "/" || a === "/*");

    let policy: CrawlerPolicy = "allowed";
    if (blocksRoot && !allowsRoot) {
      policy = "disallowed";
    } else if (nonEmptyDisallows.length > 0) {
      policy = "partial";
    }
    crawlers[bot] = { policy, explicit };
  }

  return { sitemaps: [...new Set(sitemaps)], crawlers };
}

function parseLlmsTxt(probe: ProbeResult) {
  if (!probe.ok || isLikelyHtml(probe.contentType, probe.body) || probe.body.trim().length === 0) {
    return { present: false, status: probe.status, charCount: 0, title: null as string | null, headingCount: 0, linkCount: 0 };
  }
  const titleMatch = probe.body.match(/^#\s+(.+)$/m);
  const headingCount = (probe.body.match(/^#{1,6}\s+/gm) || []).length;
  const linkCount = (probe.body.match(/\[[^\]]+\]\([^)]+\)/g) || []).length;
  return {
    present: true,
    status: probe.status,
    charCount: probe.body.length,
    title: titleMatch ? titleMatch[1].trim() : null,
    headingCount,
    linkCount,
  };
}

function parseHomepageHtml(html: string) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : null;

  const metaDescMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
  const hasMetaDescription = Boolean(metaDescMatch && metaDescMatch[1].trim().length > 0);

  const hasCanonical = /<link[^>]+rel=["']canonical["'][^>]*>/i.test(html);
  const hasOpenGraph = /<meta[^>]+property=["']og:(?:title|description|image|type)["'][^>]*>/i.test(html);
  const hasRssOrAtom = /<link[^>]+type=["']application\/(?:rss|atom)\+xml["'][^>]*>/i.test(html);
  const hasSemanticLandmarks = /<(?:main|article)\b/i.test(html) && /<h1\b/i.test(html);

  const jsonLdTypes: string[] = [];
  const ldMatches = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of ldMatches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const items = Array.isArray(parsed) ? parsed : parsed["@graph"] && Array.isArray(parsed["@graph"]) ? parsed["@graph"] : [parsed];
      for (const item of items) {
        if (item && typeof item === "object" && "@type" in item) {
          const t = (item as Record<string, unknown>)["@type"];
          if (typeof t === "string") jsonLdTypes.push(t);
          else if (Array.isArray(t)) {
            for (const sub of t) if (typeof sub === "string") jsonLdTypes.push(sub);
          }
        }
      }
    } catch {
      // ignore malformed JSON-LD blocks
    }
  }

  return {
    title,
    hasMetaDescription,
    hasCanonical,
    hasOpenGraph,
    hasRssOrAtom,
    hasSemanticLandmarks,
    jsonLdCount: jsonLdTypes.length,
    jsonLdTypes: [...new Set(jsonLdTypes)].slice(0, 15),
  };
}

export interface AiReadinessInput {
  url: string;
}

export async function auditAiReadiness(input: AiReadinessInput) {
  if (!input.url || typeof input.url !== "string" || !input.url.trim()) {
    throw new AiReadinessInputError('Missing required parameter "url"');
  }
  const normalizedInput = /^https?:\/\//i.test(input.url.trim()) ? input.url.trim() : `https://${input.url.trim()}`;
  const parsedUrl = assertSafePublicUrl(normalizedInput);
  const origin = parsedUrl.origin;

  const [robotsProbe, llmsProbe, llmsFullProbe, sitemapProbe, x402Probe, agentJsonProbe, pageProbe] =
    await Promise.all([
      safeProbe(`${origin}/robots.txt`),
      safeProbe(`${origin}/llms.txt`),
      safeProbe(`${origin}/llms-full.txt`),
      safeProbe(`${origin}/sitemap.xml`),
      safeProbe(`${origin}/.well-known/x402`),
      safeProbe(`${origin}/.well-known/agent.json`),
      safeProbe(parsedUrl.toString()),
    ]);

  const robotsPresent = robotsProbe.ok && !isLikelyHtml(robotsProbe.contentType, robotsProbe.body);
  const robotsParsed = robotsPresent
    ? parseRobotsTxt(robotsProbe.body)
    : {
        sitemaps: [] as string[],
        crawlers: Object.fromEntries(AI_CRAWLERS.map((b) => [b, { policy: "allowed" as CrawlerPolicy, explicit: false }])),
      };

  const crawlerValues = Object.values(robotsParsed.crawlers);
  const allowedCount = crawlerValues.filter((c) => c.policy === "allowed").length;
  const partialCount = crawlerValues.filter((c) => c.policy === "partial").length;
  const disallowedCount = crawlerValues.filter((c) => c.policy === "disallowed").length;

  const llmsTxt = parseLlmsTxt(llmsProbe);
  const llmsFullTxt = parseLlmsTxt(llmsFullProbe);

  const sitemapPresent =
    (sitemapProbe.ok && /<(?:urlset|sitemapindex)\b/i.test(sitemapProbe.body)) ||
    robotsParsed.sitemaps.length > 0;

  let x402Info: { present: boolean; version: number | null; resourceCount: number } = {
    present: false,
    version: null,
    resourceCount: 0,
  };
  if (x402Probe.ok) {
    try {
      const parsed = JSON.parse(x402Probe.body) as Record<string, unknown>;
      if (parsed && typeof parsed === "object") {
        x402Info = {
          present: true,
          version: typeof parsed.version === "number" ? parsed.version : null,
          resourceCount: Array.isArray(parsed.resources) ? parsed.resources.length : 0,
        };
      }
    } catch {
      // not valid JSON
    }
  }

  let agentCardInfo: { present: boolean; name: string | null } = { present: false, name: null };
  if (agentJsonProbe.ok) {
    try {
      const parsed = JSON.parse(agentJsonProbe.body) as Record<string, unknown>;
      if (parsed && typeof parsed === "object") {
        agentCardInfo = {
          present: true,
          name: typeof parsed.name === "string" ? parsed.name : null,
        };
      }
    } catch {
      // not valid JSON
    }
  }

  const pageMeta = pageProbe.ok ? parseHomepageHtml(pageProbe.body) : null;

  // Score calculation (0-100)
  let score = 0;
  const recommendations: string[] = [];

  if (robotsPresent) {
    score += 10;
  } else {
    recommendations.push("Publish a /robots.txt file with explicit AI crawler directives.");
  }

  const keySearchBots = ["GPTBot", "OAI-SearchBot", "ClaudeBot", "PerplexityBot"] as const;
  const blockedKeyBots: string[] = [];
  for (const bot of keySearchBots) {
    const policy = robotsParsed.crawlers[bot]?.policy;
    if (policy === "allowed") score += 5;
    else if (policy === "partial") score += 3;
    else blockedKeyBots.push(bot);
  }
  if (blockedKeyBots.length > 0) {
    recommendations.push(`Consider allowing AI search crawlers currently blocked in robots.txt: ${blockedKeyBots.join(", ")}.`);
  }

  if (llmsTxt.present) {
    score += 20;
  } else {
    recommendations.push("Publish /llms.txt with a concise Markdown index of your site for LLMs and AI agents.");
  }
  if (llmsFullTxt.present) {
    score += 5;
  }

  if (sitemapPresent) {
    score += 10;
  } else {
    recommendations.push("Add a /sitemap.xml and reference it in robots.txt for reliable AI discovery.");
  }

  if (pageMeta) {
    if (pageMeta.jsonLdCount > 0) {
      score += 15;
    } else {
      recommendations.push("Add Schema.org JSON-LD structured data (<script type=\"application/ld+json\">) to your homepage.");
    }
    let metaPts = 0;
    if (pageMeta.title) metaPts += 3;
    if (pageMeta.hasMetaDescription) metaPts += 3;
    if (pageMeta.hasOpenGraph) metaPts += 2;
    if (pageMeta.hasCanonical) metaPts += 2;
    score += metaPts;
    if (metaPts < 8) {
      recommendations.push("Complete core HTML metadata (title, meta description, OpenGraph tags, and canonical link).");
    }
    if (pageMeta.hasSemanticLandmarks || pageMeta.hasRssOrAtom) {
      score += 5;
    } else {
      recommendations.push("Use semantic HTML landmarks (<main>/<article> + <h1>) or expose an RSS/Atom feed.");
    }
  } else {
    recommendations.push("Ensure the target URL returns HTTP 200 HTML for agent crawlers.");
  }

  if (x402Info.present || agentCardInfo.present) {
    score += 5;
  } else {
    recommendations.push("Optionally publish /.well-known/agent.json (A2A) or /.well-known/x402 for direct agent discovery.");
  }

  score = Math.max(0, Math.min(100, score));
  const grade =
    score >= 90 ? "A+" : score >= 80 ? "A" : score >= 65 ? "B" : score >= 50 ? "C" : score >= 35 ? "D" : "F";

  return {
    url: parsedUrl.toString(),
    origin,
    aiReadinessScore: score,
    grade,
    robots: {
      present: robotsPresent,
      status: robotsProbe.status,
      sitemaps: robotsParsed.sitemaps,
      crawlerSummary: {
        totalChecked: AI_CRAWLERS.length,
        allowed: allowedCount,
        partial: partialCount,
        disallowed: disallowedCount,
      },
      crawlers: robotsParsed.crawlers,
    },
    llmsTxt,
    llmsFullTxt,
    sitemap: {
      present: sitemapPresent,
      status: sitemapProbe.status,
    },
    agentProtocols: {
      x402: x402Info,
      a2aAgentCard: agentCardInfo,
    },
    page: {
      reachable: pageProbe.ok,
      status: pageProbe.status,
      finalUrl: pageProbe.finalUrl,
      ...(pageMeta || {
        title: null,
        hasMetaDescription: false,
        hasCanonical: false,
        hasOpenGraph: false,
        hasRssOrAtom: false,
        hasSemanticLandmarks: false,
        jsonLdCount: 0,
        jsonLdTypes: [],
      }),
    },
    recommendations,
    auditedAt: new Date().toISOString(),
  };
}
