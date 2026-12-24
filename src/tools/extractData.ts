import { safeFetchText } from "../ssrf";

export interface ExtractedTable {
  headers: string[];
  rows: Record<string, string>[] | string[][];
}

export interface ExtractedFeed {
  title: string | null;
  type: string;
  url: string;
}

export interface SocialLink {
  platform: "github" | "x" | "linkedin" | "youtube" | "discord";
  url: string;
}

export interface ExtractedStructuredData {
  url: string;
  title: string;
  jsonLd: unknown[];
  tables: ExtractedTable[];
  feeds: ExtractedFeed[];
  contacts: {
    emails: string[];
    socialLinks: SocialLink[];
  };
}

function decodeEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function getAttr(tag: string, attrName: string): string | null {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = tag.match(re);
  if (!m) return null;
  return decodeEntities((m[1] ?? m[2] ?? m[3] ?? "").trim());
}

function resolveUrl(base: string, href: string): string | null {
  try {
    return new URL(href, base).toString();
  } catch {
    return null;
  }
}

const SOCIAL_PATTERNS: { platform: SocialLink["platform"]; regex: RegExp }[] = [
  { platform: "github", regex: /^https?:\/\/(?:www\.)?github\.com\/[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)?\/?$/i },
  { platform: "x", regex: /^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/[a-zA-Z0-9_]{1,30}\/?$/i },
  { platform: "linkedin", regex: /^https?:\/\/(?:www\.)?linkedin\.com\/(?:in|company)\/[a-zA-Z0-9_%-]+\/?$/i },
  { platform: "youtube", regex: /^https?:\/\/(?:www\.)?(?:youtube\.com\/(?:@|channel\/|c\/|user\/)[a-zA-Z0-9_.-]+|youtu\.be\/[a-zA-Z0-9_-]+)\/?$/i },
  { platform: "discord", regex: /^https?:\/\/(?:www\.)?(?:discord\.gg\/[a-zA-Z0-9-]+|discord\.com\/invite\/[a-zA-Z0-9-]+)\/?$/i },
];

const IGNORED_EMAIL_EXTS = /\.(?:png|jpe?g|gif|svg|webp|ico|css|js|woff2?|ttf|eot|map)$/i;

export function extractStructuredDataFromHtml(
  pageUrl: string,
  html: string
): ExtractedStructuredData {
  // 1. Title
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]) : "";

  // 2. JSON-LD blocks
  const jsonLd: unknown[] = [];
  const ldRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let ldMatch: RegExpExecArray | null;
  while ((ldMatch = ldRegex.exec(html)) !== null && jsonLd.length < 25) {
    const raw = ldMatch[1].trim();
    if (!raw) continue;
    try {
      jsonLd.push(JSON.parse(raw));
    } catch {
      // Skip malformed JSON-LD blocks gracefully
    }
  }

  // 3. HTML tables (max 10 tables, max 100 rows each)
  const tables: ExtractedTable[] = [];
  const tableRegex = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let tableMatch: RegExpExecArray | null;
  while ((tableMatch = tableRegex.exec(html)) !== null && tables.length < 10) {
    const tableInner = tableMatch[1];
    const rowMatches = [...tableInner.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].slice(0, 100);
    if (rowMatches.length === 0) continue;

    let headers: string[] = [];
    const rawRows: { isHeaderRow: boolean; cells: string[] }[] = [];

    for (const rm of rowMatches) {
      const rowHtml = rm[1];
      const cellMatches = [...rowHtml.matchAll(/<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi)];
      if (cellMatches.length === 0) continue;
      const isHeaderRow = cellMatches.every((cm) => cm[1].toLowerCase() === "th");
      const cells = cellMatches.map((cm) => stripTags(cm[2]));
      rawRows.push({ isHeaderRow, cells });
    }

    if (rawRows.length === 0) continue;

    if (rawRows[0].isHeaderRow) {
      headers = rawRows[0].cells;
      const dataRows = rawRows.slice(1).map((r) => {
        const obj: Record<string, string> = {};
        headers.forEach((h, idx) => {
          const key = h || `col_${idx + 1}`;
          obj[key] = r.cells[idx] ?? "";
        });
        return obj;
      });
      tables.push({ headers, rows: dataRows });
    } else {
      tables.push({ headers: [], rows: rawRows.map((r) => r.cells) });
    }
  }

  // 4. RSS / Atom feeds
  const feeds: ExtractedFeed[] = [];
  const seenFeeds = new Set<string>();
  const linkRegex = /<link\b[^>]*>/gi;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = linkRegex.exec(html)) !== null && feeds.length < 20) {
    const tag = linkMatch[0];
    const rel = (getAttr(tag, "rel") ?? "").toLowerCase();
    const type = (getAttr(tag, "type") ?? "").toLowerCase();
    if (
      rel.includes("alternate") &&
      (type.includes("application/rss+xml") || type.includes("application/atom+xml"))
    ) {
      const href = getAttr(tag, "href");
      if (!href) continue;
      const resolved = resolveUrl(pageUrl, href);
      if (resolved && !seenFeeds.has(resolved)) {
        seenFeeds.add(resolved);
        feeds.push({
          title: getAttr(tag, "title"),
          type,
          url: resolved,
        });
      }
    }
  }

  // 5. Contacts: emails (mailto + visible text) & social links
  const emailSet = new Set<string>();
  const socialMap = new Map<string, SocialLink>();

  const anchorRegex = /<a\b[^>]*>/gi;
  let aMatch: RegExpExecArray | null;
  while ((aMatch = anchorRegex.exec(html)) !== null) {
    const href = getAttr(aMatch[0], "href");
    if (!href) continue;

    if (href.toLowerCase().startsWith("mailto:")) {
      const addr = href.slice(7).split("?")[0].trim().toLowerCase();
      if (addr && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr) && !IGNORED_EMAIL_EXTS.test(addr)) {
        emailSet.add(addr);
      }
      continue;
    }

    const resolved = resolveUrl(pageUrl, href);
    if (!resolved) continue;
    const cleanedUrl = resolved.split("#")[0].split("?")[0];
    for (const sp of SOCIAL_PATTERNS) {
      if (sp.regex.test(cleanedUrl) && !socialMap.has(cleanedUrl.toLowerCase())) {
        socialMap.set(cleanedUrl.toLowerCase(), { platform: sp.platform, url: cleanedUrl });
        break;
      }
    }
  }

  // Visible text email scan (strip scripts/styles first)
  const visibleText = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  const textEmails = visibleText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12}/g) ?? [];
  for (const em of textEmails) {
    const lower = em.toLowerCase();
    if (!IGNORED_EMAIL_EXTS.test(lower)) {
      emailSet.add(lower);
    }
    if (emailSet.size >= 20) break;
  }

  return {
    url: pageUrl,
    title,
    jsonLd,
    tables,
    feeds,
    contacts: {
      emails: [...emailSet].slice(0, 20),
      socialLinks: [...socialMap.values()].slice(0, 30),
    },
  };
}

export async function fetchAndExtractData(rawUrl: string): Promise<ExtractedStructuredData> {
  const fetched = await safeFetchText(rawUrl);
  return extractStructuredDataFromHtml(fetched.finalUrl, fetched.body);
}
