import { assertSafePublicUrl, FETCH_TIMEOUT_MS, SsrfError } from "../ssrf";

const MAX_PROBE_REDIRECTS = 5;

export class HttpProbeInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HttpProbeInputError";
  }
}

export interface RedirectHop {
  url: string;
  status: number;
  location: string;
}

export interface HttpProbeRateLimit {
  limit: string | null;
  remaining: string | null;
  reset: string | null;
  retryAfter: string | null;
}

export interface HttpProbeResult {
  url: string;
  finalUrl: string;
  method: "GET" | "HEAD";
  status: number;
  ok: boolean;
  latencyMs: number;
  redirectCount: number;
  redirectChain: RedirectHop[];
  contentType: string | null;
  contentLength: number | null;
  server: string | null;
  cors: {
    accessControlAllowOrigin: string | null;
    accessControlAllowMethods: string | null;
    accessControlAllowHeaders: string | null;
  };
  rateLimit: HttpProbeRateLimit | null;
  cacheControl: string | null;
  x402Detected: boolean;
  https: boolean;
}

function normalizeMethod(raw?: string): "GET" | "HEAD" {
  if (!raw || !raw.trim()) return "GET";
  const upper = raw.trim().toUpperCase();
  if (upper === "GET" || upper === "HEAD") return upper;
  throw new HttpProbeInputError(`Unsupported HTTP method "${raw}". Allowed: GET, HEAD.`);
}

function pickRateLimit(headers: Headers): HttpProbeRateLimit | null {
  const limit = headers.get("x-ratelimit-limit") || headers.get("ratelimit-limit") || null;
  const remaining = headers.get("x-ratelimit-remaining") || headers.get("ratelimit-remaining") || null;
  const reset = headers.get("x-ratelimit-reset") || headers.get("ratelimit-reset") || null;
  const retryAfter = headers.get("retry-after") || null;
  if (!limit && !remaining && !reset && !retryAfter) return null;
  return { limit, remaining, reset, retryAfter };
}

export async function probeHttpEndpoint(input: {
  url: string;
  method?: string;
}): Promise<HttpProbeResult> {
  if (!input.url || typeof input.url !== "string" || !input.url.trim()) {
    throw new HttpProbeInputError('Missing required parameter "url"');
  }
  const method = normalizeMethod(input.method);
  const initialUrl = assertSafePublicUrl(input.url.trim()).toString();
  let currentUrl = initialUrl;

  const redirectChain: RedirectHop[] = [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const startedAt = Date.now();

  try {
    let response: Response | null = null;

    for (let hop = 0; hop <= MAX_PROBE_REDIRECTS; hop++) {
      response = await fetch(currentUrl, {
        method,
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "AgentUtils-x402-Probe/1.4 (+https://x402.org)",
          Accept: "*/*",
        },
      });

      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        // Cancel body on redirect response to free resources immediately
        await response.body?.cancel().catch(() => {});
        if (hop === MAX_PROBE_REDIRECTS) {
          throw new HttpProbeInputError(`Too many redirects (max ${MAX_PROBE_REDIRECTS})`);
        }
        const resolved = new URL(location, currentUrl).toString();
        const safeNext = assertSafePublicUrl(resolved).toString();
        redirectChain.push({
          url: currentUrl,
          status: response.status,
          location: safeNext,
        });
        currentUrl = safeNext;
        continue;
      }

      break;
    }

    if (!response) {
      throw new Error("No response received");
    }

    const latencyMs = Math.max(0, Date.now() - startedAt);
    // Cancel body immediately — probe only inspects status & headers
    await response.body?.cancel().catch(() => {});

    const rawLen = response.headers.get("content-length");
    const parsedLen = rawLen !== null ? Number(rawLen) : NaN;
    const contentLength = Number.isFinite(parsedLen) && parsedLen >= 0 ? parsedLen : null;

    const x402Detected =
      response.status === 402 ||
      response.headers.has("payment-required") ||
      response.headers.has("x-payment-required");

    return {
      url: initialUrl,
      finalUrl: currentUrl,
      method,
      status: response.status,
      ok: response.status >= 200 && response.status < 300,
      latencyMs,
      redirectCount: redirectChain.length,
      redirectChain,
      contentType: response.headers.get("content-type"),
      contentLength,
      server: response.headers.get("server"),
      cors: {
        accessControlAllowOrigin: response.headers.get("access-control-allow-origin"),
        accessControlAllowMethods: response.headers.get("access-control-allow-methods"),
        accessControlAllowHeaders: response.headers.get("access-control-allow-headers"),
      },
      rateLimit: pickRateLimit(response.headers),
      cacheControl: response.headers.get("cache-control"),
      x402Detected,
      https: new URL(currentUrl).protocol === "https:",
    };
  } catch (err) {
    if (err instanceof SsrfError || err instanceof HttpProbeInputError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Upstream request timed out after ${FETCH_TIMEOUT_MS}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
