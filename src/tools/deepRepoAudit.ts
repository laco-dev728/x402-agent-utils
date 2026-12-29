import {
  auditGithubRepo,
  parseGithubRepoInput,
  GithubAuditInputError,
  GithubAuditNotFoundError,
  GithubAuditRateLimitError,
} from "./githubAudit";
import { getGithubReleases } from "./githubReleases";

const GITHUB_API = "https://api.github.com";
const FETCH_TIMEOUT_MS = 7_500;

export class DeepRepoAuditInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeepRepoAuditInputError";
  }
}

interface GithubContentEntry {
  name?: string;
  type?: string;
  download_url?: string | null;
}

export interface DeepRepoAuditResult {
  auditedAt: string;
  repo: string;
  htmlUrl: string;
  description: string | null;
  overallScore: number;
  grade: "A" | "B" | "C" | "D" | "F";
  verdict: "PRODUCTION_READY" | "ACTIVE_DEV" | "NEEDS_HARDENING" | "STALE_OR_RISKY";
  pillarScores: {
    maintenance: number;
    securityAndSupplyChain: number;
    releaseDiscipline: number;
    agentEcosystemReadiness: number;
  };
  repositoryHealth: {
    stars: number;
    forks: number;
    openIssues: number;
    license: string | null;
    baseHealthScore: number;
    baseHealthGrade: string;
    hasSecurityPolicy: boolean;
  };
  releaseCadence: {
    releasesReturned: number;
    latestTag: string | null;
    latestPublishedAt: string | null;
    cadenceDaysAvg: number | null;
    semverCompliant: boolean | null;
  };
  supplyChainAndCi: {
    hasCiWorkflows: boolean;
    workflowCount: number;
    hasSecurityMd: boolean;
    hasDockerfile: boolean;
    hasPackageJson: boolean;
    hasTestScript: boolean | null;
    dependencyCount: number | null;
  };
  agentEcosystem: {
    hasOpenApiSpec: boolean;
    hasMcpSignals: boolean;
    hasX402Signals: boolean;
    hasLlmsTxt: boolean;
    hasCloudflareWorkerConfig: boolean;
    detectedSignals: string[];
  };
  findings: string[];
  recommendations: string[];
  sourcesStatus: Record<string, "ok" | "not_found" | "error">;
}

