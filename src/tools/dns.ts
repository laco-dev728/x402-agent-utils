export type DnsRecordType = "A" | "AAAA" | "MX" | "TXT" | "CNAME" | "NS";

export const ALLOWED_DNS_TYPES: readonly DnsRecordType[] = [
  "A",
  "AAAA",
  "MX",
  "TXT",
  "CNAME",
  "NS",
];

const DOH_ENDPOINT = "https://cloudflare-dns.com/dns-query";

export interface DohAnswer {
  name: string;
  type: number;
  TTL: number;
  data: string;
}

interface DohResponse {
  Status: number;
  Answer?: DohAnswer[];
}

export function normalizeDomain(input: string): string {
  const trimmed = input.trim().toLowerCase().replace(/\.$/, "");
  // Strip protocol/path if user passed a URL
  const cleaned = trimmed
    .replace(/^https?:\/\//, "")
    .split("/")[0]
    .split(":")[0];

  if (
    !cleaned ||
    cleaned.length > 253 ||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
      cleaned
    )
  ) {
    throw new Error(`Invalid domain name: "${input}"`);
  }
  return cleaned;
}

export async function queryDoh(
  domain: string,
  type: DnsRecordType
): Promise<DohAnswer[]> {
  const url = `${DOH_ENDPOINT}?name=${encodeURIComponent(domain)}&type=${encodeURIComponent(type)}`;
  const res = await fetch(url, {
    headers: { Accept: "application/dns-json" },
  });
  if (!res.ok) {
    throw new Error(`DoH query failed for ${domain} (${type}): HTTP ${res.status}`);
  }
  const data = (await res.json()) as DohResponse;
  return data.Answer ?? [];
}

export async function dnsLookup(
  rawDomain: string,
  requestedTypes?: string[],
  checkEmailAuth = true
) {
  const domain = normalizeDomain(rawDomain);
  const types: DnsRecordType[] =
    requestedTypes && requestedTypes.length > 0
      ? requestedTypes
          .map((t) => t.trim().toUpperCase())
          .filter((t): t is DnsRecordType =>
            (ALLOWED_DNS_TYPES as readonly string[]).includes(t)
          )
      : ["A", "AAAA", "MX", "TXT", "NS"];

  if (types.length === 0) {
    throw new Error(
      `No valid DNS record types provided. Allowed: ${ALLOWED_DNS_TYPES.join(", ")}`
    );
  }

  const queries = await Promise.all(
    types.map(async (type) => {
      const answers = await queryDoh(domain, type);
      return [
        type,
        answers.map((a) => ({
          name: a.name,
          ttl: a.TTL,
          data: a.data.replace(/^"|"$/g, ""),
        })),
      ] as const;
    })
  );

  const records: Record<string, { name: string; ttl: number; data: string }[]> =
    Object.fromEntries(queries);

  let emailAuth:
    | {
        spf: { found: boolean; record: string | null };
        dmarc: { found: boolean; record: string | null; policy: string | null };
      }
    | undefined;

  if (checkEmailAuth) {
    const txtValues =
      records.TXT?.map((r) => r.data) ??
      (await queryDoh(domain, "TXT")).map((a) => a.data.replace(/^"|"$/g, ""));

    const spfRecord =
      txtValues.find((v) => v.toLowerCase().startsWith("v=spf1")) ?? null;

    const dmarcAnswers = await queryDoh(`_dmarc.${domain}`, "TXT");
    const dmarcRecord =
      dmarcAnswers
        .map((a) => a.data.replace(/^"|"$/g, ""))
        .find((v) => v.toLowerCase().startsWith("v=dmarc1")) ?? null;

    const policyMatch = dmarcRecord?.match(/\bp=(none|quarantine|reject)\b/i);

    emailAuth = {
      spf: { found: Boolean(spfRecord), record: spfRecord },
      dmarc: {
        found: Boolean(dmarcRecord),
        record: dmarcRecord,
        policy: policyMatch ? policyMatch[1].toLowerCase() : null,
      },
    };
  }

  return {
    domain,
    records,
    ...(emailAuth ? { emailAuth } : {}),
  };
}
