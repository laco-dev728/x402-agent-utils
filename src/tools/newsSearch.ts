import { fetchText } from "./publicData";

export class NewsSearchInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NewsSearchInputError";
  }
}
function fail(message: string): never {
  throw new NewsSearchInputError(message);
}

const LOCALES: Readonly<Record<string, { hl: string; gl: string; ceid: string }>> = {
  en: { hl: "en-US", gl: "US", ceid: "US:en" },
  sk: { hl: "sk", gl: "SK", ceid: "SK:sk" },
  cs: { hl: "cs", gl: "CZ", ceid: "CZ:cs" },
  de: { hl: "de", gl: "DE", ceid: "DE:de" },
  fr: { hl: "fr", gl: "FR", ceid: "FR:fr" },
  es: { hl: "es", gl: "ES", ceid: "ES:es" },
  it: { hl: "it", gl: "IT", ceid: "IT:it" },
  pt: { hl: "pt-BR", gl: "BR", ceid: "BR:pt-419" },
  pl: { hl: "pl", gl: "PL", ceid: "PL:pl" },
  nl: { hl: "nl", gl: "NL", ceid: "NL:nl" },
  ja: { hl: "ja", gl: "JP", ceid: "JP:ja" },
  uk: { hl: "uk", gl: "UA", ceid: "UA:uk" },
};
const CATEGORIES: Readonly<Record<string, { google: string | null; bbc: string; term: string }>> = {
  top: { google: null, bbc: "https://feeds.bbci.co.uk/news/rss.xml", term: "" },
  world: { google: "WORLD", bbc: "https://feeds.bbci.co.uk/news/world/rss.xml", term: "world" },
  business: { google: "BUSINESS", bbc: "https://feeds.bbci.co.uk/news/business/rss.xml", term: "business" },
  technology: { google: "TECHNOLOGY", bbc: "https://feeds.bbci.co.uk/news/technology/rss.xml", term: "technology" },
  science: { google: "SCIENCE", bbc: "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml", term: "science" },
  health: { google: "HEALTH", bbc: "https://feeds.bbci.co.uk/news/health/rss.xml", term: "health" },
  crypto: { google: null, bbc: "https://decrypt.co/feed", term: "cryptocurrency" },
};

interface Article {
  title: string;
  url: string;
  publisher: string;
  publishedAt: string | null;
  snippet: string;
  aggregator: string;
}
interface Story extends Article {
  related: { title: string; url: string; publisher: string; publishedAt: string | null }[];
  articleCount: number;
}

function has(o: object, k: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, k);
}
function integer(v: unknown, name: string, def: number, min: number, max: number): number {
  const n = v === undefined ? def
    : typeof v === "number" ? v
    : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;
  if (!Number.isInteger(n) || n < min || n > max) return fail('"' + name + '" must be an integer between ' + min + " and " + max + ".");
  return n;
}

function decode(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos|nbsp|hellip|ndash|mdash|rsquo|lsquo|rdquo|ldquo);/gi, (m, e: string) => {
    const named: Record<string, string> = {
      amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…",
      ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
    };
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : m;
    }
    return named[e.toLowerCase()] ?? m;
  });
}

function rawTag(block: string, tag: string): { text: string; attrs: string } {
  let idx = 0;
  const prefix = "<" + tag;
  while (idx < block.length) {
    const start = block.indexOf(prefix, idx);
    if (start < 0) return { text: "", attrs: "" };
    const next = block[start + prefix.length];
    if (next !== ">" && next !== " " && next !== "\n" && next !== "\t" && next !== "\r") {
      idx = start + prefix.length;
      continue;
    }
    const openEnd = block.indexOf(">", start);
    if (openEnd < 0) return { text: "", attrs: "" };
    const end = block.indexOf("</" + tag + ">", openEnd + 1);
    if (end < 0) return { text: "", attrs: "" };
    return { text: block.slice(openEnd + 1, end).trim(), attrs: block.slice(start + prefix.length, openEnd) };
  }
  return { text: "", attrs: "" };
}

