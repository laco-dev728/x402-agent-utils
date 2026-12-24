export class DomainIntelInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DomainIntelInputError";
  }
}

export interface DomainIntelResult {
  domain: string;
  tld: string;
  dns: {
    a: string[];
    aaaa: string[];
    ns: string[];
    mx: string[];
    txt: string[];
    dnssecValidated: boolean;
  };
  emailAuth: {
    hasSpf: boolean;
    spfRecord: string | null;
    hasDmarc: boolean;
    dmarcPolicy: string | null;
    score: number;
  };
  rdapAvailable: boolean;
  rdap: {
    registrar: string | null;
    createdAt: string | null;
    updatedAt: string | null;
    expiresAt: string | null;
    ageDays: number | null;
    daysUntilExpiry: number | null;
    statuses: string[];
  };
  riskFlags: string[];
}

const HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function normalizeDomain(raw: string): string {
  let s = raw.trim().toLowerCase();
  if (!s) throw new DomainIntelInputError('Missing required parameter "domain"');
  if (s.includes("://")) {
    try {
      s = new URL(s).hostname.toLowerCase();
    } catch {
      throw new DomainIntelInputError("Invalid domain or URL");
    }
  } else {
    s = s.split("/")[0].split(":")[0];
  }
  s = s.replace(/\.$/, "");
  if (!HOSTNAME_RE.test(s)) {
    throw new DomainIntelInputError(`Invalid domain name: "${raw}"`);
  }
  return s;
}

function getRdapUrl(domain: string, tld: string): string | null {
  switch (tld) {
    case "com":
      return `https://rdap.verisign.com/com/v1/domain/${domain}`;
    case "net":
      return `https://rdap.verisign.com/net/v1/domain/${domain}`;
    case "org":
      return `https://rdap.publicinterestregistry.org/rdap/domain/${domain}`;
    case "dev":
    case "app":
    case "page":
    case "new":
    case "how":
    case "foo":
      return `https://pubapi.registry.google/rdap/domain/${domain}`;
    case "io":
    case "info":
    case "pro":
    case "live":
    case "studio":
    case "digital":
      return `https://rdap.identitydigital.services/rdap/domain/${domain}`;
    case "xyz":
    case "lol":
      return `https://rdap.centralnic.com/${tld}/domain/${domain}`;
    case "uk":
      return `https://rdap.nominet.uk/uk/domain/${domain}`;
    case "eu":
      return `https://rdap.eurid.eu/domain/${domain}`;
    case "ca":
      return `https://rdap.ca.fury.ca/rdap/domain/${domain}`;
    default:
      return null;
  }
}

interface DohResponse {
  AD?: boolean;
  Answer?: Array<{ type: number; data: string }>;
}

