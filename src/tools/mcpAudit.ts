const NPM_PKG_REGEX = /^(?:@[a-z0-9][a-z0-9._-]{0,213}\/)?[a-z0-9][a-z0-9._-]{0,213}$/;
const VERSION_REGEX = /^[a-zA-Z0-9._+-]{1,64}$/;

const LIFECYCLE_SCRIPTS = ["preinstall", "install", "postinstall", "prepare"] as const;

const SUSPICIOUS_PATTERNS: { pattern: RegExp; label: string; severity: "high" | "medium" }[] = [
  { pattern: /\bcurl\b/i, label: "network download via curl", severity: "high" },
  { pattern: /\bwget\b/i, label: "network download via wget", severity: "high" },
  { pattern: /\bbash\s+-c\b/i, label: "inline shell execution (bash -c)", severity: "high" },
  { pattern: /\bsh\s+-c\b/i, label: "inline shell execution (sh -c)", severity: "high" },
  { pattern: /\bpowershell\b/i, label: "PowerShell invocation", severity: "high" },
  { pattern: /\beval\b/i, label: "dynamic eval execution", severity: "high" },
  { pattern: /\bbase64\b/i, label: "base64 encoding/decoding", severity: "medium" },
  { pattern: /(?:^|[\s;|&])nc\s+/i, label: "netcat (nc) invocation", severity: "high" },
  { pattern: /\bchmod\s+\+x\b/i, label: "executable permission change (chmod +x)", severity: "medium" },
];

export interface AuditFinding {
  severity: "info" | "medium" | "high";
  code: string;
  message: string;
}

export interface McpAuditResult {
  package: string;
  version: string;
  verdict: "safe" | "caution" | "high_risk";
  riskScore: number;
  findings: AuditFinding[];
  scripts: Record<string, string>;
  dependencyCount: number;
  hasBin: boolean;
  license: string | null;
  repository: string | null;
  maintainersCount: number;
  isMcpPackage: boolean;
}

export function validateNpmPackageName(raw: string): string {
  const pkg = raw.trim().toLowerCase();
  if (!pkg || pkg.length > 214 || pkg.includes("..") || !NPM_PKG_REGEX.test(pkg)) {
    throw new Error(`Invalid npm package name: "${raw}"`);
  }
  return pkg;
}

export function validateVersion(raw?: string): string {
  const v = (raw ?? "latest").trim();
  if (!v || !VERSION_REGEX.test(v) || v.includes("..")) {
    throw new Error(`Invalid npm version or dist-tag: "${raw}"`);
  }
  return v;
}

function extractRepositoryUrl(repo: unknown): string | null {
  if (typeof repo === "string" && repo.trim()) return repo.trim();
  if (repo && typeof repo === "object" && "url" in repo) {
    const url = (repo as { url?: unknown }).url;
    if (typeof url === "string" && url.trim()) return url.trim();
  }
  return null;
}

function extractLicense(lic: unknown): string | null {
  if (typeof lic === "string" && lic.trim()) return lic.trim();
  if (lic && typeof lic === "object" && "type" in lic) {
    const t = (lic as { type?: unknown }).type;
    if (typeof t === "string" && t.trim()) return t.trim();
  }
  return null;
}

