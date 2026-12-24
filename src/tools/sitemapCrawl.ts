import { assertSafePublicUrl, safeFetchText } from "../ssrf";

export class SitemapCrawlInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SitemapCrawlInputError";
  }
}

export interface RobotsRuleGroup {
  userAgent: string;
  allow: string[];
  disallow: string[];
}

export interface ParsedRobotsTxt {
  rules: RobotsRuleGroup[];
  sitemaps: string[];
}

export interface SitemapUrlEntry {
  loc: string;
  lastmod?: string;
  priority?: string;
  changefreq?: string;
}

export interface SitemapCrawlResult {
  origin: string;
  robotsTxtUrl: string;
  robotsFound: boolean;
  robots: {
    rulesCount: number;
    userAgents: string[];
    allowCount: number;
    disallowCount: number;
    sitemaps: string[];
    rules: RobotsRuleGroup[];
  };
  sitemapsFetched: string[];
  totalUrlsFound: number;
  returnedCount: number;
  truncated: boolean;
  urls: SitemapUrlEntry[];
}

export function parseRobotsTxt(text: string): ParsedRobotsTxt {
  const rules: RobotsRuleGroup[] = [];
  const sitemaps: string[] = [];
  const seenSitemaps = new Set<string>();
  let current: RobotsRuleGroup | null = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;

    const directive = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();
    if (!value) continue;

    if (directive === "user-agent") {
      current = { userAgent: value, allow: [], disallow: [] };
      rules.push(current);
    } else if (directive === "allow" && current) {
      current.allow.push(value);
    } else if (directive === "disallow" && current) {
      current.disallow.push(value);
    } else if (directive === "sitemap") {
      if (!seenSitemaps.has(value)) {
        seenSitemaps.add(value);
        sitemaps.push(value);
      }
    }
  }

  return { rules, sitemaps };
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim();
}

function extractTag(block: string, tag: string): string | undefined {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i");
  const m = block.match(re);
  if (!m) return undefined;
  const val = decodeXmlEntities(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, ""));
  return val || undefined;
}

export function parseSitemapXml(xml: string): {
  isSitemapIndex: boolean;
  childSitemaps: string[];
  urls: SitemapUrlEntry[];
} {
  const isSitemapIndex = /<sitemapindex\b/i.test(xml);
  if (isSitemapIndex) {
    const childSitemaps: string[] = [];
    const seen = new Set<string>();
    const blockRe = /<sitemap\b[^>]*>([\s\S]*?)<\/sitemap>/gi;
    let m: RegExpExecArray | null;
    while ((m = blockRe.exec(xml)) !== null) {
      const loc = extractTag(m[1], "loc");
      if (loc && !seen.has(loc)) {
        seen.add(loc);
        childSitemaps.push(loc);
      }
    }
    return { isSitemapIndex: true, childSitemaps, urls: [] };
  }

  const urls: SitemapUrlEntry[] = [];
  const seen = new Set<string>();
  const urlRe = /<url\b[^>]*>([\s\S]*?)<\/url>/gi;
  let m: RegExpExecArray | null;
  while ((m = urlRe.exec(xml)) !== null) {
    const block = m[1];
    const loc = extractTag(block, "loc");
    if (!loc || seen.has(loc)) continue;
    seen.add(loc);
    const entry: SitemapUrlEntry = { loc };
    const lastmod = extractTag(block, "lastmod");
    const priority = extractTag(block, "priority");
    const changefreq = extractTag(block, "changefreq");
    if (lastmod) entry.lastmod = lastmod;
    if (priority) entry.priority = priority;
    if (changefreq) entry.changefreq = changefreq;
    urls.push(entry);
  }

  return { isSitemapIndex: false, childSitemaps: [], urls };
}

