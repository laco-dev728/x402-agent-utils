import type { Context, MiddlewareHandler } from "hono";
import type {
  Env,
  FacilitatorSettleResponse,
  FacilitatorVerifyResponse,
  PaidRouteConfig,
  PaymentPayload,
  PaymentRequired,
  PaymentRequirements,
} from "./types";

export const NETWORK_ASSETS: Record<
  string,
  { asset: string; name: string; version: string }
> = {
  "eip155:8453": {
    asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    name: "USD Coin",
    version: "2",
  },
  "eip155:84532": {
    asset: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    name: "USDC",
    version: "2",
  },
};

export function encodeBase64Json(obj: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function decodeBase64Json<T = unknown>(b64: string): T {
  const binary = atob(b64.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text) as T;
}

export function buildPaymentRequirements(
  env: Env,
  amountAtomic: string
): PaymentRequirements {
  const network = env.NETWORK || "eip155:8453";
  const assetCfg = NETWORK_ASSETS[network] ?? NETWORK_ASSETS["eip155:8453"];

  return {
    scheme: "exact",
    network,
    amount: amountAtomic,
    asset: assetCfg.asset,
    payTo: env.PAY_TO_ADDRESS,
    maxTimeoutSeconds: 60,
    extra: {
      name: assetCfg.name,
      version: assetCfg.version,
    },
  };
}

export function buildPaymentRequired(
  env: Env,
  resourceUrl: string,
  config: PaidRouteConfig,
  errorMessage = "PAYMENT-SIGNATURE header is required"
): PaymentRequired {
  return {
    x402Version: 2,
    error: errorMessage,
    resource: {
      url: resourceUrl,
      description: config.description,
      mimeType: "application/json",
      serviceName: env.SERVICE_NAME || "Agent Utils x402 API",
      tags: config.tags,
    },
    accepts: [buildPaymentRequirements(env, config.amountAtomic)],
    extensions: {
      bazaar: config.bazaar,
    },
  };
}

export async function verifyWithFacilitator(
  facilitatorUrl: string,
  paymentPayload: PaymentPayload,
  paymentRequirements: PaymentRequirements
): Promise<FacilitatorVerifyResponse> {
  const base = facilitatorUrl.replace(/\/+$/, "");
  const res = await fetch(`${base}/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      x402Version: 2,
      paymentPayload,
      paymentRequirements,
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    return {
      isValid: false,
      invalidReason: `Facilitator /verify HTTP ${res.status}: ${text.slice(0, 200)}`,
    };
  }

  return (await res.json()) as FacilitatorVerifyResponse;
}

export async function settleWithFacilitator(
  facilitatorUrl: string,
  paymentPayload: PaymentPayload,
  paymentRequirements: PaymentRequirements
): Promise<FacilitatorSettleResponse> {
  const base = facilitatorUrl.replace(/\/+$/, "");
  const res = await fetch(`${base}/settle`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      x402Version: 2,
      paymentPayload,
      paymentRequirements,
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    return {
      success: false,
      errorReason: `Facilitator /settle HTTP ${res.status}: ${text.slice(0, 200)}`,
    };
  }

  return (await res.json()) as FacilitatorSettleResponse;
}

export function create402Response(
  c: Context<{ Bindings: Env }>,
  paymentRequired: PaymentRequired
): Response {
  const encoded = encodeBase64Json(paymentRequired);
  return new Response(JSON.stringify(paymentRequired, null, 2), {
    status: 402,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "PAYMENT-REQUIRED": encoded,
      "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE",
    },
  });
}

export interface VerifiedPaymentContext {
  paymentPayload: PaymentPayload;
  paymentRequirements: PaymentRequirements;
  payer?: string;
}

export async function verifyIncomingPayment(
  c: Context<{ Bindings: Env }>,
  resourceUrl: string,
  config: PaidRouteConfig
): Promise<
  | { ok: true; payment: VerifiedPaymentContext }
  | { ok: false; response: Response }
> {
  const sigHeader = c.req.header("PAYMENT-SIGNATURE");
  if (!sigHeader) {
    const reqObj = buildPaymentRequired(c.env, resourceUrl, config);
    return { ok: false, response: create402Response(c, reqObj) };
  }

  let paymentPayload: PaymentPayload;
  try {
    paymentPayload = decodeBase64Json<PaymentPayload>(sigHeader);
  } catch {
    const reqObj = buildPaymentRequired(
      c.env,
      resourceUrl,
      config,
      "Invalid base64 JSON in PAYMENT-SIGNATURE header"
    );
    return { ok: false, response: create402Response(c, reqObj) };
  }

  if (paymentPayload.x402Version !== 2 || !paymentPayload.payload) {
    const reqObj = buildPaymentRequired(
      c.env,
      resourceUrl,
      config,
      "Unsupported x402Version or missing payload (x402 v2 required)"
    );
    return { ok: false, response: create402Response(c, reqObj) };
  }

  const paymentRequirements = buildPaymentRequirements(
    c.env,
    config.amountAtomic
  );

  const verifyResult = await verifyWithFacilitator(
    c.env.FACILITATOR_URL,
    paymentPayload,
    paymentRequirements
  );

  if (!verifyResult.isValid) {
    const reqObj = buildPaymentRequired(
      c.env,
      resourceUrl,
      config,
      `Payment verification failed: ${verifyResult.invalidReason || "invalid payment"}`
    );
    return { ok: false, response: create402Response(c, reqObj) };
  }

  return {
    ok: true,
    payment: {
      paymentPayload,
      paymentRequirements,
      payer: verifyResult.payer,
    },
  };
}

/**
 * x402 v2 middleware following the authorization flow:
 * verify -> execute handler -> settle (only on 2xx) -> attach PAYMENT-RESPONSE
 */
export function x402Middleware(
  config: PaidRouteConfig
): MiddlewareHandler<{ Bindings: Env }> {
  return async (c, next) => {
    const urlObj = new URL(c.req.url);
    const canonicalResourceUrl = `${urlObj.origin}${urlObj.pathname}`;

    const verified = await verifyIncomingPayment(
      c,
      canonicalResourceUrl,
      config
    );
    if (!verified.ok) {
      return verified.response;
    }

    await next();

    // Only settle if the resource handler produced a successful response (2xx)
    if (c.res.status >= 200 && c.res.status < 300) {
      const settlement = await settleWithFacilitator(
        c.env.FACILITATOR_URL,
        verified.payment.paymentPayload,
        verified.payment.paymentRequirements
      );

      if (!settlement.success) {
        const reqObj = buildPaymentRequired(
          c.env,
          canonicalResourceUrl,
          config,
          `Payment settlement failed: ${settlement.errorReason || "settlement error"}`
        );
        c.res = create402Response(c, reqObj);
        return;
      }

      const headers = new Headers(c.res.headers);
      headers.set("PAYMENT-RESPONSE", encodeBase64Json(settlement));
      headers.set(
        "Access-Control-Expose-Headers",
        "PAYMENT-REQUIRED, PAYMENT-RESPONSE"
      );
      c.res = new Response(c.res.body, {
        status: c.res.status,
        statusText: c.res.statusText,
        headers,
      });
    }
  };
}
