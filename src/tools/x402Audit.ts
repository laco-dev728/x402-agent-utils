import { assertSafePublicUrl, FETCH_TIMEOUT_MS, SsrfError } from "../ssrf";

const MAX_REDIRECTS = 3;
const DISCOVERY_TIMEOUT_MS = 4_000;
const MAX_BODY_BYTES = 131_072; // 128 KB

const KNOWN_USDC_ASSETS = new Set([
  "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", // Base USDC
  "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", // Ethereum USDC
  "0xaf88d065e77c8cc2239327c5edb3a432268e5831", // Arbitrum USDC
  "0x0b2c639c533813f4aa9d7837caf62653d097ff85", // Optimism USDC
  "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", // Polygon USDC
  "0x036cbd53842c5426634e7929541ec2318f3dcf7e", // Base Sepolia USDC
]);

export class X402AuditInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "X402AuditInputError";
  }
}

export interface X402PriceSummaryItem {
  network: string | null;
  asset: string | null;
  scheme: string | null;
  amountAtomic: string | null;
  priceUsdEstimate: string | null;
  payTo: string | null;
}

export interface X402AuditResult {
  url: string;
  finalUrl: string;
  method: "GET" | "POST";
  status: number;
  latencyMs: number;
  score: number;
  grade: "A" | "B" | "C" | "D" | "F";
  x402Version: number | null;
  payable: boolean;
  acceptsCount: number;
  priceSummary: X402PriceSummaryItem[];
  checks: {
    http402: boolean;
    paymentRequiredHeader: boolean;
    validPayload: boolean;
    validScheme: boolean;
    validNetwork: boolean;
    validAsset: boolean;
    validPayTo: boolean;
    validAmount: boolean;
    hasBazaarInfo: boolean;
    hasBazaarSchema: boolean;
    hasGoodDescription: boolean;
    hasUseWhenDescription: boolean;
    wellKnownX402: { present: boolean; status: number | null; resourceCount: number | null };
    openApiSpec: { present: boolean; status: number | null; version: string | null };
  };
  issues: string[];
  recommendations: string[];
}

function normalizeMethod(raw?: string): "GET" | "POST" {
  if (!raw || !raw.trim()) return "GET";
  const upper = raw.trim().toUpperCase();
  if (upper === "GET" || upper === "POST") return upper;
  throw new X402AuditInputError(`Unsupported HTTP method "${raw}". Allowed: GET, POST.`);
}