async function queryDoh(name: string, type: string): Promise<DohResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`,
      { headers: { Accept: "application/dns-json" }, signal: controller.signal }
    );
    if (!res.ok) return {};
    return (await res.json()) as DohResponse;
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

interface RdapResponse {
  status?: string[];
  events?: Array<{ eventAction?: string; eventDate?: string }>;
  entities?: Array<{
    roles?: string[];
    vcardArray?: [string, Array<[string, Record<string, unknown>, string, string]>];
  }>;
}

async function fetchRdap(domain: string, tld: string): Promise<RdapResponse | null> {
  const url = getRdapUrl(domain, tld);
  if (!url) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/rdap+json, application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as RdapResponse;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractRegistrar(rdap: RdapResponse): string | null {
  for (const entity of rdap.entities || []) {
    if (entity.roles?.includes("registrar") && Array.isArray(entity.vcardArray?.[1])) {
      for (const prop of entity.vcardArray[1]) {
        if (prop[0] === "fn" && typeof prop[3] === "string" && prop[3].trim()) {
          return prop[3].trim();
        }
      }
    }
  }
  return null;
}

export async function inspectDomainIntel(input: { domain: string }): Promise<DomainIntelResult> {
  const domain = normalizeDomain(input.domain);
  const parts = domain.split(".");
  const tld = parts[parts.length - 1];

  const [aRes, aaaaRes, nsRes, mxRes, txtRes, dmarcRes, rdapData] = await Promise.all([
    queryDoh(domain, "A"),
    queryDoh(domain, "AAAA"),
    queryDoh(domain, "NS"),
    queryDoh(domain, "MX"),
    queryDoh(domain, "TXT"),
    queryDoh(`_dmarc.${domain}`, "TXT"),
    fetchRdap(domain, tld),
  ]);

  const a = (aRes.Answer || []).filter((r) => r.type === 1).map((r) => r.data);
  const aaaa = (aaaaRes.Answer || []).filter((r) => r.type === 28).map((r) => r.data);
  const ns = (nsRes.Answer || []).filter((r) => r.type === 2).map((r) => r.data.replace(/\.$/, ""));
  const mx = (mxRes.Answer || []).filter((r) => r.type === 15).map((r) => r.data);
  const txt = (txtRes.Answer || [])
    .filter((r) => r.type === 16)
    .map((r) => r.data.replace(/^"|"$/g, ""));
  const dmarcTxt = (dmarcRes.Answer || [])
    .filter((r) => r.type === 16)
    .map((r) => r.data.replace(/^"|"$/g, ""));

  const dnssecValidated = Boolean(aRes.AD || nsRes.AD);

  const spfRecord = txt.find((t) => t.toLowerCase().startsWith("v=spf1")) || null;
  const dmarcRecord = dmarcTxt.find((t) => t.toLowerCase().startsWith("v=dmarc1")) || null;
  const dmarcPolicy = dmarcRecord?.match(/\bp=(none|quarantine|reject)\b/i)?.[1]?.toLowerCase() || null;

  let emailScore = 0;
  if (spfRecord) {
    emailScore += 40;
    if (spfRecord.includes("-all")) emailScore += 10;
    else if (spfRecord.includes("~all")) emailScore += 5;
  }
  if (dmarcRecord) {
    emailScore += 30;
    if (dmarcPolicy === "reject") emailScore += 20;
    else if (dmarcPolicy === "quarantine") emailScore += 15;
    else if (dmarcPolicy === "none") emailScore += 5;
  }

  let createdAt: string | null = null;
  let updatedAt: string | null = null;
  let expiresAt: string | null = null;
  let ageDays: number | null = null;
  let daysUntilExpiry: number | null = null;
  let registrar: string | null = null;
  let statuses: string[] = [];

  const rdapAvailable = Boolean(rdapData);
  if (rdapData) {
    for (const ev of rdapData.events || []) {
      const action = (ev.eventAction || "").toLowerCase();
      if (action === "registration" && ev.eventDate) createdAt = ev.eventDate;
      if ((action === "last changed" || action === "last update of rdap database") && ev.eventDate && !updatedAt) {
        updatedAt = ev.eventDate;
      }
      if (action === "expiration" && ev.eventDate) expiresAt = ev.eventDate;
    }
    const nowMs = Date.now();
    if (createdAt) {
      const ms = Date.parse(createdAt);
      if (Number.isFinite(ms)) ageDays = Math.max(0, Math.floor((nowMs - ms) / 86_400_000));
    }
    if (expiresAt) {
      const ms = Date.parse(expiresAt);
      if (Number.isFinite(ms)) daysUntilExpiry = Math.floor((ms - nowMs) / 86_400_000);
    }
    registrar = extractRegistrar(rdapData);
    statuses = Array.isArray(rdapData.status) ? rdapData.status : [];
  }

  const riskFlags: string[] = [];
  if (a.length === 0 && aaaa.length === 0) riskFlags.push("no_a_or_aaaa_records");
  if (!spfRecord) riskFlags.push("missing_spf");
  if (!dmarcRecord) riskFlags.push("missing_dmarc");
  else if (dmarcPolicy === "none") riskFlags.push("dmarc_policy_none");
  if (!dnssecValidated) riskFlags.push("no_dnssec");
  if (ageDays !== null && ageDays < 30) riskFlags.push("newly_registered_domain");
  if (daysUntilExpiry !== null && daysUntilExpiry < 30) riskFlags.push("expiring_soon");

  return {
    domain,
    tld,
    dns: { a, aaaa, ns, mx, txt, dnssecValidated },
    emailAuth: {
      hasSpf: Boolean(spfRecord),
      spfRecord,
      hasDmarc: Boolean(dmarcRecord),
      dmarcPolicy,
      score: emailScore,
    },
    rdapAvailable,
    rdap: {
      registrar,
      createdAt,
      updatedAt,
      expiresAt,
      ageDays,
      daysUntilExpiry,
      statuses,
    },
    riskFlags,
  };
}
