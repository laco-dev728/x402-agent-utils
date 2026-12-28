import { assertSafePublicUrl, SsrfError } from "../ssrf";

const TECH_FETCH_TIMEOUT_MS = 6_000;
const TECH_MAX_BYTES = 204_800; // 200 KB cap for fast Worker execution
const MAX_REDIRECTS = 3;

export type TechCategory =
  | "cdn"
  | "framework"
  | "cms"
  | "ecommerce"
  | "analytics"
  | "hosting"
  | "other";

export type TechConfidence = "high" | "medium" | "low";

export interface DetectedTechnology {
  name: string;
  category: TechCategory;
  confidence: TechConfidence;
  evidence: string;
}

export interface TechStackResult {
  url: string;
  finalUrl: string;
  status: number;
  contentType: string;
  categories: Record<TechCategory, string[]>;
  technologies: DetectedTechnology[];
  headers: {
    server: string | null;
    poweredBy: string | null;
    via: string | null;
    cacheControl: string | null;
  };
  signals: {
    hasRobotsMeta: boolean;
    robotsMeta: string | null;
    generatorMeta: string | null;
    htmlLang: string | null;
    hasHsts: boolean;
    hasCsp: boolean;
    bytesAnalyzed: number;
    truncated: boolean;
  };
  summary: string;
}

export class TechStackInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TechStackInputError";
  }
}

function getHeader(headers: Headers, name: string): string | null {
  const val = headers.get(name);
  return val && val.trim() ? val.trim() : null;
}

function extractMetaContent(html: string, metaName: string): string | null {
  const pattern = new RegExp(
    `<meta\\s+[^>]*(?:name|property)=["']${metaName}["'][^>]*content=["']([^"']{1,300})["'][^>]*>|<meta\\s+[^>]*content=["']([^"']{1,300})["'][^>]*(?:name|property)=["']${metaName}["'][^>]*>`,
    "i"
  );
  const m = html.match(pattern);
  const raw = m?.[1] || m?.[2];
  return raw ? raw.trim() : null;
}

function extractHtmlLang(html: string): string | null {
  const m = html.match(/<html\b[^>]*\blang=["']([^"']{1,32})["']/i);
  return m?.[1] ? m[1].trim() : null;
}

function collectAttributeValues(html: string, tag: "script" | "link", attr: "src" | "href"): string[] {
  const out: string[] = [];
  const regex = new RegExp(`<${tag}\\b[^>]*\\b${attr}=["']([^"']{1,500})["']`, "gi");
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null && out.length < 300) {
    out.push(match[1]);
  }
  return out;
}

