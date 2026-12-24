const DOH_ENDPOINT = "https://cloudflare-dns.com/dns-query";
const DOH_TIMEOUT_MS = 5_000;

const DEFAULT_DKIM_SELECTORS = [
  "default",
  "google",
  "selector1",
  "selector2",
  "k1",
  "s1",
  "s2",
  "dkim",
  "mail",
  "pm",
  "resend",
  "mandrill",
];

const DNS_TYPE_MAP: Record<string, number> = {
  A: 1,
  CNAME: 5,
  MX: 15,
  TXT: 16,
};

export class EmailAuthInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailAuthInputError";
  }
}

interface DohAnswer {
  name: string;
  type: number;
  TTL: number;
  data: string;
}

interface DohResponse {
  Status: number;
  Answer?: DohAnswer[];
}

function normalizeDomain(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    throw new EmailAuthInputError('Missing required parameter "domain"');
  }
  let host = trimmed;
  if (/^https?:\/\//i.test(host)) {
    try {
      host = new URL(host).hostname.toLowerCase();
    } catch {
      throw new EmailAuthInputError(`Invalid domain or URL: "${raw}"`);
    }
  } else {
    host = host.split("/")[0].split(":")[0];
  }
  host = host.replace(/\.$/, "");
  if (
    host.length > 253 ||
    !host.includes(".") ||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(host)
  ) {
    throw new EmailAuthInputError(`Invalid domain name: "${raw}"`);
  }
  return host;
}

function cleanTxtData(raw: string): string {
  // Cloudflare DoH TXT strings may be wrapped in quotes or split across quoted segments
  const parts = [...raw.matchAll(/"((?:\\.|[^"\\])*)"/g)].map((m) =>
    m[1].replace(/\\"/g, '"').replace(/\\\\/g, "\\")
  );
  if (parts.length > 0) return parts.join("");
  return raw.replace(/^"|"$/g, "");
}