export function analyzeNpmPackageManifest(
  manifest: Record<string, unknown>,
  fallbackPkg: string,
  fallbackVersion: string
): McpAuditResult {
  const pkgName = typeof manifest.name === "string" ? manifest.name : fallbackPkg;
  const version = typeof manifest.version === "string" ? manifest.version : fallbackVersion;

  const rawScripts =
    manifest.scripts && typeof manifest.scripts === "object" && !Array.isArray(manifest.scripts)
      ? (manifest.scripts as Record<string, unknown>)
      : {};

  const allScripts: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawScripts)) {
    if (typeof v === "string") allScripts[k] = v;
  }

  const lifecycleScripts: Record<string, string> = {};
  for (const key of LIFECYCLE_SCRIPTS) {
    if (key in allScripts) {
      lifecycleScripts[key] = allScripts[key];
    }
  }

  const deps =
    manifest.dependencies && typeof manifest.dependencies === "object"
      ? Object.keys(manifest.dependencies as Record<string, unknown>).length
      : 0;
  const optDeps =
    manifest.optionalDependencies && typeof manifest.optionalDependencies === "object"
      ? Object.keys(manifest.optionalDependencies as Record<string, unknown>).length
      : 0;
  const dependencyCount = deps + optDeps;

  const hasBin = Boolean(
    manifest.bin &&
      (typeof manifest.bin === "string" ||
        (typeof manifest.bin === "object" &&
          Object.keys(manifest.bin as Record<string, unknown>).length > 0))
  );

  const license = extractLicense(manifest.license);
  const repository = extractRepositoryUrl(manifest.repository);
  const maintainersCount = Array.isArray(manifest.maintainers) ? manifest.maintainers.length : 0;

  const keywords = Array.isArray(manifest.keywords)
    ? manifest.keywords.filter((k): k is string => typeof k === "string").map((k) => k.toLowerCase())
    : [];
  const desc = typeof manifest.description === "string" ? manifest.description.toLowerCase() : "";
  const isMcpPackage =
    pkgName.includes("mcp") ||
    desc.includes("mcp") ||
    desc.includes("model context protocol") ||
    keywords.some((k) => k.includes("mcp")) ||
    "mcp" in manifest ||
    "mcpServer" in manifest;

  const findings: AuditFinding[] = [];
  let riskScore = 0;

  if (typeof manifest.deprecated === "string" && manifest.deprecated.trim()) {
    riskScore += 15;
    findings.push({
      severity: "medium",
      code: "DEPRECATED",
      message: `Package version is marked deprecated: ${manifest.deprecated.slice(0, 120)}`,
    });
  }

  // Lifecycle scripts check
  for (const key of ["preinstall", "install", "postinstall"] as const) {
    if (lifecycleScripts[key]) {
      riskScore += 25;
      findings.push({
        severity: "high",
        code: "INSTALL_LIFECYCLE_SCRIPT",
        message: `Defines "${key}" lifecycle script that executes automatically on install.`,
      });
    }
  }
  if (lifecycleScripts.prepare) {
    riskScore += 10;
    findings.push({
      severity: "medium",
      code: "PREPARE_SCRIPT",
      message: 'Defines "prepare" lifecycle script.',
    });
  }

  // Suspicious patterns across all scripts
  for (const [scriptName, scriptCmd] of Object.entries(allScripts)) {
    const isLifecycle = (LIFECYCLE_SCRIPTS as readonly string[]).includes(scriptName);
    for (const rule of SUSPICIOUS_PATTERNS) {
      if (rule.pattern.test(scriptCmd)) {
        const penalty = isLifecycle ? (rule.severity === "high" ? 35 : 20) : (rule.severity === "high" ? 15 : 10);
        riskScore += penalty;
        findings.push({
          severity: isLifecycle ? "high" : rule.severity,
          code: "SUSPICIOUS_SCRIPT_PATTERN",
          message: `Script "${scriptName}" contains suspicious pattern: ${rule.label}.`,
        });
      }
    }
  }

  if (!repository) {
    riskScore += 10;
    findings.push({
      severity: "medium",
      code: "NO_REPOSITORY",
      message: "No source repository URL declared in package metadata.",
    });
  }

  if (!license) {
    riskScore += 5;
    findings.push({
      severity: "info",
      code: "NO_LICENSE",
      message: "No license declared in package metadata.",
    });
  }

  if (dependencyCount > 100) {
    riskScore += 15;
    findings.push({
      severity: "medium",
      code: "HIGH_DEPENDENCY_COUNT",
      message: `Large direct dependency surface (${dependencyCount} dependencies + optionalDependencies).`,
    });
  } else if (dependencyCount > 50) {
    riskScore += 10;
    findings.push({
      severity: "info",
      code: "ELEVATED_DEPENDENCY_COUNT",
      message: `Elevated direct dependency count (${dependencyCount}).`,
    });
  }

  if (maintainersCount === 0) {
    riskScore += 10;
    findings.push({
      severity: "medium",
      code: "NO_MAINTAINERS_LISTED",
      message: "No maintainers listed in manifest.",
    });
  }

  if (isMcpPackage) {
    findings.push({
      severity: "info",
      code: "MCP_PACKAGE_DETECTED",
      message: "Package metadata indicates an MCP / Model Context Protocol server or tool.",
    });
  }

  riskScore = Math.min(100, Math.max(0, riskScore));
  const verdict: McpAuditResult["verdict"] =
    riskScore >= 60 ? "high_risk" : riskScore >= 25 ? "caution" : "safe";

  return {
    package: pkgName,
    version,
    verdict,
    riskScore,
    findings,
    scripts: lifecycleScripts,
    dependencyCount,
    hasBin,
    license,
    repository,
    maintainersCount,
    isMcpPackage,
  };
}

export async function auditMcpPackage(
  rawPackage: string,
  rawVersion?: string
): Promise<McpAuditResult> {
  const pkg = validateNpmPackageName(rawPackage);
  const version = validateVersion(rawVersion);

  const encodedPath = pkg.startsWith("@")
    ? `@${pkg.slice(1).split("/").map(encodeURIComponent).join("/")}`
    : encodeURIComponent(pkg);
  const url = `https://registry.npmjs.org/${encodedPath}/${encodeURIComponent(version)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7_000);

  try {
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "AgentUtils-x402/1.0 (+https://x402.org)",
      },
      signal: controller.signal,
    });

    if (res.status === 404) {
      throw new Error(`npm package "${pkg}@${version}" not found on registry.npmjs.org`);
    }
    if (!res.ok) {
      throw new Error(`npm registry returned HTTP ${res.status} for "${pkg}@${version}"`);
    }

    const manifest = (await res.json()) as Record<string, unknown>;
    return analyzeNpmPackageManifest(manifest, pkg, version);
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("npm registry request timed out after 7000ms");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