function unpack(raw: string): string {
  const t = raw.trim();
  if (t.startsWith("<![CDATA[") && t.endsWith("]]>")) return t.slice(9, -3);
  return decode(t);
}
function clip(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;
}
function stripTags(s: string): string {
  let out = "";
  let pos = 0;
  while (pos < s.length) {
    const start = s.indexOf("<", pos);
    if (start < 0) {
      out += s.slice(pos);
      break;
    }
    out += s.slice(pos, start);
    const end = s.indexOf(">", start + 1);
    if (end < 0) {
      out += s.slice(start);
      break;
    }
    out += " ";
    pos = end + 1;
  }
  return out;
}
function clean(raw: string, n: number): string {
  const first = unpack(raw);
  return clip(decode(stripTags(first)).replace(/\s+/g, " ").trim(), n);
}
function safeUrl(s: string): string | null {
  try {
    const u = new URL(s.trim());
    if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password) return null;
    if ((u.hostname === "www.bing.com" || u.hostname === "bing.com") && u.pathname.toLowerCase() === "/news/apiclick.aspx") {
      const target = u.searchParams.get("url");
      if (!target) return null;
      const t = new URL(target);
      if ((t.protocol !== "https:" && t.protocol !== "http:") || t.username || t.password) return null;
      for (const key of [...t.searchParams.keys()]) {
        if (key.startsWith("utm_")) t.searchParams.delete(key);
      }
      return t.toString();
    }
    for (const key of [...u.searchParams.keys()]) {
      if (key.startsWith("utm_") || key === "at_medium" || key === "at_campaign") u.searchParams.delete(key);
    }
    return u.toString();
  } catch {
    return null;
  }
}

type FeedKind = "google" | "bing" | "bbc" | "decrypt";
function parseFeed(xml: string, kind: FeedKind): Article[] {
  if (!/<rss[\s>]/i.test(xml.slice(0, 2000)) && !xml.includes("<channel>")) {
    throw new Error("Invalid news feed response");
  }
  const out: Article[] = [];
  let pos = 0;
  const max = 80;
  while (out.length < max) {
    const start = xml.indexOf("<item>", pos);
    if (start < 0) break;
    const end = xml.indexOf("</item>", start + 6);
    if (end < 0) break;
    pos = end + 7;
    const block = xml.slice(start + 6, end);
    let title = clean(rawTag(block, "title").text, 300);
    const url = safeUrl(unpack(rawTag(block, "link").text));
    if (!title || !url) continue;
    let publisher = "";
    if (kind === "google") {
      publisher = clean(rawTag(block, "source").text, 120);
      if (publisher && title.endsWith(" - " + publisher)) title = title.slice(0, -publisher.length - 3).trim();
    } else if (kind === "bing") {
      publisher = clean(rawTag(block, "News:Source").text, 120);
    } else if (kind === "bbc") {
      publisher = "BBC News";
    } else {
      publisher = "Decrypt";
    }
    if (!publisher) publisher = new URL(url).hostname.replace(/^www\./, "");
    const date = Date.parse(unpack(rawTag(block, "pubDate").text));
    let snippet = kind === "google" ? "" : clean(rawTag(block, "description").text.slice(0, 3000), 320);
    if (normalize(snippet) === normalize(title)) snippet = "";
    out.push({
      title,
      url,
      publisher,
      publishedAt: Number.isFinite(date) ? new Date(date).toISOString() : null,
      snippet,
      aggregator: kind === "google" ? "Google News" : kind === "bing" ? "Bing News" : kind === "bbc" ? "BBC News" : "Decrypt",
    });
  }
  return out;
}

