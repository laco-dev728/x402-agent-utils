type Obj = Record<string, any>;
const UA = "x402-agent-utils/2.3.0 (https://github.com/laco-dev728/x402-agent-utils)";
const cache = new Map<string, { expires: number; value: string; status: number }>();

export function clearPublicDataCache(): void {
  cache.clear();
}

export async function fetchText(url: string, ttlMs: number, maxBytes = 600_000): Promise<{ text: string; status: number }> {
  const now = Date.now();
  const hit = cache.get(url);
  if (hit && hit.expires > now) return { text: hit.value, status: hit.status };
  if (hit) cache.delete(url);

  let edge: Cache | undefined;
  try {
    if (typeof caches !== "undefined") {
      edge = (caches as unknown as { default?: Cache }).default;
      const cached = await edge?.match(new Request(url));
      if (cached) {
        const text = await cached.text();
        const expires = Number(cached.headers.get("X-Agent-Utils-Expires") ?? 0);
        const status = Number(cached.headers.get("X-Agent-Utils-Status") ?? 200);
        if (expires > now) {
          remember(url, text, status, expires);
          return { text, status };
        }
      }
    }
  } catch {
    edge = undefined;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/json, application/xml, text/xml, */*" },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error("Upstream HTTP " + res.status + " from " + new URL(url).hostname);
    if (!res.body) throw new Error("Empty upstream response");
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
          throw new Error("Upstream response too large");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const all = new Uint8Array(size);
    let pos = 0;
    for (const c of chunks) {
      all.set(c, pos);
      pos += c.byteLength;
    }
    const text = new TextDecoder().decode(all);
    const expiresHeader = Date.parse(res.headers.get("Expires") ?? "");
    const maxAge = /(?:^|,)\s*max-age=(\d+)/i.exec(res.headers.get("Cache-Control") ?? "");
    let expires = Date.now() + ttlMs;
    if (Number.isFinite(expiresHeader) && expiresHeader > expires) expires = Math.min(expiresHeader, Date.now() + 24 * 3600_000);
    if (maxAge) expires = Math.max(expires, Date.now() + Math.min(Number(maxAge[1]) * 1000, 24 * 3600_000));
    remember(url, text, res.status, expires);
    if (edge) {
      try {
        await edge.put(new Request(url), new Response(text, {
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=" + Math.max(1, Math.ceil((expires - Date.now()) / 1000)),
            "X-Agent-Utils-Expires": String(expires),
            "X-Agent-Utils-Status": String(res.status),
          },
        }));
      } catch {
        // Memory cache remains available if the edge cache fails.
      }
    }
    return { text, status: res.status };
  } finally {
    clearTimeout(timer);
  }
}

function remember(url: string, value: string, status: number, expires: number): void {
  cache.delete(url);
  // Bound isolate memory; MET responses are roughly 40 KB each.
  while (cache.size >= 24) {
    const first = cache.keys().next().value;
    if (first === undefined) break;
    cache.delete(first);
  }
  cache.set(url, { value, status, expires });
}

export function parseObject(text: string): Obj {
  const d = JSON.parse(text) as unknown;
  if (!d || typeof d !== "object" || Array.isArray(d)) throw new Error("Invalid upstream response");
  return d as Obj;
}