export async function crawlSitemap(input: {
  url: string;
  maxUrls?: number;
}): Promise<SitemapCrawlResult> {
  if (!input.url || typeof input.url !== "string" || !input.url.trim()) {
    throw new SitemapCrawlInputError('Missing required parameter "url"');
  }

  let normalizedInput = input.url.trim();
  if (!/^https?:\/\//i.test(normalizedInput)) {
    normalizedInput = `https://${normalizedInput}`;
  }
  const parsedUrl = assertSafePublicUrl(normalizedInput);
  const origin = parsedUrl.origin;

  let maxUrls = 50;
  if (input.maxUrls !== undefined) {
    if (!Number.isFinite(input.maxUrls) || input.maxUrls < 1 || input.maxUrls > 200) {
      throw new SitemapCrawlInputError('Invalid "maxUrls": must be an integer between 1 and 200');
    }
    maxUrls = Math.floor(input.maxUrls);
  }

  const robotsTxtUrl = `${origin}/robots.txt`;
  let robotsFound = false;
  let parsedRobots: ParsedRobotsTxt = { rules: [], sitemaps: [] };

  try {
    const robotsRes = await safeFetchText(robotsTxtUrl);
    if (robotsRes.status >= 200 && robotsRes.status < 300) {
      robotsFound = true;
      parsedRobots = parseRobotsTxt(robotsRes.body);
    }
  } catch {
    // robots.txt optional; proceed to /sitemap.xml
  }

  const candidateSitemaps: string[] = [];
  for (const s of parsedRobots.sitemaps) {
    try {
      const safe = assertSafePublicUrl(s).toString();
      if (!candidateSitemaps.includes(safe)) candidateSitemaps.push(safe);
    } catch {
      // skip unsafe sitemap URL
    }
  }
  if (candidateSitemaps.length === 0) {
    candidateSitemaps.push(`${origin}/sitemap.xml`);
  }

  const MAX_SITEMAP_FETCHES = 3;
  const sitemapsFetched: string[] = [];
  const fetchedSet = new Set<string>();
  const allUrls: SitemapUrlEntry[] = [];
  const seenUrls = new Set<string>();

  const queue: { url: string; depth: number }[] = candidateSitemaps
    .slice(0, MAX_SITEMAP_FETCHES)
    .map((u) => ({ url: u, depth: 0 }));

  while (queue.length > 0 && sitemapsFetched.length < MAX_SITEMAP_FETCHES) {
    const item = queue.shift()!;
    if (fetchedSet.has(item.url)) continue;
    fetchedSet.add(item.url);

    try {
      const res = await safeFetchText(item.url);
      if (res.status < 200 || res.status >= 300) continue;
      sitemapsFetched.push(res.finalUrl);

      const parsed = parseSitemapXml(res.body);
      if (parsed.isSitemapIndex && item.depth === 0) {
        for (const child of parsed.childSitemaps) {
          if (queue.length + sitemapsFetched.length >= MAX_SITEMAP_FETCHES + 2) break;
          try {
            const safeChild = assertSafePublicUrl(child).toString();
            if (!fetchedSet.has(safeChild)) {
              queue.push({ url: safeChild, depth: 1 });
            }
          } catch {
            // skip unsafe child sitemap
          }
        }
      } else {
        for (const entry of parsed.urls) {
          if (!seenUrls.has(entry.loc)) {
            seenUrls.add(entry.loc);
            allUrls.push(entry);
          }
        }
      }
    } catch {
      // skip unreachable sitemap
    }
  }

  const allowCount = parsedRobots.rules.reduce((sum, r) => sum + r.allow.length, 0);
  const disallowCount = parsedRobots.rules.reduce((sum, r) => sum + r.disallow.length, 0);
  const slicedUrls = allUrls.slice(0, maxUrls);

  return {
    origin,
    robotsTxtUrl,
    robotsFound,
    robots: {
      rulesCount: parsedRobots.rules.length,
      userAgents: parsedRobots.rules.map((r) => r.userAgent).slice(0, 30),
      allowCount,
      disallowCount,
      sitemaps: parsedRobots.sitemaps.slice(0, 20),
      rules: parsedRobots.rules.slice(0, 15),
    },
    sitemapsFetched,
    totalUrlsFound: allUrls.length,
    returnedCount: slicedUrls.length,
    truncated: allUrls.length > maxUrls,
    urls: slicedUrls,
  };
}
