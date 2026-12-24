export const MAX_FETCH_BYTES = 1_048_576; // 1 MB
export const FETCH_TIMEOUT_MS = 8_000; // 8 seconds
const MAX_REDIRECTS = 3;

export class SsrfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SsrfError";
  }
}

function isPrivateIpv4(octets: number[]): boolean {
  const [a, b, c] = octets;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
  return false;
}

function parseIpv4(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

function isBlockedIpv6(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (clean === "::" || clean === "::1" || clean === "0:0:0:0:0:0:0:1") {
    return true;
  }
  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (clean.startsWith("::ffff:")) {
    return true;
  }
  // ULA fc00::/7 (fc.. or fd..), Link-local fe80::/10 (fe8..feb), Multicast ff00::/8
  if (/^(fc|fd|fe[89ab]|ff)[0-9a-f]{0,2}:/i.test(clean)) {
    return true;
  }
  return false;
}

export function assertSafePublicUrl(rawUrl: string): URL {
  if (!rawUrl || typeof rawUrl !== "string") {
    throw new SsrfError("URL is required");
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new SsrfError("Invalid URL format");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SsrfError(`Unsupported URL scheme "${parsed.protocol}". Only http: and https: are allowed.`);
  }

  if (parsed.username || parsed.password) {
    throw new SsrfError("URLs with embedded credentials are not allowed");
  }

  if (parsed.port && parsed.port !== "80" && parsed.port !== "443") {
    throw new SsrfError(`Port "${parsed.port}" is not allowed. Only standard HTTP/HTTPS ports (80, 443) are permitted.`);
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostname) {
    throw new SsrfError("URL hostname is empty");
  }

  // Block localhost and internal suffixes
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".home.arpa") ||
    hostname === "metadata.google.internal" ||
    hostname === "metadata"
  ) {
    throw new SsrfError(`Blocked internal/local hostname: "${hostname}"`);
  }

  // Block IPv6 private/local literals
  if (hostname.includes(":")) {
    if (isBlockedIpv6(hostname)) {
      throw new SsrfError(`Blocked private/local IPv6 address: "${hostname}"`);
    }
    return parsed;
  }

  // Block single-integer or hex/octal IP obfuscation (e.g. 2130706433, 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(hostname)) {
    throw new SsrfError(`Blocked obfuscated numeric host: "${hostname}"`);
  }

  // Block dotted IPv4 in private/reserved ranges
  const ipv4 = parseIpv4(hostname);
  if (ipv4) {
    if (isPrivateIpv4(ipv4)) {
      throw new SsrfError(`Blocked private/reserved IPv4 address: "${hostname}"`);
    }
    return parsed;
  }

  // Require at least one dot for public hostnames (blocks bare intranet names like "redis" or "db")
  if (!hostname.includes(".")) {
    throw new SsrfError(`Blocked non-FQDN hostname: "${hostname}"`);
  }

  return parsed;
}

export interface SafeFetchResult {
  finalUrl: string;
  status: number;
  contentType: string;
  body: string;
  truncated: boolean;
  bytesRead: number;
}

export async function safeFetchText(rawUrl: string): Promise<SafeFetchResult> {
  let currentUrl = assertSafePublicUrl(rawUrl).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    let response: Response | null = null;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      response = await fetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "AgentUtils-x402/1.0 (+https://x402.org)",
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
        },
      });

      if (
        response.status >= 300 &&
        response.status < 400 &&
        response.headers.has("location")
      ) {
        if (hop === MAX_REDIRECTS) {
          throw new Error("Too many redirects (max 3)");
        }
        const loc = response.headers.get("location")!;
        const resolved = new URL(loc, currentUrl).toString();
        currentUrl = assertSafePublicUrl(resolved).toString();
        continue;
      }

      break;
    }

    if (!response) {
      throw new Error("No response received");
    }

    const contentLengthHeader = response.headers.get("content-length");
    if (contentLengthHeader) {
      const declared = Number(contentLengthHeader);
      if (Number.isFinite(declared) && declared > MAX_FETCH_BYTES) {
        throw new Error(
          `Response exceeds maximum allowed size of ${MAX_FETCH_BYTES} bytes`
        );
      }
    }

    const contentType = response.headers.get("content-type") || "";
    const reader = response.body?.getReader();
    if (!reader) {
      const text = await response.text();
      return {
        finalUrl: currentUrl,
        status: response.status,
        contentType,
        body: text.slice(0, MAX_FETCH_BYTES),
        truncated: text.length > MAX_FETCH_BYTES,
        bytesRead: text.length,
      };
    }

    const chunks: Uint8Array[] = [];
    let bytesRead = 0;
    let truncated = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      if (bytesRead + value.byteLength > MAX_FETCH_BYTES) {
        const remaining = MAX_FETCH_BYTES - bytesRead;
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
          bytesRead += remaining;
        }
        truncated = true;
        await reader.cancel().catch(() => {});
        break;
      }

      chunks.push(value);
      bytesRead += value.byteLength;
    }

    const merged = new Uint8Array(bytesRead);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }

    const body = new TextDecoder("utf-8").decode(merged);
    return {
      finalUrl: currentUrl,
      status: response.status,
      contentType,
      body,
      truncated,
      bytesRead,
    };
  } catch (err) {
    if (err instanceof SsrfError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Upstream request timed out after ${FETCH_TIMEOUT_MS}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
