import { assertSafePublicUrl } from "../ssrf";

export class SslAuditInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SslAuditInputError";
  }
}

export interface SslAuditInput {
  domain: string;
}

export interface HstsInfo {
  present: boolean;
  maxAge: number | null;
  includeSubDomains: boolean;
  preload: boolean;
  raw: string | null;
}

export interface CtCertificateInfo {
  issuer: string;
  commonName: string;
  notBefore: string;
  notAfter: string;
  daysUntilExpiry: number;
  isExpired: boolean;
  isExpiringSoon: boolean;
  isWildcard: boolean;
  sanCount: number;
  sampleSans: string[];
  recentCertCount: number;
}

export interface SslAuditResult {
  domain: string;
  httpsReachable: boolean;
  httpsStatus: number | null;
  httpsError: string | null;
  httpStatus: number | null;
  httpRedirectsToHttps: boolean;
  httpRedirectLocation: string | null;
  hsts: HstsInfo;
  securityHeaders: {
    csp: boolean;
    xFrameOptions: string | null;
  };
  ctAvailable: boolean;
  certificate: CtCertificateInfo | null;
  score: number;
  grade: "A" | "B" | "C" | "D" | "F";
  issues: string[];
  summary: string;
}

const HTTPS_TIMEOUT_MS = 5_500;
const HTTP_TIMEOUT_MS = 5_000;
const CT_TIMEOUT_MS = 6_000;

function extractSafeDomain(rawInput: string): string {
  const trimmed = typeof rawInput === "string" ? rawInput.trim() : "";
  if (!trimmed) {
    throw new SslAuditInputError('Missing required parameter "domain"');
  }
  const candidateUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = assertSafePublicUrl(candidateUrl);
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");

  // Reject IPv4 and IPv6 literals — SSL domain audit requires a public domain name
  if (host.includes(":") || /^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    throw new SslAuditInputError(`IP address literals are not supported; provide a public domain name instead of "${host}"`);
  }
  if (!/^[a-z0-9.-]+$/.test(host) || !host.includes(".") || host.startsWith(".") || host.includes("..")) {
    throw new SslAuditInputError(`Invalid domain name: "${host}"`);
  }
  return host;
}

function parseHsts(raw: string | null): HstsInfo {
  if (!raw) {
    return { present: false, maxAge: null, includeSubDomains: false, preload: false, raw: null };
  }
  const match = raw.match(/max-age\s*=\s*(\d+)/i);
  const maxAge = match ? Number(match[1]) : null;
  return {
    present: true,
    maxAge: Number.isFinite(maxAge) ? maxAge : null,
    includeSubDomains: /includesubdomains/i.test(raw),
    preload: /preload/i.test(raw),
    raw,
  };
}