function decodeBase64Json(b64: string): Record<string, unknown> | null {
  try {
    const bin = atob(b64.trim());
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const text = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function isValidEvmAddress(addr: string): boolean {
  return /^0x[a-fA-F0-9]{40}$/.test(addr);
}

function isValidSolanaAddress(addr: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr);
}

function isValidPayTo(addr: string, network: string | null): boolean {
  if (!addr) return false;
  const net = (network || "").toLowerCase();
  if (net.startsWith("solana")) return isValidSolanaAddress(addr);
  return isValidEvmAddress(addr) || isValidSolanaAddress(addr);
}

function isValidAsset(asset: string, network: string | null): boolean {
  if (!asset) return false;
  const net = (network || "").toLowerCase();
  if (net.startsWith("solana")) return isValidSolanaAddress(asset);
  return isValidEvmAddress(asset) || isValidSolanaAddress(asset);
}

function estimateUsdPrice(asset: string | null, amountAtomic: string | null): string | null {
  if (!asset || !amountAtomic || !/^\d+$/.test(amountAtomic)) return null;
  if (KNOWN_USDC_ASSETS.has(asset.toLowerCase()) || asset === "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v") {
    const usd = Number(amountAtomic) / 1_000_000;
    if (!Number.isFinite(usd)) return null;
    return `$${usd.toFixed(usd < 0.01 ? 4 : 3).replace(/0+$/, "").replace(/\.$/, ".00")}`;
  }
  return null;
}

function gradeFromScore(score: number): "A" | "B" | "C" | "D" | "F" {
  if (score >= 90) return "A";
  if (score >= 75) return "B";
  if (score >= 60) return "C";
  if (score >= 45) return "D";
  return "F";
}

async function fetchOriginJson(url: string): Promise<{ status: number | null; json: Record<string, unknown> | null }> {
  try {
    assertSafePublicUrl(url);
  } catch {
    return { status: null, json: null };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DISCOVERY_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "AgentUtils-x402/1.6 (+https://x402.org)",
        Accept: "application/json",
      },
    });
    if (!res.ok) return { status: res.status, json: null };
    const text = (await res.text()).slice(0, MAX_BODY_BYTES);
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { status: res.status, json: parsed as Record<string, unknown> };
    }
    return { status: res.status, json: null };
  } catch {
    return { status: null, json: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function auditX402Endpoint(input: {
  url: string;
  method?: string;
}): Promise<X402AuditResult> {
  if (!input.url || typeof input.url !== "string" || !input.url.trim()) {
    throw new X402AuditInputError('Missing required parameter "url"');
  }
  const method = normalizeMethod(input.method);
  const initialParsed = assertSafePublicUrl(input.url.trim());
  let currentUrl = initialParsed.toString();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const startedAt = Date.now();

  let response: Response | null = null;
  let bodyText = "";

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      response = await fetch(currentUrl, {
        method,
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "AgentUtils-x402/1.6 (+https://x402.org)",
          Accept: "application/json, */*;q=0.5",
          ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
        },
        ...(method === "POST" ? { body: "{}" } : {}),
      });

      if (response.status >= 300 && response.status < 400 && response.headers.has("location")) {
        if (hop === MAX_REDIRECTS) {
          throw new Error("Too many redirects (max 3)");
        }
        const resolved = new URL(response.headers.get("location")!, currentUrl).toString();
        currentUrl = assertSafePublicUrl(resolved).toString();
        continue;
      }
      break;
    }

    if (!response) {
      throw new Error("No response received");
    }

    bodyText = (await response.text()).slice(0, MAX_BODY_BYTES);
  } catch (err) {
    if (err instanceof SsrfError || err instanceof X402AuditInputError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Request timed out after ${FETCH_TIMEOUT_MS / 1000}s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const latencyMs = Date.now() - startedAt;
  const status = response.status;
  const http402 = status === 402;

  const paymentHeader =
    response.headers.get("payment-required") ||
    response.headers.get("x-payment-required") ||
    null;

  let payload: Record<string, unknown> | null = null;
  let paymentRequiredHeader = false;

  if (paymentHeader) {
    const decoded = decodeBase64Json(paymentHeader);
    if (decoded) {
      payload = decoded;
      paymentRequiredHeader = true;
    }
  }

  if (!payload && bodyText.trim().startsWith("{")) {
    try {
      const parsedBody = JSON.parse(bodyText);
      if (parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody)) {
        const obj = parsedBody as Record<string, unknown>;
        if (typeof obj.x402Version === "number" || Array.isArray(obj.accepts)) {
          payload = obj;
        }
      }
    } catch {
      // ignore non-JSON body
    }
  }

  const finalOrigin = new URL(currentUrl).origin;
  const [wellKnownRes, openApiRes] = await Promise.all([
    fetchOriginJson(`${finalOrigin}/.well-known/x402`),
    fetchOriginJson(`${finalOrigin}/openapi.json`),
  ]);

  const wellKnownPresent =
    wellKnownRes.status === 200 &&
    wellKnownRes.json !== null &&
    Array.isArray(wellKnownRes.json.resources);
  const wellKnownCount = wellKnownPresent
    ? (wellKnownRes.json!.resources as unknown[]).length
    : null;

  const openApiPresent =
    openApiRes.status === 200 &&
    openApiRes.json !== null &&
    typeof openApiRes.json.openapi === "string";
  const openApiVersion =
    openApiPresent &&
    openApiRes.json!.info &&
    typeof (openApiRes.json!.info as Record<string, unknown>).version === "string"
      ? ((openApiRes.json!.info as Record<string, unknown>).version as string)
      : null;

  const x402Version =
    payload && typeof payload.x402Version === "number" ? payload.x402Version : null;
  const accepts =
    payload && Array.isArray(payload.accepts)
      ? (payload.accepts.filter((a) => a && typeof a === "object") as Record<string, unknown>[])
      : [];

  let validScheme = false;
  let validNetwork = false;
  let validAsset = false;
  let validPayTo = false;
  let validAmount = false;
  let anyFullyValidAccept = false;

  const priceSummary: X402PriceSummaryItem[] = [];

  for (const acc of accepts) {
    const scheme = typeof acc.scheme === "string" && acc.scheme.trim() ? acc.scheme.trim() : null;
    const network = typeof acc.network === "string" && acc.network.trim() ? acc.network.trim() : null;
    const asset = typeof acc.asset === "string" && acc.asset.trim() ? acc.asset.trim() : null;
    const payTo = typeof acc.payTo === "string" && acc.payTo.trim() ? acc.payTo.trim() : null;
    const rawAmount =
      typeof acc.amount === "string"
        ? acc.amount.trim()
        : typeof acc.maxAmountRequired === "string"
          ? acc.maxAmountRequired.trim()
          : null;

    const okScheme = Boolean(scheme);
    const okNetwork = Boolean(network);
    const okAsset = Boolean(asset && isValidAsset(asset, network));
    const okPayTo = Boolean(payTo && isValidPayTo(payTo, network));
    const okAmount = Boolean(rawAmount && /^[1-9]\d*$/.test(rawAmount));

    if (okScheme) validScheme = true;
    if (okNetwork) validNetwork = true;
    if (okAsset) validAsset = true;
    if (okPayTo) validPayTo = true;
    if (okAmount) validAmount = true;
    if (okScheme && okNetwork && okAsset && okPayTo && okAmount) {
      anyFullyValidAccept = true;
    }

    priceSummary.push({
      network,
      asset,
      scheme,
      amountAtomic: rawAmount,
      priceUsdEstimate: estimateUsdPrice(asset, rawAmount),
      payTo,
    });
  }

  // Check bazaar extension (v2) or outputSchema (v1)
  const extensions =
    payload && payload.extensions && typeof payload.extensions === "object"
      ? (payload.extensions as Record<string, unknown>)
      : null;
  const bazaar =
    extensions && extensions.bazaar && typeof extensions.bazaar === "object"
      ? (extensions.bazaar as Record<string, unknown>)
      : null;

  const hasBazaarInfo = Boolean(
    (bazaar && bazaar.info && typeof bazaar.info === "object") ||
      accepts.some((a) => a.outputSchema && typeof a.outputSchema === "object")
  );
  const hasBazaarSchema = Boolean(
    (bazaar && bazaar.schema && typeof bazaar.schema === "object") ||
      accepts.some((a) => a.outputSchema && typeof a.outputSchema === "object")
  );

  // Description quality
  const resourceObj =
    payload && payload.resource && typeof payload.resource === "object"
      ? (payload.resource as Record<string, unknown>)
      : null;
  const description =
    (resourceObj && typeof resourceObj.description === "string" && resourceObj.description.trim()) ||
    (accepts.find((a) => typeof a.description === "string" && a.description.trim())?.description as
      | string
      | undefined) ||
    "";

  const hasGoodDescription = description.length >= 25;
  const hasUseWhenDescription = /\buse when\b/i.test(description);

  // Score calculation (0 - 100)
  let score = 0;
  if (http402) score += 25;
  if (paymentRequiredHeader) {
    score += 15;
  } else if (payload) {
    score += 12;
  }
  if (validScheme) score += 4;
  if (validNetwork) score += 4;
  if (validAsset) score += 4;
  if (validPayTo) score += 4;
  if (validAmount) score += 4;
  if (hasBazaarInfo) score += 8;
  if (hasBazaarSchema) score += 7;
  if (hasGoodDescription) score += 5;
  if (hasUseWhenDescription) score += 5;
  if (wellKnownPresent) score += 8;
  if (openApiPresent) score += 7;

  const issues: string[] = [];
  const recommendations: string[] = [];

  if (!http402) {
    issues.push(`Endpoint returned HTTP ${status} instead of HTTP 402 Payment Required.`);
    recommendations.push("Return HTTP 402 when called without a valid PAYMENT-SIGNATURE header.");
  }
  if (!payload) {
    issues.push("No valid x402 payment payload found in PAYMENT-REQUIRED header or JSON body.");
    recommendations.push("Include a base64-encoded x402 v2 PaymentRequired JSON object in the PAYMENT-REQUIRED header.");
  } else if (!paymentRequiredHeader) {
    recommendations.push("Upgrade to x402 v2 by sending the base64 JSON challenge in the PAYMENT-REQUIRED response header.");
  }
  if (accepts.length === 0) {
    issues.push("Payment payload has an empty or missing accepts[] array.");
  } else {
    if (!validScheme) issues.push("Missing valid payment scheme (e.g. 'exact') in accepts[].");
    if (!validNetwork) issues.push("Missing network identifier (e.g. 'eip155:8453') in accepts[].");
    if (!validAsset) issues.push("Missing or invalid asset contract/mint address in accepts[].");
    if (!validPayTo) issues.push("Missing or invalid payTo recipient address in accepts[].");
    if (!validAmount) issues.push("Missing or non-positive atomic amount in accepts[].");
  }
  if (!hasBazaarInfo || !hasBazaarSchema) {
    recommendations.push("Add the x402 v2 bazaar extension (info + JSON schema) so directories like x402scan and settled.tools can index inputs and outputs.");
  }
  if (!hasGoodDescription) {
    recommendations.push("Provide a clear resource description (>= 25 chars) explaining what the endpoint returns.");
  } else if (!hasUseWhenDescription) {
    recommendations.push('Start the resource description with "Use when..." to improve AI agent tool selection.');
  }
  if (!wellKnownPresent) {
    recommendations.push("Publish /.well-known/x402 at the origin listing all paid resource URLs for automatic discovery.");
  }
  if (!openApiPresent) {
    recommendations.push("Publish /openapi.json with x-payment-info metadata so catalogs can import all operations automatically.");
  }

  const payable = http402 && anyFullyValidAccept;

  return {
    url: initialParsed.toString(),
    finalUrl: currentUrl,
    method,
    status,
    latencyMs,
    score,
    grade: gradeFromScore(score),
    x402Version,
    payable,
    acceptsCount: accepts.length,
    priceSummary,
    checks: {
      http402,
      paymentRequiredHeader,
      validPayload: payload !== null,
      validScheme,
      validNetwork,
      validAsset,
      validPayTo,
      validAmount,
      hasBazaarInfo,
      hasBazaarSchema,
      hasGoodDescription,
      hasUseWhenDescription,
      wellKnownX402: {
        present: wellKnownPresent,
        status: wellKnownRes.status,
        resourceCount: wellKnownCount,
      },
      openApiSpec: {
        present: openApiPresent,
        status: openApiRes.status,
        version: openApiVersion,
      },
    },
    issues,
    recommendations,
  };
}