export async function detectTechStack(input: { url: string }): Promise<TechStackResult> {
  if (!input.url || typeof input.url !== "string" || !input.url.trim()) {
    throw new TechStackInputError('Parameter "url" is required');
  }

  let currentUrl = assertSafePublicUrl(input.url).toString();
  const initialUrl = currentUrl;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TECH_FETCH_TIMEOUT_MS);

  let response: Response | null = null;
  let body = "";
  let bytesAnalyzed = 0;
  let truncated = false;

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      response = await fetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "AgentUtils-x402/1.7 (+https://x402-agent-utils.quantmesh.workers.dev)",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
      });

      if (
        response.status >= 300 &&
        response.status < 400 &&
        response.headers.has("location")
      ) {
        if (hop === MAX_REDIRECTS) {
          throw new Error("Too many redirects (max 3)");
        }
        const loc = response.headers.get("location")!;
        const resolved = new URL(loc, currentUrl).toString();
        currentUrl = assertSafePublicUrl(resolved).toString();
        continue;
      }
      break;
    }

    if (!response) {
      throw new Error("No response received");
    }

    const reader = response.body?.getReader();
    if (!reader) {
      const text = await response.text();
      bytesAnalyzed = Math.min(text.length, TECH_MAX_BYTES);
      truncated = text.length > TECH_MAX_BYTES;
      body = text.slice(0, TECH_MAX_BYTES);
    } else {
      const chunks: Uint8Array[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        if (bytesAnalyzed + value.byteLength > TECH_MAX_BYTES) {
          const remaining = TECH_MAX_BYTES - bytesAnalyzed;
          if (remaining > 0) {
            chunks.push(value.subarray(0, remaining));
            bytesAnalyzed += remaining;
          }
          truncated = true;
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(value);
        bytesAnalyzed += value.byteLength;
      }
      const merged = new Uint8Array(bytesAnalyzed);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      body = new TextDecoder("utf-8").decode(merged);
    }
  } catch (err) {
    if (err instanceof SsrfError || err instanceof TechStackInputError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Upstream request timed out after ${TECH_FETCH_TIMEOUT_MS}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const h = response.headers;
  const server = getHeader(h, "server");
  const poweredBy = getHeader(h, "x-powered-by");
  const via = getHeader(h, "via");
  const cacheControl = getHeader(h, "cache-control");
  const setCookie = getHeader(h, "set-cookie") || "";
  const contentType = getHeader(h, "content-type") || "";
  const serverLower = (server || "").toLowerCase();
  const poweredLower = (poweredBy || "").toLowerCase();
  const viaLower = (via || "").toLowerCase();

  const robotsMeta = extractMetaContent(body, "robots");
  const generatorMeta = extractMetaContent(body, "generator") || getHeader(h, "x-generator");
  const generatorLower = (generatorMeta || "").toLowerCase();
  const htmlLang = extractHtmlLang(body);
  const scriptSrcs = collectAttributeValues(body, "script", "src");
  const linkHrefs = collectAttributeValues(body, "link", "href");
  const assetUrls = [...scriptSrcs, ...linkHrefs].join("\n").toLowerCase();
  const htmlLower = body.toLowerCase();

  const detectedMap = new Map<string, DetectedTechnology>();
  const rank: Record<TechConfidence, number> = { high: 3, medium: 2, low: 1 };

  const add = (
    name: string,
    category: TechCategory,
    confidence: TechConfidence,
    evidence: string
  ) => {
    const existing = detectedMap.get(name);
    if (!existing || rank[confidence] > rank[existing.confidence]) {
      detectedMap.set(name, { name, category, confidence, evidence });
    }
  };

  // --- CDN / Edge / Hosting ---
  if (h.has("cf-ray") || serverLower.includes("cloudflare") || h.has("cf-cache-status")) {
    add("Cloudflare", "cdn", "high", h.has("cf-ray") ? "Header cf-ray" : `Header server: ${server}`);
  }
  if (h.has("x-vercel-id") || serverLower.includes("vercel") || h.has("x-vercel-cache")) {
    add("Vercel", "hosting", "high", h.has("x-vercel-id") ? "Header x-vercel-id" : `Header server: ${server}`);
  }
  if (h.has("x-nf-request-id") || serverLower.includes("netlify")) {
    add("Netlify", "hosting", "high", h.has("x-nf-request-id") ? "Header x-nf-request-id" : `Header server: ${server}`);
  }
  if (h.has("x-fastly-request-id") || (h.get("x-served-by") || "").toLowerCase().includes("cache-") || viaLower.includes("varnish")) {
    if (h.has("x-fastly-request-id") || (h.get("x-served-by") || "").toLowerCase().includes("cache-")) {
      add("Fastly", "cdn", "high", h.has("x-fastly-request-id") ? "Header x-fastly-request-id" : "Header x-served-by");
    }
  }
  if (h.has("x-amz-cf-id") || h.has("x-amz-cf-pop") || viaLower.includes("cloudfront")) {
    add("AWS CloudFront", "cdn", "high", h.has("x-amz-cf-id") ? "Header x-amz-cf-id" : "Header via: CloudFront");
  }
  if (h.has("x-akamai-transformed") || serverLower.includes("akamai") || h.has("akamai-grn")) {
    add("Akamai", "cdn", "high", "Akamai response headers");
  }
  if (serverLower.includes("github.com") || h.has("x-github-request-id")) {
    add("GitHub Pages", "hosting", "high", h.has("x-github-request-id") ? "Header x-github-request-id" : `Header server: ${server}`);
  }
  if (h.has("fly-request-id") || serverLower.includes("fly/")) {
    add("Fly.io", "hosting", "high", h.has("fly-request-id") ? "Header fly-request-id" : `Header server: ${server}`);
  }
  if (h.has("x-render-origin-server") || serverLower === "render") {
    add("Render", "hosting", "high", "Render response headers");
  }
  if (h.has("x-railway-edge") || h.has("x-railway-request-id")) {
    add("Railway", "hosting", "high", "Header x-railway-*");
  }
  if (serverLower.includes("nginx")) {
    add("Nginx", "other", "high", `Header server: ${server}`);
  }
  if (serverLower.includes("apache")) {
    add("Apache HTTP Server", "other", "high", `Header server: ${server}`);
  }
  if (serverLower.includes("caddy")) {
    add("Caddy", "other", "high", `Header server: ${server}`);
  }
  if (poweredLower.includes("express")) {
    add("Express", "other", "high", `Header x-powered-by: ${poweredBy}`);
  }
  if (poweredLower.includes("php") || setCookie.toLowerCase().includes("phpsessid")) {
    add("PHP", "other", "high", poweredLower.includes("php") ? `Header x-powered-by: ${poweredBy}` : "PHPSESSID cookie");
  }

  // --- Frontend Frameworks & Libraries ---
  if (poweredLower.includes("next.js") || htmlLower.includes("__next_data__") || assetUrls.includes("/_next/static/")) {
    add("Next.js", "framework", "high", assetUrls.includes("/_next/static/") ? "Asset path /_next/static/" : "Next.js marker");
  }
  if (htmlLower.includes("__nuxt") || assetUrls.includes("/_nuxt/")) {
    add("Nuxt", "framework", "high", assetUrls.includes("/_nuxt/") ? "Asset path /_nuxt/" : "HTML __NUXT__ marker");
  }
  if (generatorLower.includes("astro") || htmlLower.includes("astro-island") || assetUrls.includes("/_astro/")) {
    add("Astro", "framework", "high", generatorLower.includes("astro") ? `Meta generator: ${generatorMeta}` : "Astro island/asset marker");
  }
  if (htmlLower.includes("__remixcontext") || htmlLower.includes("window.__remix")) {
    add("Remix", "framework", "high", "HTML __remixContext marker");
  }
  if (htmlLower.includes("data-reactroot") || htmlLower.includes("__react") || assetUrls.includes("react-dom") || assetUrls.includes("react.production")) {
    add("React", "framework", "medium", "React DOM/script marker");
  }
  if (htmlLower.includes("data-v-") || assetUrls.includes("vue.runtime") || assetUrls.includes("vue.global") || assetUrls.includes("/vue@")) {
    add("Vue.js", "framework", "medium", "Vue attribute/script marker");
  }
  if (htmlLower.includes("svelte-") || assetUrls.includes("/_app/immutable/")) {
    add("Svelte", "framework", "medium", "Svelte class/SvelteKit asset marker");
  }
  if (htmlLower.includes("ng-version=") || htmlLower.includes("ng-app=")) {
    add("Angular", "framework", "high", "HTML ng-version/ng-app attribute");
  }
  if (
    assetUrls.includes("tailwind") ||
    htmlLower.includes("--tw-border-spacing") ||
    htmlLower.includes("--tw-ring-color") ||
    /class=["'][^"']*\b(?:flex|grid)\s+[^"']*(?:px-|py-|mx-|sm:|md:|lg:)[^"']*["']/i.test(body)
  ) {
    add("Tailwind CSS", "framework", assetUrls.includes("tailwind") || htmlLower.includes("--tw-") ? "high" : "low", "Tailwind stylesheet/utility classes");
  }
  if (assetUrls.includes("bootstrap.min.css") || assetUrls.includes("bootstrap.min.js") || assetUrls.includes("/bootstrap@")) {
    add("Bootstrap", "framework", "high", "Bootstrap CSS/JS asset");
  }
  if (assetUrls.includes("jquery") || htmlLower.includes("jquery.min.js")) {
    add("jQuery", "framework", "high", "jQuery script reference");
  }
  if (assetUrls.includes("htmx.org") || assetUrls.includes("htmx.min.js") || htmlLower.includes("hx-get=") || htmlLower.includes("hx-post=")) {
    add("HTMX", "framework", "high", "HTMX script or hx-* attributes");
  }

  // --- CMS / E-commerce ---
  if (generatorLower.includes("wordpress") || htmlLower.includes("/wp-content/") || htmlLower.includes("/wp-includes/")) {
    add("WordPress", "cms", "high", generatorLower.includes("wordpress") ? `Meta generator: ${generatorMeta}` : "WordPress /wp-content/ path");
  }
  if (h.has("x-shopify-stage") || h.has("x-shopid") || assetUrls.includes("cdn.shopify.com") || htmlLower.includes("shopify.theme")) {
    add("Shopify", "ecommerce", "high", assetUrls.includes("cdn.shopify.com") ? "cdn.shopify.com assets" : "Shopify headers/markers");
  }
  if (generatorLower.includes("webflow") || htmlLower.includes("data-wf-site=") || assetUrls.includes("website-files.com")) {
    add("Webflow", "cms", "high", "Webflow generator/data-wf-site marker");
  }
  if (generatorLower.includes("ghost") || htmlLower.includes("ghost-portal")) {
    add("Ghost", "cms", "high", "Ghost CMS generator/portal marker");
  }
  if (htmlLower.includes("static.squarespace.com") || htmlLower.includes("squarespace.com") && serverLower.includes("squarespace")) {
    add("Squarespace", "cms", "high", "Squarespace static assets/server");
  }
  if (h.has("x-wix-request-id") || assetUrls.includes("static.wixstatic.com")) {
    add("Wix", "cms", "high", "Wix headers/wixstatic assets");
  }
  if (generatorLower.includes("framer") || assetUrls.includes("framerusercontent.com")) {
    add("Framer", "cms", "high", "Framer generator/assets");
  }
  if (generatorLower.includes("drupal") || h.has("x-drupal-cache") || htmlLower.includes("/sites/default/files/")) {
    add("Drupal", "cms", "high", "Drupal generator/header marker");
  }
  if (htmlLower.includes("woocommerce") || assetUrls.includes("/plugins/woocommerce/")) {
    add("WooCommerce", "ecommerce", "high", "WooCommerce plugin/markup marker");
  }
  if (assetUrls.includes("js.stripe.com") || htmlLower.includes("stripe.com/v3")) {
    add("Stripe", "ecommerce", "high", "js.stripe.com script");
  }

  // --- Analytics / Marketing / Tag Managers ---
  if (assetUrls.includes("googletagmanager.com/gtag/js") || htmlLower.includes("google-analytics.com/analytics.js") || /\bgtag\(\s*['"]config['"]\s*,\s*['"]g-/i.test(body)) {
    add("Google Analytics (GA4)", "analytics", "high", "gtag.js / GA4 config marker");
  }
  if (assetUrls.includes("googletagmanager.com/gtm.js") || /\bgtm-[a-z0-9]{5,}/i.test(body)) {
    add("Google Tag Manager", "analytics", "high", "googletagmanager.com/gtm.js / GTM-*");
  }
  if (assetUrls.includes("plausible.io/js/")) {
    add("Plausible Analytics", "analytics", "high", "plausible.io script");
  }
  if (assetUrls.includes("posthog.com") || htmlLower.includes("posthog.init(")) {
    add("PostHog", "analytics", "high", "PostHog script/init marker");
  }
  if (assetUrls.includes("cdn.segment.com/analytics.js")) {
    add("Segment", "analytics", "high", "cdn.segment.com script");
  }
  if (assetUrls.includes("cdn.mxpnl.com") || htmlLower.includes("mixpanel.init(")) {
    add("Mixpanel", "analytics", "high", "Mixpanel script/init marker");
  }
  if (assetUrls.includes("static.hotjar.com")) {
    add("Hotjar", "analytics", "high", "static.hotjar.com script");
  }
  if (assetUrls.includes("widget.intercom.io") || htmlLower.includes("intercomsettings")) {
    add("Intercom", "analytics", "high", "Intercom widget script");
  }
  if (assetUrls.includes("client.crisp.chat")) {
    add("Crisp", "analytics", "high", "client.crisp.chat script");
  }
  if (assetUrls.includes("js.hs-scripts.com") || assetUrls.includes("js.hs-analytics.net")) {
    add("HubSpot", "analytics", "high", "HubSpot tracking script");
  }
  if (assetUrls.includes("connect.facebook.net") && htmlLower.includes("fbq(")) {
    add("Meta Pixel", "analytics", "high", "connect.facebook.net + fbq()");
  }
  if (assetUrls.includes("static.cloudflareinsights.com/beacon.min.js")) {
    add("Cloudflare Web Analytics", "analytics", "high", "Cloudflare beacon script");
  }
  if (assetUrls.includes("browser.sentry-cdn.com") || htmlLower.includes("sentry.init(")) {
    add("Sentry", "analytics", "medium", "Sentry SDK reference");
  }

  const technologies = Array.from(detectedMap.values()).sort((a, b) => {
    if (a.category !== b.category) return a.category.localeCompare(b.category);
    return a.name.localeCompare(b.name);
  });

  const categories: Record<TechCategory, string[]> = {
    cdn: [],
    framework: [],
    cms: [],
    ecommerce: [],
    analytics: [],
    hosting: [],
    other: [],
  };

  for (const tech of technologies) {
    categories[tech.category].push(tech.name);
  }

  const summary =
    technologies.length > 0
      ? `Detected ${technologies.length} technologies on ${new URL(currentUrl).hostname}: ${technologies.map((t) => t.name).join(", ")}.`
      : `No well-known frontend/CDN/CMS fingerprints detected on ${new URL(currentUrl).hostname} (HTTP ${response.status}).`;

  return {
    url: initialUrl,
    finalUrl: currentUrl,
    status: response.status,
    contentType,
    categories,
    technologies,
    headers: {
      server,
      poweredBy,
      via,
      cacheControl,
    },
    signals: {
      hasRobotsMeta: robotsMeta !== null,
      robotsMeta,
      generatorMeta,
      htmlLang,
      hasHsts: h.has("strict-transport-security"),
      hasCsp: h.has("content-security-policy"),
      bytesAnalyzed,
      truncated,
    },
    summary,
  };
}
