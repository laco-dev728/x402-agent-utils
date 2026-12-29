export class DependencyVulnsInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DependencyVulnsInputError";
  }
}

export const OSV_ECOSYSTEMS = [
  "npm", "PyPI", "Go", "crates.io", "Maven", "RubyGems", "NuGet", "Packagist", "Pub", "Hex",
] as const;

interface Dep {
  name: string;
  version: string;
  ecosystem: string;
}

type Obj = Record<string, any>;

const MAX_PACKAGES = 20;
const MAX_DETAILS = 8;
const MAX_IDS_PER_PACKAGE = 50;

function obj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function ecosystem(v: unknown): string {
  if (v === undefined) return "npm";
  if (typeof v === "string") {
    const found = OSV_ECOSYSTEMS.find((e) => e.toLowerCase() === v.trim().toLowerCase());
    if (found) return found;
  }
  throw new DependencyVulnsInputError('Unsupported "ecosystem". Use one of: ' + OSV_ECOSYSTEMS.join(", "));
}

function parseDep(v: unknown, defaultEco: unknown): Dep {
  let name: unknown;
  let version: unknown;
  let eco = defaultEco;
  if (typeof v === "string") {
    const s = v.trim();
    const at = s.lastIndexOf("@");
    if (at <= 0) {
      throw new DependencyVulnsInputError('Each package must specify an exact version as "name@version", e.g. "lodash@4.17.20".');
    }
    name = s.slice(0, at);
    version = s.slice(at + 1);
  } else if (obj(v)) {
    name = v.name;
    version = v.version;
    if (v.ecosystem !== undefined) eco = v.ecosystem;
  } else {
    throw new DependencyVulnsInputError('Each package must be a "name@version" string or an object {name, version, ecosystem}.');
  }
  if (typeof name !== "string" || !/^[A-Za-z0-9@][A-Za-z0-9._:/@+-]{0,199}$/.test(name.trim())) {
    throw new DependencyVulnsInputError("Invalid package name.");
  }
  if (typeof version !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:+-]{0,99}$/.test(version.trim())) {
    throw new DependencyVulnsInputError('An exact package version is required (version ranges are not supported).');
  }
  return { name: name.trim(), version: version.trim(), ecosystem: ecosystem(eco) };
}

