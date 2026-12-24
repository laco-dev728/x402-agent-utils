import { safeFetchText } from "../ssrf";

export class RssDigestInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RssDigestInputError";
  }
}

export interface RssFeedItem {
  title: string;
  link: string | null;
  pubDate: string | null;
  author: string | null;
  summary: string;
  categories: string[];
}

export interface RssDigestResult {
  url: string;
  format: "rss" | "atom";
  title: string;
  description: string;
  link: string | null;
  language: string | null;
  lastBuildDate: string | null;
  totalItemsFound: number;
  returnedCount: number;
  items: RssFeedItem[];
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#([0-9]+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function stripHtml(input: string): string {
  const decoded = decodeXmlEntities(input);
  return decoded
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(xml: string, tagNames: string[]): string | null {
  for (const tag of tagNames) {
    const escaped = tag.replace(":", "\\:");
    const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i");
    const m = xml.match(re);
    if (m && m[1] !== undefined) {
      const val = stripHtml(m[1]);
      if (val) return val;
    }
  }
  return null;
}

function extractAtomLink(xml: string): string | null {
  const alt = xml.match(/<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i)
    || xml.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']alternate["'][^>]*\/?>/i);
  if (alt?.[1]) return decodeXmlEntities(alt[1]).trim();
  const anyHref = xml.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (anyHref?.[1]) return decodeXmlEntities(anyHref[1]).trim();
  return extractTag(xml, ["link"]);
}

function extractCategories(xml: string): string[] {
  const out = new Set<string>();
  const rssCats = xml.matchAll(/<category(?:\s[^>]*)?>([\s\S]*?)<\/category>/gi);
  for (const m of rssCats) {
    const val = stripHtml(m[1] || "");
    if (val) out.add(val);
  }
  const atomCats = xml.matchAll(/<category\b[^>]*term=["']([^"']+)["'][^>]*\/?>/gi);
  for (const m of atomCats) {
    const val = decodeXmlEntities(m[1] || "").trim();
    if (val) out.add(val);
  }
  return Array.from(out).slice(0, 10);
}

function trimSummary(text: string, maxLen = 500): string {
  if (text.length <= maxLen) return text;
  const cut = text.slice(0, maxLen).replace(/\s+\S*$/, "");
  return (cut || text.slice(0, maxLen)).trim() + "…";
}

export function parseFeedXml(xml: string, url: string, limit = 15): RssDigestResult {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(Number.isFinite(limit) ? limit : 15)));
  const trimmed = xml.trim();
  if (!trimmed.includes("<")) {
    throw new RssDigestInputError("Response does not appear to be valid RSS or Atom XML");
  }

  const isAtom = /<feed\b/i.test(trimmed) && !/<rss\b/i.test(trimmed);
  const isRss = /<rss\b|<channel\b|<rdf:RDF\b/i.test(trimmed);

  if (!isAtom && !isRss) {
    throw new RssDigestInputError("Unsupported feed format: expected RSS 2.0 or Atom XML");
  }

  if (isAtom) {
    const headerPart = trimmed.split(/<entry\b/i)[0] || trimmed;
    const entryMatches = Array.from(trimmed.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi));
    const items: RssFeedItem[] = entryMatches.slice(0, safeLimit).map((m) => {
      const entry = m[1] || "";
      const authorBlock = entry.match(/<author\b[^>]*>([\s\S]*?)<\/author>/i)?.[1] || "";
      const author = extractTag(authorBlock, ["name"]) || extractTag(entry, ["dc:creator", "author"]);
      const rawSummary = extractTag(entry, ["summary", "content", "description"]) || "";
      return {
        title: extractTag(entry, ["title"]) || "(untitled)",
        link: extractAtomLink(entry),
        pubDate: extractTag(entry, ["published", "updated"]),
        author,
        summary: trimSummary(rawSummary),
        categories: extractCategories(entry),
      };
    });

    return {
      url,
      format: "atom",
      title: extractTag(headerPart, ["title"]) || "",
      description: trimSummary(extractTag(headerPart, ["subtitle", "tagline"]) || "", 400),
      link: extractAtomLink(headerPart),
      language: trimmed.match(/xml:lang=["']([^"']+)["']/i)?.[1] || null,
      lastBuildDate: extractTag(headerPart, ["updated"]),
      totalItemsFound: entryMatches.length,
      returnedCount: items.length,
      items,
    };
  }

  // RSS 2.0 / RDF
  const channelMatch = trimmed.match(/<channel\b[^>]*>([\s\S]*?)<\/channel>/i);
  const channelBody = channelMatch ? channelMatch[1] : trimmed;
  const headerPart = channelBody.split(/<item\b/i)[0] || channelBody;
  const itemMatches = Array.from(trimmed.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi));

  const items: RssFeedItem[] = itemMatches.slice(0, safeLimit).map((m) => {
    const item = m[1] || "";
    const rawSummary = extractTag(item, ["description", "content:encoded", "summary"]) || "";
    return {
      title: extractTag(item, ["title"]) || "(untitled)",
      link: extractTag(item, ["link", "guid"]),
      pubDate: extractTag(item, ["pubDate", "dc:date", "published", "updated"]),
      author: extractTag(item, ["dc:creator", "author", "creator"]),
      summary: trimSummary(rawSummary),
      categories: extractCategories(item),
    };
  });

  return {
    url,
    format: "rss",
    title: extractTag(headerPart, ["title"]) || "",
    description: trimSummary(extractTag(headerPart, ["description"]) || "", 400),
    link: extractTag(headerPart, ["link"]),
    language: extractTag(headerPart, ["language"]),
    lastBuildDate: extractTag(headerPart, ["lastBuildDate", "pubDate"]),
    totalItemsFound: itemMatches.length,
    returnedCount: items.length,
    items,
  };
}

export async function parseRssFeed(input: { url: string; limit?: number }): Promise<RssDigestResult> {
  const url = (input.url || "").trim();
  if (!url) {
    throw new RssDigestInputError('Missing required parameter "url"');
  }
  const limit = input.limit !== undefined ? input.limit : 15;
  if (!Number.isFinite(limit) || limit < 1 || limit > 50) {
    throw new RssDigestInputError('"limit" must be an integer between 1 and 50');
  }
  const fetched = await safeFetchText(url);
  if (fetched.status >= 400) {
    throw new RssDigestInputError(`Feed URL returned HTTP ${fetched.status}`);
  }
  return parseFeedXml(fetched.body, fetched.finalUrl, limit);
}
