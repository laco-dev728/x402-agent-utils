import { safeFetchText } from "../ssrf";
import { decodeHtmlEntities } from "./markdown";

export interface ExtractedLink {
  text: string;
  href: string;
  external: boolean;
}

export interface PageMetaResult {
  url: string;
  status: number;
  title: string | null;
  description: string | null;
  canonical: string | null;
  language: string | null;
  favicon: string | null;
  openGraph: Record<string, string>;
  twitter: Record<string, string>;
  links: ExtractedLink[];
  linkCount: number;
}

function getAttr(tag: string, name: string): string | null {
  const re = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`,
    "i"
  );
  const m = tag.match(re);
  if (!m) return null;
  return decodeHtmlEntities((m[1] ?? m[2] ?? m[3] ?? "").trim());
}

function resolveUrl(raw: string | null, base: string): string | null {
  if (!raw) return null;
  try {
    return new URL(raw, base).toString();
  } catch {
    return null;
  }
}

export function extractPageMetaFromHtml(
  html: string,
  baseUrl: string,
  maxLinks = 50
): Omit<PageMetaResult, "status"> {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, " ").trim()) || null
    : null;

  const htmlTagMatch = html.match(/<html\b[^>]*>/i);
  const language = htmlTagMatch ? getAttr(htmlTagMatch[0], "lang") : null;

  let description: string | null = null;
  const openGraph: Record<string, string> = {};
  const twitter: Record<string, string> = {};

  const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of metaTags) {
    const content = getAttr(tag, "content");
    if (!content) continue;

    const name = getAttr(tag, "name")?.toLowerCase();
    const prop = getAttr(tag, "property")?.toLowerCase();

    if (name === "description" && !description) {
      description = content;
    }
    if (prop && prop.startsWith("og:")) {
      openGraph[prop.slice(3)] = content;
    }
    if (name && name.startsWith("twitter:")) {
      twitter[name.slice(8)] = content;
    } else if (prop && prop.startsWith("twitter:")) {
      twitter[prop.slice(8)] = content;
    }
  }

  let canonical: string | null = null;
  let favicon: string | null = null;

  const linkTags = html.match(/<link\b[^>]*>/gi) ?? [];
  for (const tag of linkTags) {
    const rel = getAttr(tag, "rel")?.toLowerCase() ?? "";
    const href = getAttr(tag, "href");
    if (!href) continue;

    if (rel === "canonical" && !canonical) {
      canonical = resolveUrl(href, baseUrl);
    }
    if (
      !favicon &&
      (rel === "icon" ||
        rel === "shortcut icon" ||
        rel === "apple-touch-icon")
    ) {
      favicon = resolveUrl(href, baseUrl);
    }
  }

  if (!favicon) {
    try {
      favicon = new URL("/favicon.ico", baseUrl).toString();
    } catch {
      favicon = null;
    }
  }

  let baseHost = "";
  try {
    baseHost = new URL(baseUrl).hostname.toLowerCase();
  } catch {
    baseHost = "";
  }

  const seen = new Set<string>();
  const links: ExtractedLink[] = [];
  const limit = Math.max(1, Math.min(maxLinks, 200));

  const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRe.exec(html)) !== null) {
    const hrefRaw = getAttr(match[1], "href");
    if (
      !hrefRaw ||
      hrefRaw.startsWith("#") ||
      hrefRaw.startsWith("javascript:") ||
      hrefRaw.startsWith("mailto:") ||
      hrefRaw.startsWith("tel:")
    ) {
      continue;
    }

    const resolved = resolveUrl(hrefRaw, baseUrl);
    if (!resolved || seen.has(resolved)) continue;
    seen.add(resolved);

    const text = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ""))
      .replace(/\s+/g, " ")
      .trim();

    let external = false;
    try {
      external = new URL(resolved).hostname.toLowerCase() !== baseHost;
    } catch {
      external = false;
    }

    if (links.length < limit) {
      links.push({ text, href: resolved, external });
    }
  }

  return {
    url: baseUrl,
    title,
    description: description ?? openGraph.description ?? null,
    canonical,
    language,
    favicon,
    openGraph,
    twitter,
    links,
    linkCount: seen.size,
  };
}

export async function fetchPageMeta(
  url: string,
  maxLinks = 50
): Promise<PageMetaResult> {
  const fetched = await safeFetchText(url);
  const meta = extractPageMetaFromHtml(fetched.body, fetched.finalUrl, maxLinks);
  return {
    ...meta,
    status: fetched.status,
  };
}
