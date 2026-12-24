export class EnsResolveInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EnsResolveInputError";
  }
}

export interface EnsResolveResult {
  query: string;
  direction: "forward" | "reverse";
  resolved: boolean;
  name: string | null;
  displayName: string | null;
  address: string | null;
  network: "ethereum" | "base";
  avatar: string | null;
}

const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const ENS_NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export async function resolveEnsName(input: { query: string }): Promise<EnsResolveResult> {
  const raw = (input.query || "").trim();
  if (!raw) {
    throw new EnsResolveInputError('Missing required parameter "query" (ENS name, .base.eth name, or 0x address)');
  }

  const isAddress = EVM_ADDRESS_RE.test(raw);
  const isName = !isAddress && ENS_NAME_RE.test(raw);
  if (!isAddress && !isName) {
    throw new EnsResolveInputError(
      'Invalid "query": expected an ENS/Basename (e.g. vitalik.eth, jesse.base.eth) or a 0x EVM address'
    );
  }

  const normalized = isAddress ? raw : raw.toLowerCase();
  const direction: "forward" | "reverse" = isAddress ? "reverse" : "forward";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(
      `https://api.ensideas.com/ens/resolve/${encodeURIComponent(normalized)}`,
      {
        headers: { Accept: "application/json", "User-Agent": "AgentUtils-x402/1.3" },
        signal: controller.signal,
      }
    );
    if (!res.ok) {
      throw new Error(`ENS resolver upstream returned HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      address?: string | null;
      name?: string | null;
      displayName?: string | null;
      avatar?: string | null;
    };

    const address = typeof data.address === "string" && EVM_ADDRESS_RE.test(data.address) ? data.address : null;
    const name = typeof data.name === "string" && data.name.trim() ? data.name.trim() : null;
    const displayName =
      typeof data.displayName === "string" && data.displayName.trim() ? data.displayName.trim() : name;
    const resolved = direction === "forward" ? Boolean(address) : Boolean(name);
    const network: "ethereum" | "base" =
      (name || normalized).toLowerCase().endsWith(".base.eth") ? "base" : "ethereum";
    const avatar = resolved && typeof data.avatar === "string" && data.avatar.trim() ? data.avatar.trim() : null;

    return {
      query: raw,
      direction,
      resolved,
      name: resolved ? name : direction === "forward" ? normalized : null,
      displayName: resolved ? displayName : null,
      address: resolved ? address : direction === "reverse" ? raw : null,
      network,
      avatar,
    };
  } finally {
    clearTimeout(timer);
  }
}
