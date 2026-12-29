import { SsrfError } from "../ssrf";

export class WhoisRdapInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WhoisRdapInputError";
  }
}

export class WhoisRdapUpstreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WhoisRdapUpstreamError";
  }
}

export interface WhoisRdapInput {
  domain: string;
}

export interface WhoisRdapResult {
  domain: string;
  inputHost: string;
  registered: boolean;
  ldhName: string | null;
  handle: string | null;
  status: string[];
  registrar: string | null;
  registrarIanaId: string | null;
  events: {
    registeredAt: string | null;
    lastChangedAt: string | null;
    expiresAt: string | null;
    daysUntilExpiry: number | null;
    domainAgeDays: number | null;
  };
  nameservers: string[];
  dnssecSigned: boolean | null;
  rdapSourceUrl: string;
  summary: string;
}

const RDAP_TIMEOUT_MS = 6_000;
const LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const HOSTNAME_RE = new RegExp(`^${LABEL}(?:\\.${LABEL})+$`);
const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa", ".lan", ".test", ".invalid", ".example", ".onion"];

// Common multi-label public suffixes (registries where the registrable domain has 3 labels)
const MULTI_LABEL_SUFFIXES = new Set([
  "co.uk", "org.uk", "me.uk", "ac.uk", "gov.uk", "ltd.uk", "plc.uk", "net.uk", "sch.uk",
  "com.au", "net.au", "org.au", "edu.au", "gov.au", "id.au",
  "co.nz", "org.nz", "net.nz", "govt.nz", "ac.nz",
  "co.jp", "or.jp", "ne.jp", "ac.jp", "go.jp",
  "co.kr", "or.kr", "ne.kr",
  "com.br", "net.br", "org.br", "gov.br",
  "com.cn", "net.cn", "org.cn", "gov.cn",
  "com.mx", "org.mx", "gob.mx",
  "co.in", "net.in", "org.in", "firm.in", "gen.in", "ind.in",
  "co.za", "org.za", "web.za",
  "com.sg", "com.hk", "com.tw", "com.tr", "com.ar", "com.co", "com.pl", "com.ua",
  "co.il", "org.il", "com.my", "com.ph", "com.vn", "com.pk", "com.ng", "com.eg", "com.sa",
]);

export function registrableDomain(host: string): string {
  const labels = host.split(".");
  if (labels.length <= 2) return host;
  const lastTwo = labels.slice(-2).join(".");
  if (MULTI_LABEL_SUFFIXES.has(lastTwo) && labels.length >= 3) {
    return labels.slice(-3).join(".");
  }
  return lastTwo;
}