async function fetchWithTimeout(url: string, method: "HEAD" | "GET", timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method,
      redirect: "manual",
      signal: controller.signal,
      headers: {
        "User-Agent": "AgentUtils-x402/1.8 (+https://x402.org)",
        Accept: "*/*",
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function probeHttps(domain: string): Promise<{
  httpsReachable: boolean;
  httpsStatus: number | null;
  httpsError: string | null;
  hsts: HstsInfo;
  csp: boolean;
  xFrameOptions: string | null;
}> {
  const url = `https://${domain}/`;
  try {
    let res = await fetchWithTimeout(url, "HEAD", HTTPS_TIMEOUT_MS);
    if (res.status === 405 || res.status === 501) {
      res = await fetchWithTimeout(url, "GET", HTTPS_TIMEOUT_MS);
    }
    await res.body?.cancel().catch(() => {});
    const hsts = parseHsts(res.headers.get("strict-transport-security"));
    return {
      httpsReachable: true,
      httpsStatus: res.status,
      httpsError: null,
      hsts,
      csp: res.headers.get("content-security-policy") !== null,
      xFrameOptions: res.headers.get("x-frame-options"),
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === "AbortError"
        ? `HTTPS probe timed out after ${HTTPS_TIMEOUT_MS}ms`
        : err instanceof Error
          ? err.message
          : "HTTPS probe failed";
    return {
      httpsReachable: false,
      httpsStatus: null,
      httpsError: msg,
      hsts: parseHsts(null),
      csp: false,
      xFrameOptions: null,
    };
  }
}

async function probeHttpRedirect(domain: string): Promise<{
  httpStatus: number | null;
  httpRedirectsToHttps: boolean;
  httpRedirectLocation: string | null;
}> {
  const url = `http://${domain}/`;
  try {
    const res = await fetchWithTimeout(url, "HEAD", HTTP_TIMEOUT_MS);
    await res.body?.cancel().catch(() => {});
    const location = res.headers.get("location");
    const isRedirect = res.status >= 300 && res.status < 400;
    const redirectsToHttps = Boolean(isRedirect && location && /^https:\/\//i.test(location.trim()));
    return {
      httpStatus: res.status,
      httpRedirectsToHttps: redirectsToHttps,
      httpRedirectLocation: location,
    };
  } catch {
    return {
      httpStatus: null,
      httpRedirectsToHttps: false,
      httpRedirectLocation: null,
    };
  }
}

interface CrtShEntry {
  id?: number;
  issuer_name?: string;
  common_name?: string;
  name_value?: string;
  not_before?: string;
  not_after?: string;
  serial_number?: string;
}

function domainMatchesCertName(domain: string, certName: string): boolean {
  const clean = certName.trim().toLowerCase().replace(/\.$/, "");
  if (!clean) return false;
  if (clean === domain) return true;
  if (clean.startsWith("*.")) {
    const suffix = clean.slice(2);
    const parts = domain.split(".");
    if (parts.length >= 2 && parts.slice(1).join(".") === suffix) {
      return true;
    }
  }
  return false;
}

async function lookupCtLogs(domain: string): Promise<{
  ctAvailable: boolean;
  certificate: CtCertificateInfo | null;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CT_TIMEOUT_MS);
  try {
    const res = await fetch(`https://crt.sh/?q=${encodeURIComponent(domain)}&output=json`, {
      method: "GET",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "AgentUtils-x402/1.8 (+https://x402.org)",
      },
    });
    if (!res.ok) {
      return { ctAvailable: false, certificate: null };
    }
    const raw = await res.json();
    if (!Array.isArray(raw)) {
      return { ctAvailable: false, certificate: null };
    }
    const entries = raw as CrtShEntry[];
    const seen = new Set<string>();
    const matching: CrtShEntry[] = [];

    for (const entry of entries) {
      const key = String(entry.serial_number || entry.id || "");
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);

      const sans = String(entry.name_value || "")
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const cn = String(entry.common_name || "").trim();
      const allNames = cn ? [cn, ...sans] : sans;
      if (allNames.some((n) => domainMatchesCertName(domain, n))) {
        matching.push(entry);
      }
    }

    if (matching.length === 0) {
      return { ctAvailable: true, certificate: null };
    }

    const nowMs = Date.now();
    matching.sort((a, b) => {
      const aExp = Date.parse(String(a.not_after || "")) || 0;
      const bExp = Date.parse(String(b.not_after || "")) || 0;
      const aValid = aExp > nowMs ? 1 : 0;
      const bValid = bExp > nowMs ? 1 : 0;
      if (aValid !== bValid) return bValid - aValid;
      return bExp - aExp;
    });

    const latest = matching[0];
    const notBefore = String(latest.not_before || "");
    const notAfter = String(latest.not_after || "");
    const notAfterMs = Date.parse(notAfter);
    const daysUntilExpiry = Number.isFinite(notAfterMs)
      ? Math.floor((notAfterMs - nowMs) / 86_400_000)
      : 0;
    const isExpired = Number.isFinite(notAfterMs) ? notAfterMs <= nowMs : false;
    const isExpiringSoon = !isExpired && daysUntilExpiry < 30;

    const uniqueSans = Array.from(
      new Set(
        String(latest.name_value || "")
          .split(/\r?\n/)
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      )
    );
    const commonName = String(latest.common_name || uniqueSans[0] || domain);
    const isWildcard =
      commonName.startsWith("*.") || uniqueSans.some((s) => s.startsWith("*."));

    return {
      ctAvailable: true,
      certificate: {
        issuer: String(latest.issuer_name || "Unknown"),
        commonName,
        notBefore,
        notAfter,
        daysUntilExpiry,
        isExpired,
        isExpiringSoon,
        isWildcard,
        sanCount: uniqueSans.length,
        sampleSans: uniqueSans.slice(0, 10),
        recentCertCount: matching.length,
      },
    };
  } catch {
    return { ctAvailable: false, certificate: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function auditSslTls(input: SslAuditInput): Promise<SslAuditResult> {
  const domain = extractSafeDomain(input.domain);

  const [httpsRes, httpRes, ctRes] = await Promise.all([
    probeHttps(domain),
    probeHttpRedirect(domain),
    lookupCtLogs(domain),
  ]);

  let score = 100;
  const issues: string[] = [];

  if (!httpsRes.httpsReachable) {
    score -= 50;
    issues.push("HTTPS endpoint is not reachable");
  }
  if (!httpRes.httpRedirectsToHttps) {
    score -= 15;
    issues.push("HTTP does not redirect to HTTPS");
  }
  if (!httpsRes.hsts.present) {
    score -= 15;
    issues.push("Missing Strict-Transport-Security (HSTS) header");
  } else if (httpsRes.hsts.maxAge !== null && httpsRes.hsts.maxAge < 15_552_000) {
    score -= 5;
    issues.push("HSTS max-age is below 180 days");
  }
  if (!httpsRes.csp) {
    score -= 5;
    issues.push("Missing Content-Security-Policy header");
  }
  if (!httpsRes.xFrameOptions) {
    score -= 5;
    issues.push("Missing X-Frame-Options header");
  }
  if (ctRes.ctAvailable && ctRes.certificate) {
    if (ctRes.certificate.isExpired) {
      score -= 30;
      issues.push("Latest observed CT certificate is expired");
    } else if (ctRes.certificate.isExpiringSoon) {
      score -= 10;
      issues.push(`Certificate expires soon (${ctRes.certificate.daysUntilExpiry} days left)`);
    }
  }

  score = Math.max(0, Math.min(100, score));
  const grade: "A" | "B" | "C" | "D" | "F" =
    score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 40 ? "D" : "F";

  const certNote =
    ctRes.ctAvailable && ctRes.certificate
      ? `CT cert valid for ${ctRes.certificate.daysUntilExpiry}d (issuer: ${ctRes.certificate.issuer.slice(0, 60)}).`
      : "CT log lookup unavailable or returned no certs.";

  const summary = `SSL/TLS audit for ${domain}: Grade ${grade} (${score}/100). HTTPS ${httpsRes.httpsReachable ? `reachable (HTTP ${httpsRes.httpsStatus})` : "unreachable"}, HTTP->HTTPS redirect ${httpRes.httpRedirectsToHttps ? "yes" : "no"}, HSTS ${httpsRes.hsts.present ? "enabled" : "missing"}. ${certNote}`;

  return {
    domain,
    httpsReachable: httpsRes.httpsReachable,
    httpsStatus: httpsRes.httpsStatus,
    httpsError: httpsRes.httpsError,
    httpStatus: httpRes.httpStatus,
    httpRedirectsToHttps: httpRes.httpRedirectsToHttps,
    httpRedirectLocation: httpRes.httpRedirectLocation,
    hsts: httpsRes.hsts,
    securityHeaders: {
      csp: httpsRes.csp,
      xFrameOptions: httpsRes.xFrameOptions,
    },
    ctAvailable: ctRes.ctAvailable,
    certificate: ctRes.certificate,
    score,
    grade,
    issues,
    summary,
  };
}