async function fetchGithubJson<T>(path: string): Promise<T> {
  const res = await fetch(`${GITHUB_API}${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "x402-agent-utils/2.0",
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (res.status === 404) throw new Error("NOT_FOUND");
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function runDeepRepoAudit(input: { repo: string }): Promise<DeepRepoAuditResult> {
  const raw = (input.repo ?? "").trim();
  if (!raw) {
    throw new DeepRepoAuditInputError('Missing required parameter "repo" (e.g. "owner/name" or GitHub URL)');
  }

  let owner: string;
  let name: string;
  try {
    const parsed = parseGithubRepoInput(raw);
    owner = parsed.owner;
    name = parsed.name;
  } catch (err) {
    throw new DeepRepoAuditInputError(
      err instanceof Error ? err.message : "Invalid GitHub repository format"
    );
  }

  const repoSlug = `${owner}/${name}`;
  const sourcesStatus: Record<string, "ok" | "not_found" | "error"> = {};

  const [auditRes, releasesRes, rootRes, wfRes] = await Promise.allSettled([
    auditGithubRepo({ repo: repoSlug }),
    getGithubReleases({ repo: repoSlug, limit: 10 }),
    fetchGithubJson<GithubContentEntry[]>(`/repos/${owner}/${name}/contents`),
    fetchGithubJson<GithubContentEntry[]>(`/repos/${owner}/${name}/contents/.github/workflows`),
  ]);

  if (auditRes.status === "rejected") {
    const e = auditRes.reason;
    if (e instanceof GithubAuditInputError) throw new DeepRepoAuditInputError(e.message);
    if (e instanceof GithubAuditNotFoundError) throw e;
    if (e instanceof GithubAuditRateLimitError) throw e;
    throw new Error(`GitHub audit failed for ${repoSlug}: ${e instanceof Error ? e.message : "unknown"}`);
  }

  const audit = auditRes.value;
  sourcesStatus.githubAudit = "ok";
  sourcesStatus.githubReleases = releasesRes.status === "fulfilled" ? "ok" : "error";
  sourcesStatus.rootContents =
    rootRes.status === "fulfilled"
      ? "ok"
      : rootRes.reason instanceof Error && rootRes.reason.message === "NOT_FOUND"
        ? "not_found"
        : "error";
  sourcesStatus.ciWorkflows =
    wfRes.status === "fulfilled"
      ? "ok"
      : wfRes.reason instanceof Error && wfRes.reason.message === "NOT_FOUND"
        ? "not_found"
        : "error";

  const releases = releasesRes.status === "fulfilled" ? releasesRes.value : null;
  const rootFiles = rootRes.status === "fulfilled" && Array.isArray(rootRes.value) ? rootRes.value : [];
  const wfFiles = wfRes.status === "fulfilled" && Array.isArray(wfRes.value) ? wfRes.value : [];

  const rootNamesLower = new Set(rootFiles.map((f) => (f.name ?? "").toLowerCase()));
  const hasSecurityMd = rootNamesLower.has("security.md") || audit.hasSecurityPolicy;
  const hasDockerfile = rootNamesLower.has("dockerfile");
  const hasPackageJson = rootNamesLower.has("package.json");
  const hasOpenApiSpec =
    rootNamesLower.has("openapi.json") ||
    rootNamesLower.has("openapi.yaml") ||
    rootNamesLower.has("openapi.yml") ||
    rootNamesLower.has("swagger.json") ||
    rootNamesLower.has("swagger.yaml");
  const hasLlmsTxt = rootNamesLower.has("llms.txt");
  const hasCloudflareWorkerConfig =
    rootNamesLower.has("wrangler.toml") || rootNamesLower.has("wrangler.jsonc") || rootNamesLower.has("wrangler.json");

  let hasMcpSignals = rootNamesLower.has("server.json") || rootNamesLower.has("glama.json") || repoSlug.toLowerCase().includes("mcp");
  let hasX402Signals = repoSlug.toLowerCase().includes("x402");
  let hasTestScript: boolean | null = null;
  let dependencyCount: number | null = null;

  // Optionally inspect package.json if present in root
  const pkgEntry = rootFiles.find((f) => (f.name ?? "").toLowerCase() === "package.json");
  if (pkgEntry?.download_url) {
    try {
      const pkgRes = await fetch(pkgEntry.download_url, {
        headers: { "User-Agent": "x402-agent-utils/2.0" },
        signal: AbortSignal.timeout(5_000),
      });
      if (pkgRes.ok) {
        const pkg = (await pkgRes.json()) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
          scripts?: Record<string, string>;
        };
        const deps = Object.keys(pkg.dependencies ?? {});
        const devDeps = Object.keys(pkg.devDependencies ?? {});
        dependencyCount = deps.length;
        hasTestScript = Boolean(pkg.scripts?.test && !pkg.scripts.test.includes("no test specified"));
        const allDepsStr = [...deps, ...devDeps].join(" ").toLowerCase();
        if (allDepsStr.includes("modelcontextprotocol") || allDepsStr.includes("mcp")) {
          hasMcpSignals = true;
        }
        if (allDepsStr.includes("x402")) {
          hasX402Signals = true;
        }
        sourcesStatus.packageJson = "ok";
      }
    } catch {
      sourcesStatus.packageJson = "error";
    }
  }

  const workflowCount = wfFiles.filter((f) => (f.name ?? "").endsWith(".yml") || (f.name ?? "").endsWith(".yaml")).length;
  const hasCiWorkflows = workflowCount > 0;

  // Scoring
  const maintenance = audit.score;

  let securityAndSupplyChain = 45;
  if (audit.license && audit.license !== "NOASSERTION") securityAndSupplyChain += 15;
  if (hasSecurityMd) securityAndSupplyChain += 15;
  if (hasCiWorkflows) securityAndSupplyChain += 15;
  if (hasTestScript === true) securityAndSupplyChain += 10;
  securityAndSupplyChain = Math.min(100, securityAndSupplyChain);

  let releaseDiscipline = 40;
  const latestTag = releases?.latestRelease?.tag ?? null;
  const semverCompliant = latestTag ? /^v?\d+\.\d+\.\d+/.test(latestTag) : null;
  if (releases && releases.totalReturned >= 3) releaseDiscipline += 25;
  else if (releases && releases.totalReturned >= 1) releaseDiscipline += 12;
  if (semverCompliant) releaseDiscipline += 20;
  if (releases?.cadenceDaysAvg !== null && releases?.cadenceDaysAvg !== undefined && releases.cadenceDaysAvg <= 60) {
    releaseDiscipline += 15;
  }
  releaseDiscipline = Math.min(100, releaseDiscipline);

  const detectedSignals: string[] = [];
  if (hasOpenApiSpec) detectedSignals.push("OpenAPI/Swagger spec");
  if (hasMcpSignals) detectedSignals.push("MCP server/SDK");
  if (hasX402Signals) detectedSignals.push("x402 payment protocol");
  if (hasLlmsTxt) detectedSignals.push("llms.txt");
  if (hasCloudflareWorkerConfig) detectedSignals.push("Cloudflare Workers");

  let agentEcosystemReadiness = 20;
  if (hasOpenApiSpec) agentEcosystemReadiness += 25;
  if (hasMcpSignals) agentEcosystemReadiness += 25;
  if (hasX402Signals) agentEcosystemReadiness += 15;
  if (hasLlmsTxt) agentEcosystemReadiness += 15;
  agentEcosystemReadiness = Math.min(100, agentEcosystemReadiness);

  const overallScore = Math.round(
    maintenance * 0.35 +
      securityAndSupplyChain * 0.35 +
      releaseDiscipline * 0.2 +
      agentEcosystemReadiness * 0.1
  );

  const grade: "A" | "B" | "C" | "D" | "F" =
    overallScore >= 82
      ? "A"
      : overallScore >= 68
        ? "B"
        : overallScore >= 52
          ? "C"
          : overallScore >= 38
            ? "D"
            : "F";

  const verdict: DeepRepoAuditResult["verdict"] =
    overallScore >= 78 && hasCiWorkflows && Boolean(audit.license)
      ? "PRODUCTION_READY"
      : overallScore >= 60
        ? "ACTIVE_DEV"
        : overallScore >= 42
          ? "NEEDS_HARDENING"
          : "STALE_OR_RISKY";

  const findings: string[] = [];
  const recommendations: string[] = [];

  if (hasCiWorkflows) findings.push(`Active GitHub Actions CI (${workflowCount} workflow file(s))`);
  else recommendations.push("Add GitHub Actions CI workflows for automated testing and linting.");

  if (hasSecurityMd) findings.push("Security policy (SECURITY.md) detected");
  else recommendations.push("Add SECURITY.md with vulnerability disclosure instructions.");

  if (!audit.license || audit.license === "NOASSERTION") {
    recommendations.push("Add a clear SPDX open-source license file (e.g. MIT or Apache-2.0).");
  }
  if (!latestTag) {
    recommendations.push("Publish versioned GitHub Releases using semantic versioning (vX.Y.Z).");
  }
  if (detectedSignals.length > 0) {
    findings.push(`AI/Agent readiness signals: ${detectedSignals.join(", ")}`);
  }

  return {
    auditedAt: new Date().toISOString(),
    repo: audit.repo,
    htmlUrl: audit.htmlUrl,
    description: audit.description,
    overallScore,
    grade,
    verdict,
    pillarScores: {
      maintenance,
      securityAndSupplyChain,
      releaseDiscipline,
      agentEcosystemReadiness,
    },
    repositoryHealth: {
      stars: audit.stars,
      forks: audit.forks,
      openIssues: audit.openIssues,
      license: audit.license,
      baseHealthScore: audit.score,
      baseHealthGrade: audit.grade,
      hasSecurityPolicy: audit.hasSecurityPolicy,
    },
    releaseCadence: {
      releasesReturned: releases?.totalReturned ?? 0,
      latestTag,
      latestPublishedAt: releases?.latestRelease?.publishedAt ?? null,
      cadenceDaysAvg: releases?.cadenceDaysAvg ?? null,
      semverCompliant,
    },
    supplyChainAndCi: {
      hasCiWorkflows,
      workflowCount,
      hasSecurityMd,
      hasDockerfile,
      hasPackageJson,
      hasTestScript,
      dependencyCount,
    },
    agentEcosystem: {
      hasOpenApiSpec,
      hasMcpSignals,
      hasX402Signals,
      hasLlmsTxt,
      hasCloudflareWorkerConfig,
      detectedSignals,
    },
    findings,
    recommendations,
    sourcesStatus,
  };
}
