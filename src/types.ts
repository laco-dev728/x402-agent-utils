export interface Env {
  PAY_TO_ADDRESS: string;
  FACILITATOR_URL: string;
  NETWORK: string;
  SERVICE_NAME?: string;
}

export interface PaymentRequirements {
  scheme: "exact";
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds: number;
  extra: {
    name: string;
    version: string;
  };
}

export interface BazaarExtension {
  info: {
    input: {
      type: "http" | "mcp";
      method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
      queryParams?: Record<string, string>;
      bodyType?: "json" | "form-data" | "text";
      body?: Record<string, unknown>;
      toolName?: string;
      arguments?: Record<string, unknown>;
    };
    output: {
      type: "json" | "text";
      example: Record<string, unknown>;
    };
  };
  schema: Record<string, unknown>;
}

export interface PaymentRequired {
  x402Version: 2;
  error: string;
  resource: {
    url: string;
    description: string;
    mimeType: string;
    serviceName?: string;
    tags?: string[];
  };
  accepts: PaymentRequirements[];
  extensions: {
    bazaar: BazaarExtension;
  };
}

export interface PaymentPayload {
  x402Version: 2;
  resource?: {
    url: string;
    description?: string;
    mimeType?: string;
  };
  accepted: PaymentRequirements;
  payload: Record<string, unknown>;
}

export interface FacilitatorVerifyResponse {
  isValid: boolean;
  invalidReason?: string;
  payer?: string;
}

export interface FacilitatorSettleResponse {
  success: boolean;
  transaction?: string;
  network?: string;
  payer?: string;
  errorReason?: string;
}

export interface PaidRouteConfig {
  priceUsd: string;
  amountAtomic: string;
  description: string;
  tags: string[];
  bazaar: BazaarExtension;
}