export function normalizeRdapDomain(raw: unknown): { domain: string; inputHost: string } {
  let s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!s) throw new WhoisRdapInputError('Missing required parameter "domain" (e.g. "example.com")');
  if (s.length > 2048) throw new WhoisRdapInputError('Parameter "domain" is too long');

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    let u: URL;
    try {
      u = new URL(s);
    } catch {
      throw new WhoisRdapInputError(`Invalid URL: "${raw}"`);
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      throw new WhoisRdapInputError(`Unsupported URL scheme "${u.protocol}"`);
    }
    s = u.hostname.toLowerCase();
  } else {
    s = s.split(/[/?#]/)[0];
    if (s.includes("@")) s = s.split("@").pop() || "";
    if (!s.startsWith("[")) s = s.split(":")[0];
  }
  s = s.replace(/\.$/, "");

  if (s.startsWith("[") || s.includes(":")) {
    throw new WhoisRdapInputError("IP address literals are not supported; provide a domain name");
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(s) || /^(0x[0-9a-f]+|\d+)$/.test(s)) {
    throw new WhoisRdapInputError(`IP address literals are not supported; provide a domain name instead of "${s}"`);
  }
  if (s.startsWith("xn--") || s.includes(".xn--")) {
    // keep punycode as-is
  } else if (/[^a-z0-9.-]/.test(s)) {
    try {
      s = new URL(`https://${s}`).hostname.toLowerCase();
    } catch {
      throw new WhoisRdapInputError(`Invalid domain name: "${raw}"`);
    }
  }
  if (s === "localhost" || BLOCKED_SUFFIXES.some((suf) => s.endsWith(suf))) {
    throw new SsrfError(`Blocked internal/local hostname: "${s}"`);
  }
  if (!HOSTNAME_RE.test(s)) {
    throw new WhoisRdapInputError(`Invalid domain name: "${raw}"`);
  }
  const tld = s.split(".").pop() || "";
  if (/^\d+$/.test(tld)) {
    throw new WhoisRdapInputError(`Invalid top-level domain in "${raw}"`);
  }
  return { domain: registrableDomain(s), inputHost: s };
}

interface RdapEntity {
  roles?: string[];
  publicIds?: Array<{ type?: string; identifier?: string }>;
  vcardArray?: unknown;
  entities?: RdapEntity[];
}

interface RdapDomain {
  objectClassName?: string;
  handle?: string;
  ldhName?: string;
  unicodeName?: string;
  status?: string[];
  entities?: RdapEntity[];
  events?: Array<{ eventAction?: string; eventDate?: string }>;
  nameservers?: Array<{ ldhName?: string; unicodeName?: string }>;
  secureDNS?: { delegationSigned?: boolean };
}

function vcardFn(entity: RdapEntity): string | null {
  const v = entity.vcardArray;
  if (!Array.isArray(v) || !Array.isArray(v[1])) return null;
  for (const prop of v[1] as unknown[]) {
    if (Array.isArray(prop) && prop[0] === "fn") {
      const val = prop[3];
      if (typeof val === "string" && val.trim()) return val.trim();
      if (Array.isArray(val) && val.length) return val.map(String).join(" ").trim();
    }
  }
  return null;
}

function findRegistrar(entities: RdapEntity[] | undefined, depth = 0): RdapEntity | null {
  if (!Array.isArray(entities) || depth > 3) return null;
  for (const e of entities) {
    if (Array.isArray(e.roles) && e.roles.map((r) => String(r).toLowerCase()).includes("registrar")) return e;
  }
  for (const e of entities) {
    const nested = findRegistrar(e.entities, depth + 1);
    if (nested) return nested;
  }
  return null;
}

function daysBetween(from: number, to: number): number {
  return Math.floor((to - from) / 86_400_000);
}

export async function lookupDomainRdap(input: WhoisRdapInput): Promise<WhoisRdapResult> {
  const { domain, inputHost } = normalizeRdapDomain(input?.domain);
  const rdapSourceUrl = `https://rdap.org/domain/${encodeURIComponent(domain)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RDAP_TIMEOUT_MS);
  let status = 0;
  let data: RdapDomain | null = null;
  try {
    const res = await fetch(rdapSourceUrl, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        Accept: "application/rdap+json, application/json",
        "User-Agent": "x402-agent-utils/1.9.0 (+https://x402-agent-utils.quantmesh.workers.dev)",
      },
    });
    status = res.status;
    if (res.ok) {
      try {
        data = (await res.json()) as RdapDomain;
      } catch {
        throw new WhoisRdapUpstreamError("RDAP server returned a non-JSON response");
      }
    } else {
      await res.text().catch(() => "");
    }
  } catch (err) {
    if (err instanceof WhoisRdapUpstreamError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new WhoisRdapUpstreamError(`RDAP lookup timed out after ${RDAP_TIMEOUT_MS}ms`);
    }
    throw new WhoisRdapUpstreamError(`RDAP lookup failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    clearTimeout(timer);
  }

  if (status === 404) {
    return {
      domain,
      inputHost,
      registered: false,
      ldhName: null,
      handle: null,
      status: [],
      registrar: null,
      registrarIanaId: null,
      events: { registeredAt: null, lastChangedAt: null, expiresAt: null, daysUntilExpiry: null, domainAgeDays: null },
      nameservers: [],
      dnssecSigned: null,
      rdapSourceUrl,
      summary: `${domain} was not found in RDAP (likely unregistered or the TLD has no public RDAP service).`,
    };
  }
  if (status < 200 || status >= 300 || !data) {
    throw new WhoisRdapUpstreamError(`RDAP server returned HTTP ${status} for ${domain}`);
  }

  const eventMap = new Map<string, string>();
  for (const ev of data.events || []) {
    if (ev && typeof ev.eventAction === "string" && typeof ev.eventDate === "string") {
      eventMap.set(ev.eventAction.toLowerCase(), ev.eventDate);
    }
  }
  const registeredAt = eventMap.get("registration") ?? null;
  const lastChangedAt = eventMap.get("last changed") ?? eventMap.get("last update of rdap database") ?? null;
  const expiresAt = eventMap.get("expiration") ?? null;
  const now = Date.now();
  const expMs = expiresAt ? Date.parse(expiresAt) : NaN;
  const regMs = registeredAt ? Date.parse(registeredAt) : NaN;
  const daysUntilExpiry = Number.isFinite(expMs) ? daysBetween(now, expMs) : null;
  const domainAgeDays = Number.isFinite(regMs) ? daysBetween(regMs, now) : null;

  const registrarEntity = findRegistrar(data.entities);
  const registrar = registrarEntity ? vcardFn(registrarEntity) : null;
  const registrarIanaId =
    registrarEntity?.publicIds?.find((p) => /iana/i.test(p.type || ""))?.identifier ?? null;

  const nameservers = (data.nameservers || [])
    .map((n) => (n.ldhName || n.unicodeName || "").toLowerCase().replace(/\.$/, ""))
    .filter(Boolean);

  const dnssecSigned =
    data.secureDNS && typeof data.secureDNS.delegationSigned === "boolean"
      ? data.secureDNS.delegationSigned
      : null;

  const statuses = Array.isArray(data.status) ? data.status.map(String) : [];

  const parts = [
    `${domain} is registered`,
    registrar ? `via ${registrar}` : null,
    registeredAt ? `since ${registeredAt.slice(0, 10)}` : null,
    expiresAt ? `expires ${expiresAt.slice(0, 10)}${daysUntilExpiry !== null ? ` (${daysUntilExpiry} days)` : ""}` : null,
    dnssecSigned !== null ? `DNSSEC ${dnssecSigned ? "signed" : "unsigned"}` : null,
  ].filter(Boolean);
  const summary = `${parts.join(", ")}.`;

  return {
    domain,
    inputHost,
    registered: true,
    ldhName: typeof data.ldhName === "string" ? data.ldhName.toLowerCase() : null,
    handle: typeof data.handle === "string" ? data.handle : null,
    status: statuses,
    registrar,
    registrarIanaId,
    events: { registeredAt, lastChangedAt, expiresAt, daysUntilExpiry, domainAgeDays },
    nameservers,
    dnssecSigned,
    rdapSourceUrl,
    summary,
  };
}
