const GITHUB_FETCH_TIMEOUT_MS = 8_000;

export class GithubAuditInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GithubAuditInputError";
  }
}

export class GithubAuditNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GithubAuditNotFoundError";
  }
}

export class GithubAuditRateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GithubAuditRateLimitError";
  }
}

export function parseGithubRepoInput(raw: string): { owner: string; name: string } {
  if (!raw || typeof raw !== "string") {
    throw new GithubAuditInputError('Missing required parameter "repo" (e.g. "owner/name" or GitHub URL)');
  }
  let cleaned = raw.trim();
  if (/^https?:\/\//i.test(cleaned)) {
    let parsed: URL;
    try {
      parsed = new URL(cleaned);
    } catch {
      throw new GithubAuditInputError(`Invalid GitHub repository URL: "${raw}"`);
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== "github.com" && host !== "www.github.com") {
      throw new GithubAuditInputError(`URL must point to github.com, got "${parsed.hostname}"`);
    }
    cleaned = parsed.pathname.replace(/^\/+|\/+$/g, "");
  } else {
    cleaned = cleaned.replace(/^github\.com\//i, "").replace(/^\/+|\/+$/g, "");
  }

  const parts = cleaned.split("/").filter(Boolean);
  if (parts.length < 2) {
    throw new GithubAuditInputError(`Invalid repository identifier "${raw}". Expected "owner/name" or "https://github.com/owner/name"`);
  }

  const owner = parts[0];
  const name = parts[1].replace(/\.git$/i, "");

  const validSegment = /^[A-Za-z0-9_.-]+$/;
  if (
    !validSegment.test(owner) ||
    !validSegment.test(name) ||
    owner === "." ||
    owner === ".." ||
    name === "." ||
    name === ".."
  ) {
    throw new GithubAuditInputError(`Invalid GitHub owner or repository name in "${raw}"`);
  }

  return { owner, name };
}

export interface GithubRepoPayload {
  full_name?: string;
  html_url?: string;
  description?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  open_issues_count?: number;
  subscribers_count?: number;
  watchers_count?: number;
  license?: { spdx_id?: string | null; name?: string | null } | null;
  archived?: boolean;
  fork?: boolean;
  disabled?: boolean;
  default_branch?: string;
  language?: string | null;
  topics?: string[];
  created_at?: string | null;
  pushed_at?: string | null;
  has_issues?: boolean;
  security_and_analysis?: Record<string, unknown> | null;
}

export interface GithubCommunityProfilePayload {
  health_percentage?: number;
  files?: {
    code_of_conduct?: unknown | null;
    contributing?: unknown | null;
    issue_template?: unknown | null;
    pull_request_template?: unknown | null;
    license?: unknown | null;
    readme?: unknown | null;
    security_policy?: unknown | null;
    security?: unknown | null;
  };
}

export interface GithubAuditResult {
  repo: string;
  htmlUrl: string;
  description: string | null;
  score: number;
  grade: "A" | "B" | "C" | "D" | "F";
  stars: number;
  forks: number;
  openIssues: number;
  openIssuesToStarsRatio: number | null;
  license: string | null;
  hasSecurityPolicy: boolean;
  hasReadme: boolean;
  hasCodeOfConduct: boolean;
  hasContributing: boolean;
  communityHealthPercentage: number | null;
  archived: boolean;
  fork: boolean;
  defaultBranch: string;
  language: string | null;
  topics: string[];
  pushedAt: string | null;
  daysSinceLastPush: number | null;
  findings: string[];
  warnings: string[];
}

export function scoreGithubRepo(
  repo: GithubRepoPayload,
  community: GithubCommunityProfilePayload | null,
  nowMs: number = Date.now()
): GithubAuditResult {
  const fullName = repo.full_name || "unknown/unknown";
  const htmlUrl = repo.html_url || `https://github.com/${fullName}`;
  const stars = typeof repo.stargazers_count === "number" ? repo.stargazers_count : 0;
  const forks = typeof repo.forks_count === "number" ? repo.forks_count : 0;
  const openIssues = typeof repo.open_issues_count === "number" ? repo.open_issues_count : 0;
  const openIssuesToStarsRatio =
    stars > 0 ? Math.round((openIssues / stars) * 10000) / 10000 : null;

  const rawLicense = repo.license?.spdx_id && repo.license.spdx_id !== "NOASSERTION"
    ? repo.license.spdx_id
    : repo.license?.name || null;

  const files = community?.files;
  const hasReadme = Boolean(files?.readme);
  const hasCodeOfConduct = Boolean(files?.code_of_conduct);
  const hasContributing = Boolean(files?.contributing);
  const hasSecurityPolicy = Boolean(files?.security_policy || files?.security);
  const communityHealthPercentage =
    typeof community?.health_percentage === "number" ? community.health_percentage : null;

  const archived = Boolean(repo.archived);
  const fork = Boolean(repo.fork);
  const pushedAt = repo.pushed_at ?? null;
  let daysSinceLastPush: number | null = null;
  if (pushedAt) {
    const pushedMs = Date.parse(pushedAt);
    if (Number.isFinite(pushedMs)) {
      daysSinceLastPush = Math.max(0, Math.floor((nowMs - pushedMs) / 86_400_000));
    }
  }

  let score = 50;
  const findings: string[] = [];
  const warnings: string[] = [];

  // Maintenance / recency
  if (archived) {
    score -= 30;
    warnings.push("Repository is archived (read-only and no longer maintained).");
  } else if (daysSinceLastPush !== null) {
    if (daysSinceLastPush <= 30) {
      score += 15;
      findings.push(`Actively maintained (last push ${daysSinceLastPush} days ago).`);
    } else if (daysSinceLastPush <= 180) {
      score += 8;
      findings.push(`Recently updated (last push ${daysSinceLastPush} days ago).`);
    } else if (daysSinceLastPush <= 365) {
      warnings.push(`Moderate inactivity: last push was ${daysSinceLastPush} days ago.`);
    } else {
      score -= 15;
      warnings.push(`Stale repository: no pushes in ${daysSinceLastPush} days (>1 year).`);
    }
  }

  // Documentation & governance
  if (rawLicense) {
    score += 10;
    findings.push(`Open-source license detected: ${rawLicense}.`);
  } else {
    score -= 10;
    warnings.push("No recognized license found.");
  }

  if (community) {
    if (hasReadme) {
      score += 8;
    } else {
      score -= 8;
      warnings.push("Missing README file.");
    }
    if (hasSecurityPolicy) {
      score += 8;
      findings.push("SECURITY.md / security policy is present.");
    } else {
      warnings.push("Missing security policy (SECURITY.md).");
    }
    if (hasCodeOfConduct) {
      score += 4;
    } else {
      warnings.push("Missing Code of Conduct.");
    }
    if (hasContributing) {
      score += 3;
    }
  }

  if (repo.description && repo.description.trim().length > 0) {
    score += 4;
  } else {
    warnings.push("Repository description is empty.");
  }

  // Community traction & issue hygiene
  if (stars >= 1000) {
    score += 8;
    findings.push(`Strong community adoption (${stars.toLocaleString("en-US")} stars).`);
  } else if (stars >= 100) {
    score += 4;
  }

  if (openIssuesToStarsRatio !== null && stars >= 50 && openIssuesToStarsRatio > 0.25) {
    score -= 8;
    warnings.push(`High open-issues-to-stars ratio (${openIssuesToStarsRatio}).`);
  }

  if (fork) {
    score -= 5;
    warnings.push("Repository is a fork; check upstream for canonical updates.");
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const grade: "A" | "B" | "C" | "D" | "F" =
    score >= 85 ? "A" : score >= 70 ? "B" : score >= 55 ? "C" : score >= 40 ? "D" : "F";

  return {
    repo: fullName,
    htmlUrl,
    description: repo.description ?? null,
    score,
    grade,
    stars,
    forks,
    openIssues,
    openIssuesToStarsRatio,
    license: rawLicense,
    hasSecurityPolicy,
    hasReadme,
    hasCodeOfConduct,
    hasContributing,
    communityHealthPercentage,
    archived,
    fork,
    defaultBranch: repo.default_branch || "main",
    language: repo.language ?? null,
    topics: Array.isArray(repo.topics) ? repo.topics.slice(0, 20) : [],
    pushedAt,
    daysSinceLastPush,
    findings,
    warnings,
  };
}

export async function auditGithubRepo(input: { repo: string }): Promise<GithubAuditResult> {
  const { owner, name } = parseGithubRepoInput(input.repo);
  const headers = {
    "User-Agent": "x402-agent-utils",
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GITHUB_FETCH_TIMEOUT_MS);

  try {
    const repoUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
    const communityUrl = `${repoUrl}/community/profile`;

    const [repoRes, communityRes] = await Promise.all([
      fetch(repoUrl, { headers, signal: controller.signal }),
      fetch(communityUrl, { headers, signal: controller.signal }).catch(() => null),
    ]);

    if (repoRes.status === 404) {
      throw new GithubAuditNotFoundError(`GitHub repository "${owner}/${name}" not found (404)`);
    }
    if (repoRes.status === 403 || repoRes.status === 429) {
      throw new GithubAuditRateLimitError(`GitHub API rate limit exceeded (HTTP ${repoRes.status}). Retry later.`);
    }
    if (!repoRes.ok) {
      throw new Error(`GitHub API error: HTTP ${repoRes.status}`);
    }

    const repoJson = (await repoRes.json()) as GithubRepoPayload;
    let communityJson: GithubCommunityProfilePayload | null = null;
    if (communityRes && communityRes.ok) {
      communityJson = (await communityRes.json().catch(() => null)) as GithubCommunityProfilePayload | null;
    }

    return scoreGithubRepo(repoJson, communityJson);
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`GitHub API request timed out after ${GITHUB_FETCH_TIMEOUT_MS}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