async function readLimited(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) throw new Error("Upstream returned an empty response");
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error("Upstream response exceeded size limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

async function osv(path: string, body?: unknown): Promise<Obj> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), path === "/querybatch" ? 8000 : 5000);
  try {
    const res = await fetch("https://api.osv.dev/v1" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Accept: "application/json",
        "User-Agent": "x402-agent-utils/2.1.0",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error("OSV.dev returned HTTP " + res.status);
    const data = JSON.parse(await readLimited(res, 1_000_000)) as unknown;
    if (!obj(data)) throw new Error("OSV.dev returned invalid data");
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function samePackage(a: string, b: string, eco: string): boolean {
  if (eco === "PyPI") {
    const n = (s: string) => s.toLowerCase().replace(/[-_.]+/g, "-");
    return n(a) === n(b);
  }
  if (eco === "npm" || eco === "NuGet" || eco === "Packagist") return a.toLowerCase() === b.toLowerCase();
  return a === b;
}

function numeric(v: string): number[] | null {
  const s = v.replace(/^v/, "");
  if (!/^\d+(\.\d+)*$/.test(s)) return null;
  return s.split(".").map(Number);
}

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

function summarize(dep: Dep, id: string, data: Obj | undefined) {
  const base = { id, url: "https://osv.dev/vulnerability/" + encodeURIComponent(id) };
  if (!data) return { ...base, detailsAvailable: false as const };
  const fixed = new Set<string>();
  const affected = Array.isArray(data.affected) ? data.affected : [];
  for (const a of affected) {
    if (!obj(a) || !obj(a.package)) continue;
    if (typeof a.package.name !== "string" || !samePackage(a.package.name, dep.name, dep.ecosystem)) continue;
    if (typeof a.package.ecosystem === "string" && a.package.ecosystem.split(":")[0] !== dep.ecosystem) continue;
    for (const range of Array.isArray(a.ranges) ? a.ranges : []) {
      for (const ev of Array.isArray(range?.events) ? range.events : []) {
        if (typeof ev?.fixed === "string" && fixed.size < 20) fixed.add(ev.fixed);
      }
    }
  }
  const fixedVersions = [...fixed];
  const current = numeric(dep.version);
  let suggestedFix: string | null = null;
  if (current) {
    let best: number[] | null = null;
    for (const f of fixedVersions) {
      const n = numeric(f);
      if (n && compare(n, current) > 0 && (!best || compare(n, best) < 0)) {
        best = n;
        suggestedFix = f;
      }
    }
  }
  const dbSev = obj(data.database_specific) && typeof data.database_specific.severity === "string"
    ? data.database_specific.severity.toUpperCase()
    : null;
  return {
    ...base,
    detailsAvailable: true as const,
    summary: String(data.summary || data.details || "").slice(0, 400),
    aliases: (Array.isArray(data.aliases) ? data.aliases : []).filter((x: unknown) => typeof x === "string").slice(0, 10),
    severity: dbSev,
    severityScores: (Array.isArray(data.severity) ? data.severity : [])
      .filter((s: unknown) => obj(s))
      .slice(0, 3)
      .map((s: Obj) => ({ type: String(s.type ?? ""), score: String(s.score ?? "") })),
    malware: id.startsWith("MAL-"),
    published: typeof data.published === "string" ? data.published : null,
    fixedVersions,
    suggestedFix,
    withdrawn: typeof data.withdrawn === "string",
  };
}

export async function scanDependencyVulns(input: Record<string, unknown>) {
  const hasSingle = input.package !== undefined;
  const hasBatch = input.packages !== undefined;
  if (hasSingle === hasBatch) {
    throw new DependencyVulnsInputError('Provide either "package" with "version", or "packages" (up to 20 exact versions).');
  }
  let list: unknown[];
  if (hasSingle) {
    list = [{ name: input.package, version: input.version }];
  } else if (Array.isArray(input.packages)) {
    list = input.packages;
  } else if (typeof input.packages === "string") {
    if (input.packages.length > 7000) throw new DependencyVulnsInputError('"packages" is too long.');
    list = input.packages.split(",").map((s) => s.trim());
  } else {
    throw new DependencyVulnsInputError('"packages" must be an array or a comma-separated list of name@version entries.');
  }
  if (list.length === 0 || list.length > MAX_PACKAGES) {
    throw new DependencyVulnsInputError("Provide between 1 and 20 packages.");
  }
  const defaultEco = ecosystem(input.ecosystem);
  const unique = new Map<string, Dep>();
  for (const item of list) {
    const d = parseDep(item, defaultEco);
    unique.set(JSON.stringify([d.ecosystem, d.name, d.version]), d);
  }
  const deps = [...unique.values()];
  const data = await osv("/querybatch", {
    queries: deps.map((d) => ({ package: { name: d.name, ecosystem: d.ecosystem }, version: d.version })),
  });
  if (!Array.isArray(data.results) || data.results.length !== deps.length) {
    throw new Error("OSV.dev returned an incomplete batch response");
  }
  const results = data.results.map((r: unknown) => {
    if (!obj(r)) throw new Error("OSV.dev returned an invalid batch result");
    const ids: string[] = [];
    for (const v of Array.isArray(r.vulns) ? r.vulns : []) {
      if (obj(v) && typeof v.id === "string" && /^[A-Za-z0-9._:-]{1,120}$/.test(v.id) && !ids.includes(v.id)) {
        ids.push(v.id);
      }
    }
    ids.sort((a, b) => Number(b.startsWith("MAL-")) - Number(a.startsWith("MAL-")));
    return { ids, more: typeof r.next_page_token === "string" && r.next_page_token.length > 0 };
  });

  // Fetch details round-robin so every affected package can receive detail.
  const detailIds: string[] = [];
  const maxLen = Math.max(0, ...results.map((r: { ids: string[] }) => Math.min(r.ids.length, MAX_DETAILS)));
  for (let i = 0; i < maxLen && detailIds.length < MAX_DETAILS; i++) {
    for (const r of results) {
      const id = r.ids[i] as string | undefined;
      if (id && !detailIds.includes(id)) detailIds.push(id);
      if (detailIds.length >= MAX_DETAILS) break;
    }
  }
  const details = new Map<string, Obj>();
  await Promise.all(detailIds.map(async (id) => {
    try {
      details.set(id, await osv("/vulns/" + encodeURIComponent(id)));
    } catch {
      // The advisory ID is still returned; unavailable details are reported below.
    }
  }));

  const packages = deps.map((d, i) => {
    const r = results[i] as { ids: string[]; more: boolean };
    const vulnerabilities = r.ids.slice(0, MAX_IDS_PER_PACKAGE)
      .map((id) => summarize(d, id, details.get(id)))
      .filter((v) => !("withdrawn" in v && v.withdrawn))
      .map((v) => {
        if ("withdrawn" in v) {
          const { withdrawn: _withdrawn, ...rest } = v;
          return rest;
        }
        return v;
      });
    return {
      ...d,
      vulnerable: vulnerabilities.length > 0 || r.more,
      vulnerabilityCount: vulnerabilities.length,
      truncated: r.more || r.ids.length > MAX_IDS_PER_PACKAGE,
      vulnerabilities,
    };
  });
  const affectedPackages = packages.filter((p) => p.vulnerable).length;
  const malwareDetected = packages.some((p) => p.vulnerabilities.some((v) => v.id.startsWith("MAL-")));
  const detailed = packages.reduce((n, p) => n + p.vulnerabilities.filter((v) => v.detailsAvailable).length, 0);
  const total = packages.reduce((n, p) => n + p.vulnerabilityCount, 0);
  return {
    source: "https://osv.dev",
    checkedAt: new Date().toISOString(),
    verdict: malwareDetected ? "MALWARE_DETECTED" : affectedPackages > 0 ? "VULNERABILITIES_FOUND" : "NO_KNOWN_VULNERABILITIES",
    checkedPackages: packages.length,
    affectedPackages,
    totalAdvisories: total,
    detailsComplete: detailed === total && !packages.some((p) => p.truncated),
    packages,
    note: "Only the exact versions supplied were checked; transitive dependencies are not resolved. Verify suggested fixes before upgrading. No known vulnerabilities does not guarantee safety.",
  };
}