async function queryDoh(name: string, type: "MX" | "TXT"): Promise<DohAnswer[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOH_TIMEOUT_MS);
  try {
    const url = `${DOH_ENDPOINT}?name=${encodeURIComponent(name)}&type=${type}`;
    const res = await fetch(url, {
      headers: { Accept: "application/dns-json" },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as DohResponse;
    if (data.Status !== 0 || !Array.isArray(data.Answer)) return [];
    const expectedType = DNS_TYPE_MAP[type];
    return data.Answer.filter((a) => a.type === expectedType || (type === "TXT" && a.type === 5));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function detectEmailProvider(mxHosts: string[], nullMx: boolean): string {
  if (nullMx) return "None (Null MX — domain does not accept email)";
  if (mxHosts.length === 0) return "None";
  const joined = mxHosts.join(" ").toLowerCase();
  if (joined.includes("google.com") || joined.includes("googlemail.com")) return "Google Workspace";
  if (joined.includes("protection.outlook.com") || joined.includes("mail.eo.outlook.com")) return "Microsoft 365";
  if (joined.includes("protonmail.ch") || joined.includes("proton.me")) return "Proton Mail";
  if (joined.includes("messagingengine.com")) return "Fastmail";
  if (joined.includes("zoho.")) return "Zoho Mail";
  if (joined.includes("mx.cloudflare.net")) return "Cloudflare Email Routing";
  if (joined.includes("mimecast.com")) return "Mimecast";
  if (joined.includes("pphosted.com")) return "Proofpoint";
  if (joined.includes("amazonses.com")) return "Amazon SES";
  if (joined.includes("mail.icloud.com")) return "iCloud Mail";
  if (joined.includes("mailgun.org")) return "Mailgun";
  if (joined.includes("improvmx.com")) return "ImprovMX";
  return "Custom / Self-hosted";
}

function countDirectSpfLookups(record: string): {
  lookups: number;
  includes: string[];
  redirect: string | null;
  hasPtr: boolean;
  allPolicy: "hardfail" | "softfail" | "neutral" | "pass" | "none";
} {
  const tokens = record.trim().split(/\s+/).slice(1); // skip v=spf1
  let lookups = 0;
  const includes: string[] = [];
  let redirect: string | null = null;
  let hasPtr = false;
  let allPolicy: "hardfail" | "softfail" | "neutral" | "pass" | "none" = "none";

  for (const tok of tokens) {
    const lower = tok.toLowerCase();
    if (lower === "-all") {
      allPolicy = "hardfail";
    } else if (lower === "~all") {
      allPolicy = "softfail";
    } else if (lower === "?all") {
      allPolicy = "neutral";
    } else if (lower === "+all" || lower === "all") {
      allPolicy = "pass";
    } else if (/^[+~?-]?include:(.+)$/.test(lower)) {
      lookups++;
      const target = lower.replace(/^[+~?-]?include:/, "");
      if (target) includes.push(target);
    } else if (/^redirect=(.+)$/.test(lower)) {
      lookups++;
      redirect = lower.replace(/^redirect=/, "");
    } else if (/^[+~?-]?(?:a|mx|exists)(?:[:/].*)?$/.test(lower)) {
      lookups++;
    } else if (/^[+~?-]?ptr(?:[:/].*)?$/.test(lower)) {
      lookups++;
      hasPtr = true;
    }
  }

  return { lookups, includes, redirect, hasPtr, allPolicy };
}

function parseDmarcRecord(record: string) {
  const tags: Record<string, string> = {};
  for (const part of record.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim().toLowerCase();
    const v = trimmed.slice(eq + 1).trim();
    if (k) tags[k] = v;
  }
  const policy = (tags.p || "none").toLowerCase();
  const subdomainPolicy = (tags.sp || policy).toLowerCase();
  const pct = tags.pct !== undefined && /^\d+$/.test(tags.pct) ? Math.min(100, Number(tags.pct)) : 100;
  const rua = tags.rua ? tags.rua.split(",").map((s) => s.trim()).filter(Boolean) : [];
  const ruf = tags.ruf ? tags.ruf.split(",").map((s) => s.trim()).filter(Boolean) : [];
  const adkim = (tags.adkim || "r").toLowerCase();
  const aspf = (tags.aspf || "r").toLowerCase();

  let enforcement: "enforced" | "partial" | "monitoring" = "monitoring";
  if ((policy === "reject" || policy === "quarantine") && pct >= 50) {
    enforcement = "enforced";
  } else if (policy === "reject" || policy === "quarantine") {
    enforcement = "partial";
  }

  return {
    record,
    policy,
    subdomainPolicy,
    pct,
    rua,
    ruf,
    adkim,
    aspf,
    enforcement,
  };
}

export interface EmailAuthInput {
  domain: string;
  selectors?: string[];
}

export async function auditEmailAuth(input: EmailAuthInput) {
  const domain = normalizeDomain(input.domain);

  const customSelectors = (input.selectors || [])
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[a-z0-9._-]{1,63}$/.test(s))
    .slice(0, 6);

  const allSelectors = [...new Set([...customSelectors, ...DEFAULT_DKIM_SELECTORS])].slice(0, 16);

  const [mxAns, txtAns, dmarcAns, bimiAns, mtaStsAns, tlsRptAns, ...dkimResults] = await Promise.all([
    queryDoh(domain, "MX"),
    queryDoh(domain, "TXT"),
    queryDoh(`_dmarc.${domain}`, "TXT"),
    queryDoh(`default._bimi.${domain}`, "TXT"),
    queryDoh(`_mta-sts.${domain}`, "TXT"),
    queryDoh(`_smtp._tls.${domain}`, "TXT"),
    ...allSelectors.map((sel) => queryDoh(`${sel}._domainkey.${domain}`, "TXT")),
  ]);

  // 1. MX
  const mxRecords = mxAns
    .filter((a) => a.type === 15)
    .map((a) => {
      const [prioStr, ...rest] = a.data.trim().split(/\s+/);
      const priority = Number(prioStr) || 0;
      const host = rest.join(" ").replace(/\.$/, "") || ".";
      return { priority, host };
    })
    .sort((a, b) => a.priority - b.priority);

  const nullMx = mxRecords.length === 1 && mxRecords[0].priority === 0 && mxRecords[0].host === ".";
  const provider = detectEmailProvider(
    mxRecords.map((m) => m.host),
    nullMx
  );

  // 2. SPF
  const rootTxts = txtAns.filter((a) => a.type === 16).map((a) => cleanTxtData(a.data));
  const spfRecords = rootTxts.filter((t) => /^v=spf1(?:\s|$)/i.test(t));
  const spfPrimary = spfRecords[0] || null;
  let spfInfo: {
    present: boolean;
    record: string | null;
    multipleRecords: boolean;
    allPolicy: "hardfail" | "softfail" | "neutral" | "pass" | "none";
    directLookups: number;
    estimatedTotalLookups: number;
    exceedsLookupLimit: boolean;
    hasDeprecatedPtr: boolean;
    includes: string[];
  } = {
    present: false,
    record: null,
    multipleRecords: false,
    allPolicy: "none",
    directLookups: 0,
    estimatedTotalLookups: 0,
    exceedsLookupLimit: false,
    hasDeprecatedPtr: false,
    includes: [],
  };

  if (spfPrimary) {
    const parsed = countDirectSpfLookups(spfPrimary);
    let nestedLookups = 0;
    const targets = [...parsed.includes, ...(parsed.redirect ? [parsed.redirect] : [])].slice(0, 5);
    if (targets.length > 0) {
      const nestedAns = await Promise.all(targets.map((t) => queryDoh(t, "TXT")));
      for (const ans of nestedAns) {
        const subSpf = ans
          .filter((a) => a.type === 16)
          .map((a) => cleanTxtData(a.data))
          .find((t) => /^v=spf1(?:\s|$)/i.test(t));
        if (subSpf) {
          nestedLookups += countDirectSpfLookups(subSpf).lookups;
        }
      }
    }
    const estimatedTotalLookups = parsed.lookups + nestedLookups;
    spfInfo = {
      present: true,
      record: spfPrimary,
      multipleRecords: spfRecords.length > 1,
      allPolicy: parsed.allPolicy,
      directLookups: parsed.lookups,
      estimatedTotalLookups,
      exceedsLookupLimit: estimatedTotalLookups > 10,
      hasDeprecatedPtr: parsed.hasPtr,
      includes: parsed.includes,
    };
  }

  // 3. DMARC
  const dmarcTxts = dmarcAns
    .filter((a) => a.type === 16)
    .map((a) => cleanTxtData(a.data))
    .filter((t) => /^v=DMARC1\b/i.test(t));
  const dmarcPrimary = dmarcTxts[0] || null;
  const dmarcParsed = dmarcPrimary ? parseDmarcRecord(dmarcPrimary) : null;

  // 4. DKIM
  const foundSelectors: {
    selector: string;
    keyType: string;
    revoked: boolean;
    cnameTarget: string | null;
    recordPreview: string;
  }[] = [];

  for (let i = 0; i < allSelectors.length; i++) {
    const sel = allSelectors[i];
    const ans = dkimResults[i];
    if (!ans || ans.length === 0) continue;
    const cname = ans.find((a) => a.type === 5)?.data.replace(/\.$/, "") || null;
    const dkimTxt = ans
      .filter((a) => a.type === 16)
      .map((a) => cleanTxtData(a.data))
      .find((t) => /v=DKIM1|p=/i.test(t));
    if (dkimTxt) {
      const kMatch = dkimTxt.match(/\bk=([a-z0-9]+)/i);
      const pMatch = dkimTxt.match(/\bp=([^;\s]*)/i);
      const keyType = kMatch ? kMatch[1].toLowerCase() : "rsa";
      const revoked = pMatch !== null && pMatch[1].trim() === "";
      foundSelectors.push({
        selector: sel,
        keyType,
        revoked,
        cnameTarget: cname,
        recordPreview: dkimTxt.length > 100 ? dkimTxt.slice(0, 100) + "..." : dkimTxt,
      });
    } else if (cname) {
      foundSelectors.push({
        selector: sel,
        keyType: "delegated",
        revoked: false,
        cnameTarget: cname,
        recordPreview: `CNAME -> ${cname}`,
      });
    }
  }

  // 5. BIMI, MTA-STS, TLS-RPT
  const bimiRecord =
    bimiAns
      .filter((a) => a.type === 16)
      .map((a) => cleanTxtData(a.data))
      .find((t) => /^v=BIMI1\b/i.test(t)) || null;

  const mtaStsRecord =
    mtaStsAns
      .filter((a) => a.type === 16)
      .map((a) => cleanTxtData(a.data))
      .find((t) => /^v=STSv1\b/i.test(t)) || null;

  const tlsRptRecord =
    tlsRptAns
      .filter((a) => a.type === 16)
      .map((a) => cleanTxtData(a.data))
      .find((t) => /^v=TLSRPTv1\b/i.test(t)) || null;

  // 6. Scoring & Recommendations
  let score = 0;
  const issues: string[] = [];
  const recommendations: string[] = [];

  if (mxRecords.length > 0) {
    score += 15;
  } else {
    issues.push("No MX records found");
    recommendations.push("Publish MX records if this domain receives email, or a Null MX (0 .) if it does not.");
  }

  if (spfInfo.present) {
    score += 20;
    if (spfInfo.multipleRecords) {
      score -= 10;
      issues.push("Multiple SPF records found (RFC 7208 PermError)");
      recommendations.push("Merge multiple v=spf1 TXT records into a single record.");
    }
    if (spfInfo.allPolicy === "hardfail") {
      score += 5;
    } else if (spfInfo.allPolicy === "softfail") {
      score += 3;
    } else if (spfInfo.allPolicy === "pass") {
      score -= 15;
      issues.push("SPF uses +all which authorizes every IP on the internet to spoof this domain");
      recommendations.push("Replace +all with ~all or -all immediately.");
    } else {
      issues.push(`SPF all-mechanism is "${spfInfo.allPolicy}" instead of -all or ~all`);
      recommendations.push("End your SPF record with -all (strict) or ~all (softfail).");
    }
    if (spfInfo.exceedsLookupLimit) {
      score -= 10;
      issues.push(`SPF exceeds RFC 7208 10-DNS-lookup limit (estimated ${spfInfo.estimatedTotalLookups})`);
      recommendations.push("Flatten or prune SPF include: mechanisms to stay within 10 DNS lookups.");
    }
    if (spfInfo.hasDeprecatedPtr) {
      score -= 3;
      issues.push("SPF uses deprecated ptr mechanism");
      recommendations.push("Remove the deprecated ptr mechanism from your SPF record.");
    }
  } else {
    issues.push("Missing SPF record");
    recommendations.push('Publish a TXT SPF record (e.g. "v=spf1 -all" for non-sending domains or authorize your mail senders).');
  }

  if (dmarcParsed) {
    score += 25;
    if (dmarcTxts.length > 1) {
      score -= 10;
      issues.push("Multiple DMARC records found at _dmarc." + domain);
      recommendations.push("Keep only a single v=DMARC1 TXT record at _dmarc." + domain + ".");
    }
    if (dmarcParsed.policy === "reject") {
      score += 10;
    } else if (dmarcParsed.policy === "quarantine") {
      score += 6;
    } else {
      issues.push("DMARC policy is p=none (monitoring only, does not block spoofing)");
      recommendations.push("Advance DMARC policy from p=none to p=quarantine and then p=reject once reports are clean.");
    }
    if (dmarcParsed.rua.length > 0) {
      score += 2;
    } else {
      recommendations.push("Add a rua=mailto:... tag to DMARC to receive aggregate authentication reports.");
    }
  } else {
    issues.push("Missing DMARC record");
    recommendations.push(`Publish a DMARC TXT record at _dmarc.${domain} (start with "v=DMARC1; p=none; rua=mailto:dmarc@${domain}" then enforce).`);
  }

  const activeDkim = foundSelectors.filter((s) => !s.revoked);
  if (activeDkim.length > 0) {
    score += 15;
  } else if (!nullMx) {
    issues.push("No active DKIM selector detected among common selectors");
    recommendations.push("Configure DKIM signing with your mail provider (or pass custom selectors if using a non-standard selector name).");
  } else {
    score += 10; // Null MX domain doesn't need DKIM
  }

  if (mtaStsRecord) score += 5;
  else if (!nullMx) recommendations.push(`Add MTA-STS (_mta-sts.${domain}) to enforce TLS for inbound mail.`);

  if (tlsRptRecord) score += 3;
  if (bimiRecord) score += 2;

  score = Math.max(0, Math.min(100, score));

  const grade =
    score >= 95 ? "A+" : score >= 85 ? "A" : score >= 70 ? "B" : score >= 55 ? "C" : score >= 40 ? "D" : "F";

  let spoofingRisk: "low" | "medium" | "high" | "critical";
  if ((!spfInfo.present && !dmarcParsed) || spfInfo.allPolicy === "pass") {
    spoofingRisk = "critical";
  } else if (!dmarcParsed) {
    spoofingRisk = "high";
  } else if (dmarcParsed.enforcement === "enforced" && (spfInfo.allPolicy === "hardfail" || spfInfo.allPolicy === "softfail")) {
    spoofingRisk = "low";
  } else {
    spoofingRisk = "medium";
  }

  return {
    domain,
    score,
    grade,
    spoofingRisk,
    mx: {
      present: mxRecords.length > 0,
      nullMx,
      provider,
      records: mxRecords,
    },
    spf: spfInfo,
    dmarc: dmarcParsed
      ? {
          present: true,
          multipleRecords: dmarcTxts.length > 1,
          ...dmarcParsed,
        }
      : {
          present: false,
          multipleRecords: false,
          record: null,
          policy: null,
          subdomainPolicy: null,
          pct: null,
          rua: [],
          ruf: [],
          adkim: null,
          aspf: null,
          enforcement: "missing" as const,
        },
    dkim: {
      detected: activeDkim.length > 0,
      checkedSelectors: allSelectors,
      foundSelectors,
    },
    mtaSts: {
      present: Boolean(mtaStsRecord),
      record: mtaStsRecord,
    },
    tlsRpt: {
      present: Boolean(tlsRptRecord),
      record: tlsRptRecord,
    },
    bimi: {
      present: Boolean(bimiRecord),
      record: bimiRecord,
    },
    issues,
    recommendations,
    auditedAt: new Date().toISOString(),
  };
}
