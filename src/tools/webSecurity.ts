import { assertSafePublicUrl, SsrfError } from "../ssrf";

const SECURITY_HEADERS = [
  "strict-transport-security",
  "content-security-policy",
  "x-frame-options",
  "x-content-type-options",
  "referrer-policy",
  "permissions-policy",
] as const;

type SecurityHeaderName = (typeof SECURITY_HEADERS)[number];

const HEADER_WEIGHTS: Record<SecurityHeaderName, number> = {
  "strict-transport-security": 15,
  "content-security-policy": 15,
  "x-frame-options": 10,
  "x-content-type-options": 10,
  "referrer-policy": 5,
  "permissions-policy": 5,
};

const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 6_000;
const DOH_ENDPOINT = "https://cloudflare-dns.com/dns-query";

export interface RedirectHop {
  url: string;
  status: number;
}

export interface AuxiliaryCheck {
  found: boolean;
  status: number | null;
  url: string;
}

export interface WebSecurityResult {
  url: string;
  finalUrl: string;
  status: number;
  httpsEnforced: boolean;
  redirectChain: RedirectHop[];
  grade: "A" | "B" | "C" | "D" | "F";
  score: number;
  headers: Record<SecurityHeaderName, string | null>;
  missingHeaders: SecurityHeaderName[];
  robotsTxt: AuxiliaryCheck;
  sitemapXml: AuxiliaryCheck;
  dnsSecurity: {
    hasSpf: boolean;
    hasDmarc: boolean;
    hasCaa: boolean;
  };
  recommendations: string[];
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function queryDohRaw(domain: string, type: "TXT" | "CAA"): Promise<string[]> {
  try {
    const res = await fetchWithTimeout(
      `${DOH_ENDPOINT}?name=${encodeURIComponent(domain)}&type=${type}`,
      { headers: { Accept: "application/dns-json" } },
      4_000
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { Answer?: { data?: string }[] };
    return (data.Answer ?? [])
      .map((a) => (typeof a.data === "string" ? a.data.replace(/^"|"$/g, "") : ""))
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function checkAuxPath(url: string): Promise<AuxiliaryCheck> {
  try {
    assertSafePublicUrl(url);
    let res = await fetchWithTimeout(
      url,
      {
        method: "HEAD",
        redirect: "manual",
        headers: { "User-Agent": "AgentUtils-x402/1.0 (+https://x402.org)" },
      },
      4_000
    );
    res.body?.cancel().catch(() => {});

    if (res.status === 405 || res.status === 501) {
      res = await fetchWithTimeout(
        url,
        {
          method: "GET",
          redirect: "manual",
          headers: { "User-Agent": "AgentUtils-x402/1.0 (+https://x402.org)" },
        },
        4_000
      );
      res.body?.cancel().catch(() => {});
    }

    return {
      found: res.status >= 200 && res.status < 300,
      status: res.status,
      url,
    };
  } catch {
    return { found: false, status: null, url };
  }
}

export function computeWebSecurityGrade(
  httpsEnforced: boolean,
  headers: Record<SecurityHeaderName, string | null>,
  dnsSecurity: { hasSpf: boolean; hasDmarc: boolean; hasCaa: boolean }
): { score: number; grade: WebSecurityResult["grade"]; missingHeaders: SecurityHeaderName[]; recommendations: string[] } {
  let score = 0;
  const missingHeaders: SecurityHeaderName[] = [];
  const recommendations: string[] = [];

  if (httpsEnforced) {
    score += 20;
  } else {
    recommendations.push("Enforce HTTPS by redirecting all HTTP traffic to HTTPS.");
  }

  for (const name of SECURITY_HEADERS) {
    if (headers[name]) {
      score += HEADER_WEIGHTS[name];
    } else {
      missingHeaders.push(name);
      recommendations.push(`Add the "${name}" HTTP response header.`);
    }
  }

  if (dnsSecurity.hasSpf) {
    score += 7;
  } else {
    recommendations.push("Publish an SPF TXT record (v=spf1) to restrict authorized mail senders.");
  }

  if (dnsSecurity.hasDmarc) {
    score += 8;
  } else {
    recommendations.push("Publish a DMARC TXT record at _dmarc.<domain> (v=DMARC1).");
  }

  if (dnsSecurity.hasCaa) {
    score += 5;
  } else {
    recommendations.push("Publish a CAA DNS record to restrict which Certificate Authorities may issue TLS certificates.");
  }

  const grade: WebSecurityResult["grade"] =
    score >= 90 ? "A" : score >= 80 ? "B" : score >= 70 ? "C" : score >= 60 ? "D" : "F";

  return { score, grade, missingHeaders, recommendations };
}

export async function auditWebSecurity(rawUrl: string): Promise<WebSecurityResult> {
  const initialParsed = assertSafePublicUrl(rawUrl);
  const initialUrl = initialParsed.toString();
  const origin = initialParsed.origin;
  const dnsHost = initialParsed.hostname.replace(/^www\./i, "");

  // Follow up to 3 redirects manually with SSRF checks on every hop
  const mainCheckPromise = (async () => {
    let currentUrl = initialUrl;
    const redirectChain: RedirectHop[] = [];
    let finalRes: Response | null = null;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetchWithTimeout(currentUrl, {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": "AgentUtils-x402/1.0 (+https://x402.org)",
          Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
        },
      });
      res.body?.cancel().catch(() => {});

      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        redirectChain.push({ url: currentUrl, status: res.status });
        if (hop === MAX_REDIRECTS) {
          finalRes = res;
          break;
        }
        const nextUrl = new URL(res.headers.get("location")!, currentUrl).toString();
        assertSafePublicUrl(nextUrl);
        currentUrl = nextUrl;
        continue;
      }

      finalRes = res;
      break;
    }

    if (!finalRes) {
      throw new Error("No HTTP response received");
    }

    return { finalUrl: currentUrl, status: finalRes.status, resHeaders: finalRes.headers, redirectChain };
  })();

  const [mainRes, robotsTxt, sitemapXml, txtRecords, dmarcRecords, caaRecords] = await Promise.all([
    mainCheckPromise,
    checkAuxPath(`${origin}/robots.txt`),
    checkAuxPath(`${origin}/sitemap.xml`),
    queryDohRaw(dnsHost, "TXT"),
    queryDohRaw(`_dmarc.${dnsHost}`, "TXT"),
    queryDohRaw(dnsHost, "CAA"),
  ]).catch((err) => {
    if (err instanceof SsrfError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Upstream request timed out after ${FETCH_TIMEOUT_MS}ms`);
    }
    throw err;
  });

  const headers = {} as Record<SecurityHeaderName, string | null>;
  for (const name of SECURITY_HEADERS) {
    const val = mainRes.resHeaders.get(name);
    headers[name] = val ? val.trim() : null;
  }

  const finalParsed = new URL(mainRes.finalUrl);
  const httpsEnforced = finalParsed.protocol === "https:";

  const dnsSecurity = {
    hasSpf: txtRecords.some((r) => r.toLowerCase().startsWith("v=spf1")),
    hasDmarc: dmarcRecords.some((r) => r.toLowerCase().startsWith("v=dmarc1")),
    hasCaa: caaRecords.length > 0,
  };

  const { score, grade, missingHeaders, recommendations } = computeWebSecurityGrade(
    httpsEnforced,
    headers,
    dnsSecurity
  );

  return {
    url: initialUrl,
    finalUrl: mainRes.finalUrl,
    status: mainRes.status,
    httpsEnforced,
    redirectChain: mainRes.redirectChain,
    grade,
    score,
    headers,
    missingHeaders,
    robotsTxt,
    sitemapXml,
    dnsSecurity,
    recommendations,
  };
}