function normalize(s: string): string {
  return s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

interface Ranked {
  article: Article;
  rank: number;
}

export async function searchNews(input: Record<string, unknown>) {
  let q = "";
  if (input.q !== undefined) {
    if (typeof input.q !== "string") return fail('"q" must be a search string.');
    q = input.q.replace(/\s+/g, " ").trim();
    if (q.length < 2 || q.length > 200) return fail('"q" must contain between 2 and 200 characters.');
    if (/[\u0000-\u001f\u007f]/.test(q)) return fail('"q" contains invalid control characters.');
  }
  const lang = input.lang === undefined ? "en" : input.lang;
  if (typeof lang !== "string" || !has(LOCALES, lang.toLowerCase())) {
    return fail('"lang" must be one of: ' + Object.keys(LOCALES).join(", ") + ".");
  }
  const language = lang.toLowerCase();
  const locale = LOCALES[language]!;
  const categoryRaw = input.category === undefined ? "top" : input.category;
  if (typeof categoryRaw !== "string" || !has(CATEGORIES, categoryRaw)) {
    return fail('"category" must be one of: ' + Object.keys(CATEGORIES).join(", ") + ".");
  }
  const category = categoryRaw;
  const cat = CATEGORIES[category]!;
  const limit = integer(input.limit, "limit", 10, 1, 20);
  const sinceHours = integer(input.sinceHours, "sinceHours", 168, 1, 720);
  const sortRaw = input.sort === undefined ? "relevance" : input.sort;
  if (sortRaw !== "relevance" && sortRaw !== "newest") return fail('"sort" must be relevance or newest.');
  const sort: "relevance" | "newest" = sortRaw;

  const feeds: { name: string; kind: FeedKind; url: string }[] = [];
  const timeFilter = sinceHours < 24 || sinceHours % 24 !== 0 ? sinceHours + "h" : sinceHours / 24 + "d";
  const googleParams = { hl: locale.hl, gl: locale.gl, ceid: locale.ceid };

  if (q) {
    const search = q + (cat.term ? " " + cat.term : "");
    feeds.push({
      name: "Google News", kind: "google",
      url: "https://news.google.com/rss/search?" + new URLSearchParams({ q: search + " when:" + timeFilter, ...googleParams }),
    });
    feeds.push({
      name: "Bing News", kind: "bing",
      url: "https://www.bing.com/news/search?" + new URLSearchParams({
        q: search, format: "rss", setlang: language, cc: locale.gl.toLowerCase(),
      }),
    });
  } else if (language === "en") {
    feeds.push({
      name: category === "crypto" ? "Decrypt" : "BBC News",
      kind: category === "crypto" ? "decrypt" : "bbc",
      url: cat.bbc,
    });
  }

  if (!q) {
    if (category === "crypto") {
      feeds.push({
        name: "Google News", kind: "google",
        url: "https://news.google.com/rss/search?" + new URLSearchParams({ q: "(bitcoin OR crypto) when:" + timeFilter, ...googleParams }),
      });
    } else {
      const base = cat.google
        ? "https://news.google.com/rss/headlines/section/topic/" + cat.google
        : "https://news.google.com/rss";
      feeds.push({ name: "Google News", kind: "google", url: base + "?" + new URLSearchParams(googleParams) });
    }
  }

  const results = await Promise.allSettled(feeds.map(async f =>
    parseFeed((await fetchText(f.url, 5 * 60_000, 700_000)).text, f.kind)));
  const sources: { name: string; status: "ok" | "unavailable"; articles: number }[] = [];
  const warnings: string[] = [];
  const ranked: Ranked[] = [];
  const cutoff = Date.now() - sinceHours * 3600_000;

  results.forEach((r, i) => {
    const f = feeds[i]!;
    if (r.status === "rejected") {
      sources.push({ name: f.name, status: "unavailable", articles: 0 });
      warnings.push(f.name + " is temporarily unavailable.");
      return;
    }
    const filtered = r.value.filter(a => {
      if (!a.publishedAt) return false;
      const t = Date.parse(a.publishedAt);
      return t >= cutoff && t <= Date.now() + 3600_000;
    });
    sources.push({ name: f.name, status: "ok", articles: filtered.length });
    filtered.forEach((article, index) => ranked.push({ article, rank: index }));
  });
  if (!sources.some(s => s.status === "ok")) throw new Error("News sources are temporarily unavailable");

  ranked.sort((a, b) => a.rank - b.rank);
  const stop = new Set(["the","a","an","and","or","of","to","in","on","for","is","as","at","by","with","from","new"]);
  const queryTerms = normalize(q).split(" ").filter(t => t.length > 1 && !stop.has(t));

  interface Cluster {
    story: Story;
    tokens: Set<string>;
    key: string;
    score: number;
    urls: Set<string>;
  }
  const clusters: Cluster[] = [];
  for (const { article, rank } of ranked) {
    const key = normalize(article.title);
    if (!key) continue;
    const tokens = new Set(key.split(" ").filter(t => !stop.has(t)));
    let match: Cluster | undefined;
    for (const c of clusters) {
      if (c.key === key || c.urls.has(article.url)) {
        match = c;
        break;
      }
      if (tokens.size >= 4 && c.tokens.size >= 4) {
        let inter = 0;
        for (const t of tokens) if (c.tokens.has(t)) inter++;
        // Merge only when one headline adds words to the other; differing words
        // on both sides often describe distinct events (e.g. different matches).
        const subset = inter === tokens.size || inter === c.tokens.size;
        if (subset && inter / (tokens.size + c.tokens.size - inter) >= 0.8) {
          match = c;
          break;
        }
      }
    }
    const searchable = normalize(article.title + " " + article.snippet);
    let matches = 0;
    for (const term of queryTerms) if (searchable.includes(term)) matches++;
    const relevance = 1 / (1 + rank / 10) + (queryTerms.length ? matches / queryTerms.length : 0);
    if (match) {
      if (!match.urls.has(article.url)) {
        match.urls.add(article.url);
        match.story.articleCount++;
        if (match.story.related.length < 3) {
          match.story.related.push({
            title: article.title, url: article.url, publisher: article.publisher, publishedAt: article.publishedAt,
          });
        }
      }
      if (!match.story.snippet && article.snippet) match.story.snippet = article.snippet;
      // Prefer a direct publisher URL over an aggregating redirect.
      if (match.story.aggregator === "Google News" && article.aggregator !== "Google News" &&
          match.story.publisher === article.publisher) {
        match.story.url = article.url;
      }
      match.score = Math.max(match.score, relevance);
      continue;
    }
    clusters.push({
      story: { ...article, related: [], articleCount: 1 },
      tokens, key, score: relevance, urls: new Set([article.url]),
    });
  }

  const time = (s: Story) => s.publishedAt ? Date.parse(s.publishedAt) : 0;
  clusters.sort((a, b) => sort === "newest"
    ? time(b.story) - time(a.story)
    : (b.score + Math.min(b.story.articleCount - 1, 3) * 0.15) -
      (a.score + Math.min(a.story.articleCount - 1, 3) * 0.15) || time(b.story) - time(a.story));

  const publisherCounts = new Map<string, number>();
  for (const c of clusters) {
    const p = c.story.publisher;
    publisherCounts.set(p, (publisherCounts.get(p) ?? 0) + 1);
  }
  const publishers = [...publisherCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, count]) => ({ name, count }));

  return {
    query: q || null,
    category,
    lang: language,
    sinceHours,
    sort,
    generatedAt: new Date().toISOString(),
    totalMatches: clusters.length,
    articles: clusters.slice(0, limit).map(c => c.story),
    publishers,
    sources,
    partial: warnings.length > 0,
    warnings,
    note: "Headlines and short snippets are provided by third-party publishers; follow the linked article for the full text. Similar headlines are grouped into one story. Articles without a publication date are excluded.",
  };
}
