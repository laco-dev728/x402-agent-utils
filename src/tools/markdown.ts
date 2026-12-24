import { safeFetchText } from "../ssrf";

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  copy: "©",
  reg: "®",
  trade: "™",
  laquo: "«",
  raquo: "»",
  bull: "•",
  middot: "·",
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, code: string) => {
    if (code.startsWith("#x") || code.startsWith("#X")) {
      const cp = parseInt(code.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : full;
    }
    if (code.startsWith("#")) {
      const cp = parseInt(code.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : full;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? full;
  });
}

function resolveHref(href: string, baseUrl?: string): string {
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith("javascript:") || trimmed.startsWith("#")) {
    return "";
  }
  if (!baseUrl) return trimmed;
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return trimmed;
  }
}

export function htmlToMarkdown(html: string, baseUrl?: string): {
  title: string | null;
  markdown: string;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, " ").trim()) || null
    : null;

  // Prefer <article> or <main> when available and substantial
  let working = html;
  const articleMatch = html.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);

  if (articleMatch && articleMatch[1].length > 200) {
    working = articleMatch[1];
  } else if (mainMatch && mainMatch[1].length > 200) {
    working = mainMatch[1];
  } else if (bodyMatch) {
    working = bodyMatch[1];
  }

  // Remove HTML comments
  working = working.replace(/<!--[\s\S]*?-->/g, "");

  // Remove non-content & boilerplate blocks
  working = working.replace(
    /<(script|style|noscript|svg|canvas|iframe|nav|footer|aside|template|form)[^>]*>[\s\S]*?<\/\1>/gi,
    ""
  );

  // Preserve <pre><code>...</code></pre> blocks via placeholders
  const codeBlocks: string[] = [];
  working = working.replace(
    /<pre[^>]*>\s*(?:<code(?:[^>]*class=["'][^"']*language-([a-zA-Z0-9_+-]+)[^"']*["'])?[^>]*>)?([\s\S]*?)(?:<\/code>)?\s*<\/pre>/gi,
    (_m, lang: string | undefined, inner: string) => {
      const clean = decodeHtmlEntities(inner.replace(/<[^>]+>/g, "")).trim();
      const fence = `\n\n\`\`\`${lang || ""}\n${clean}\n\`\`\`\n\n`;
      const idx = codeBlocks.push(fence) - 1;
      return `__CODEBLOCK_${idx}__`;
    }
  );

  // Inline code
  working = working.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner: string) => {
    const clean = decodeHtmlEntities(inner.replace(/<[^>]+>/g, "")).trim();
    return clean ? `\`${clean}\`` : "";
  });

  // Headings h1-h6
  working = working.replace(
    /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi,
    (_m, level: string, inner: string) => {
      const text = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ""))
        .replace(/\s+/g, " ")
        .trim();
      return text ? `\n\n${"#".repeat(Number(level))} ${text}\n\n` : "";
    }
  );

  // Links <a href="...">text</a>
  working = working.replace(
    /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_m, href: string, inner: string) => {
      const text = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ""))
        .replace(/\s+/g, " ")
        .trim();
      const resolved = resolveHref(href, baseUrl);
      if (!text) return "";
      if (!resolved) return text;
      return `[${text}](${resolved})`;
    }
  );

  // Strong / Bold
  working = working.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner: string) => {
    const text = inner.replace(/<[^>]+>/g, "").trim();
    return text ? `**${text}**` : "";
  });

  // Emphasis / Italic
  working = working.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner: string) => {
    const text = inner.replace(/<[^>]+>/g, "").trim();
    return text ? `*${text}*` : "";
  });

  // Blockquotes
  working = working.replace(
    /<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi,
    (_m, inner: string) => {
      const text = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ""))
        .replace(/\s+/g, " ")
        .trim();
      return text ? `\n\n> ${text}\n\n` : "";
    }
  );

  // List items
  working = working.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => {
    const text = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
    return text ? `\n- ${text}` : "";
  });

  // Horizontal rules
  working = working.replace(/<hr\b[^>]*\/?>/gi, "\n\n---\n\n");

  // Line breaks and block endings
  working = working.replace(/<br\b[^>]*\/?>/gi, "\n");
  working = working.replace(/<\/(p|div|section|header|tr|ul|ol|table)>/gi, "\n\n");
  working = working.replace(/<\/(td|th)>/gi, " | ");

  // Strip any remaining tags
  working = working.replace(/<[^>]+>/g, "");

  // Decode entities
  working = decodeHtmlEntities(working);

  // Restore code blocks
  working = working.replace(/__CODEBLOCK_(\d+)__/g, (_m, idx: string) => {
    return codeBlocks[Number(idx)] ?? "";
  });

  // Normalize whitespace: trim trailing spaces per line & collapse >2 newlines
  const markdown = working
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, "").replace(/^[ \t]+(?![-*>#\d])/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { title, markdown };
}

export async function fetchUrlAsMarkdown(url: string, maxChars = 50_000) {
  const fetched = await safeFetchText(url);
  const { title, markdown } = htmlToMarkdown(fetched.body, fetched.finalUrl);
  const limit = Math.max(500, Math.min(maxChars, 200_000));
  const clipped = markdown.length > limit;
  const output = clipped ? markdown.slice(0, limit) : markdown;

  return {
    url: fetched.finalUrl,
    status: fetched.status,
    contentType: fetched.contentType,
    title,
    markdown: output,
    charCount: output.length,
    truncated: fetched.truncated || clipped,
  };
}
