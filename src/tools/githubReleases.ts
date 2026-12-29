export class GithubReleasesInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GithubReleasesInputError";
  }
}

export class GithubReleasesNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GithubReleasesNotFoundError";
  }
}

export class GithubReleasesRateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GithubReleasesRateLimitError";
  }
}

export interface GithubReleasesInput {
  repo: string;
  limit?: unknown;
  includePrereleases?: unknown;
}

export interface GithubReleaseItem {
  tag: string;
  name: string | null;
  publishedAt: string | null;
  prerelease: boolean;
  draft: boolean;
  htmlUrl: string | null;
  assetsCount: number;
  bodyPreview: string;
}

export interface GithubReleasesResult {
  repo: string;
  htmlUrl: string;
  includePrereleases: boolean;
  latestRelease: GithubReleaseItem | null;
  releases: GithubReleaseItem[];
  totalReturned: number;
  cadenceDaysAvg: number | null;
  summary: string;
}

const GITHUB_TIMEOUT_MS = 6_000;
const BODY_PREVIEW_MAX = 600;

export function parseReleasesRepoInput(raw: unknown): { owner: string; name: string } {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new GithubReleasesInputError('Missing required parameter "repo" (e.g. "owner/name" or GitHub URL)');
  }
  let cleaned = raw.trim();
  if (/^https?:\/\//i.test(cleaned)) {
    let parsed: URL;
    try {
      parsed = new URL(cleaned);
    } catch {
      throw new GithubReleasesInputError(`Invalid GitHub repository URL: "${raw}"`);
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== "github.com" && host !== "www.github.com") {
      throw new GithubReleasesInputError(`URL must point to github.com, got "${parsed.hostname}"`);
    }
    cleaned = parsed.pathname.replace(/^\/+|\/+$/g, "");
  } else {
    cleaned = cleaned.replace(/^github\.com\//i, "").replace(/^\/+|\/+$/g, "");
  }
  const parts = cleaned.split("/").filter(Boolean);
  if (parts.length < 2) {
    throw new GithubReleasesInputError(`Invalid repository identifier "${raw}". Expected "owner/name" or "https://github.com/owner/name"`);
  }
  const owner = parts[0];
  const name = parts[1].replace(/\.git$/i, "");
  const validSegment = /^[A-Za-z0-9_.-]+$/;
  if (!validSegment.test(owner) || !validSegment.test(name) || owner === "." || owner === ".." || name === "." || name === "..") {
    throw new GithubReleasesInputError(`Invalid GitHub owner or repository name in "${raw}"`);
  }
  return { owner, name };
}

function parseBool(v: unknown): boolean {
  if (v === undefined || v === null || v === "") return false;
  if (typeof v === "boolean") return v;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (["true", "1", "yes"].includes(s)) return true;
    if (["false", "0", "no"].includes(s)) return false;
  }
  throw new GithubReleasesInputError('Parameter "includePrereleases" must be a boolean');
}

function parseLimit(v: unknown): number {
  if (v === undefined || v === null || v === "") return 5;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 15) {
    throw new GithubReleasesInputError('Parameter "limit" must be an integer between 1 and 15');
  }
  return n;
}

interface RawRelease {
  tag_name?: string;
  name?: string | null;
  published_at?: string | null;
  created_at?: string | null;
  prerelease?: boolean;
  draft?: boolean;
  html_url?: string;
  assets?: unknown[];
  body?: string | null;
}

function preview(body: string | null | undefined): string {
  const text = (body || "").replace(/\r\n/g, "\n").trim();
  return text.length > BODY_PREVIEW_MAX ? text.slice(0, BODY_PREVIEW_MAX - 1) + "…" : text;
}

export async function getGithubReleases(input: GithubReleasesInput): Promise<GithubReleasesResult> {
  const { owner, name } = parseReleasesRepoInput(input?.repo);
  const limit = parseLimit(input?.limit);
  const includePrereleases = parseBool(input?.includePrereleases);
  const repo = `${owner}/${name}`;
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/releases?per_page=15`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GITHUB_TIMEOUT_MS);
  let raw: RawRelease[];
  try {
    const res = await fetch(apiUrl, {
      method: "GET",
      signal: controller.signal,
      headers: {
        "User-Agent": "x402-agent-utils/1.9.0",
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (res.status === 404) {
      await res.text().catch(() => "");
      throw new GithubReleasesNotFoundError(`GitHub repository "${repo}" was not found (HTTP 404)`);
    }
    if (res.status === 403 || res.status === 429) {
      const remaining = res.headers.get("x-ratelimit-remaining");
      await res.text().catch(() => "");
      if (res.status === 429 || remaining === "0" || remaining === null) {
        const reset = res.headers.get("x-ratelimit-reset");
        const resetIso = reset && /^\d+$/.test(reset) ? new Date(Number(reset) * 1000).toISOString() : null;
        throw new GithubReleasesRateLimitError(
          `GitHub API rate limit exceeded (HTTP ${res.status})${resetIso ? `; resets at ${resetIso}` : ""}. Retry later.`
        );
      }
      throw new Error(`GitHub API returned HTTP ${res.status}`);
    }
    if (!res.ok) {
      await res.text().catch(() => "");
      throw new Error(`GitHub API error: HTTP ${res.status}`);
    }
    const json = (await res.json()) as unknown;
    raw = Array.isArray(json) ? (json as RawRelease[]) : [];
  } catch (err) {
    if (
      err instanceof GithubReleasesNotFoundError ||
      err instanceof GithubReleasesRateLimitError ||
      err instanceof GithubReleasesInputError
    ) {
      throw err;
    }
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`GitHub API request timed out after ${GITHUB_TIMEOUT_MS}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const releases: GithubReleaseItem[] = raw
    .filter((r) => !r.draft)
    .filter((r) => includePrereleases || !r.prerelease)
    .slice(0, limit)
    .map((r) => ({
      tag: String(r.tag_name || ""),
      name: typeof r.name === "string" && r.name.trim() ? r.name : null,
      publishedAt: r.published_at || r.created_at || null,
      prerelease: Boolean(r.prerelease),
      draft: Boolean(r.draft),
      htmlUrl: typeof r.html_url === "string" ? r.html_url : null,
      assetsCount: Array.isArray(r.assets) ? r.assets.length : 0,
      bodyPreview: preview(r.body),
    }));

  let cadenceDaysAvg: number | null = null;
  const times = releases
    .map((r) => (r.publishedAt ? Date.parse(r.publishedAt) : NaN))
    .filter((t) => Number.isFinite(t));
  if (times.length >= 2) {
    let total = 0;
    for (let i = 0; i < times.length - 1; i++) total += Math.abs(times[i] - times[i + 1]);
    cadenceDaysAvg = Math.round((total / (times.length - 1) / 86_400_000) * 10) / 10;
  }

  const latestRelease = releases[0] ?? null;
  let summary: string;
  if (!latestRelease) {
    summary = includePrereleases
      ? `${repo} has no published GitHub releases.`
      : `${repo} has no published stable GitHub releases (try includePrereleases=true).`;
  } else {
    summary = `Latest release of ${repo}: ${latestRelease.tag}${latestRelease.publishedAt ? ` published ${latestRelease.publishedAt.slice(0, 10)}` : ""}; ${releases.length} release(s) returned${cadenceDaysAvg !== null ? `, avg cadence ${cadenceDaysAvg} days` : ""}.`;
  }

  return {
    repo,
    htmlUrl: `https://github.com/${repo}/releases`,
    includePrereleases,
    latestRelease,
    releases,
    totalReturned: releases.length,
    cadenceDaysAvg,
    summary,
  };
}
