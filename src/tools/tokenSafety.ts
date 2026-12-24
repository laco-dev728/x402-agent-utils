export interface TokenSafetyInput {
  address: string;
  chain?: string | number;
}

export interface TokenSafetyResult {
  address: string;
  chain: string;
  chainId: number;
  name: string | null;
  symbol: string | null;
  verdict: "safe" | "caution" | "danger";
  riskScore: number;
  warnings: string[];
  security: {
    isHoneypot: boolean | null;
    isOpenSource: boolean | null;
    isProxy: boolean | null;
    isMintable: boolean | null;
    isBlacklisted: boolean | null;
    transferPausable: boolean | null;
    canTakeBackOwnership: boolean | null;
    ownerChangeBalance: boolean | null;
    hiddenOwner: boolean | null;
    selfdestruct: boolean | null;
    cannotBuy: boolean | null;
    cannotSellAll: boolean | null;
    slippageModifiable: boolean | null;
    buyTaxPercent: number | null;
    sellTaxPercent: number | null;
    holderCount: number | null;
    ownerAddress: string | null;
    creatorAddress: string | null;
  };
  market: {
    priceUsd: number | null;
    totalLiquidityUsd: number | null;
    volume24hUsd: number | null;
    pairCount: number;
    topDex: string | null;
    topPairUrl: string | null;
    priceChange24hPercent: number | null;
  };
  sources: {
    goplus: "ok" | "not_found" | "error";
    dexscreener: "ok" | "not_found" | "error";
  };
}

interface ChainSpec {
  id: number;
  name: string;
  dexSlug: string;
}

const SUPPORTED_CHAINS: Record<string, ChainSpec> = {
  "8453": { id: 8453, name: "base", dexSlug: "base" },
  base: { id: 8453, name: "base", dexSlug: "base" },
  "1": { id: 1, name: "ethereum", dexSlug: "ethereum" },
  ethereum: { id: 1, name: "ethereum", dexSlug: "ethereum" },
  eth: { id: 1, name: "ethereum", dexSlug: "ethereum" },
  "42161": { id: 42161, name: "arbitrum", dexSlug: "arbitrum" },
  arbitrum: { id: 42161, name: "arbitrum", dexSlug: "arbitrum" },
  arb: { id: 42161, name: "arbitrum", dexSlug: "arbitrum" },
  "10": { id: 10, name: "optimism", dexSlug: "optimism" },
  optimism: { id: 10, name: "optimism", dexSlug: "optimism" },
  op: { id: 10, name: "optimism", dexSlug: "optimism" },
  "137": { id: 137, name: "polygon", dexSlug: "polygon" },
  polygon: { id: 137, name: "polygon", dexSlug: "polygon" },
  matic: { id: 137, name: "polygon", dexSlug: "polygon" },
  "56": { id: 56, name: "bsc", dexSlug: "bsc" },
  bsc: { id: 56, name: "bsc", dexSlug: "bsc" },
  bnb: { id: 56, name: "bsc", dexSlug: "bsc" },
};

const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

function resolveChain(chain?: string | number): ChainSpec {
  if (chain === undefined || chain === null || String(chain).trim() === "") {
    return SUPPORTED_CHAINS["8453"];
  }
  const key = String(chain).trim().toLowerCase();
  const spec = SUPPORTED_CHAINS[key];
  if (!spec) {
    throw new Error(
      `Unsupported chain "${chain}". Supported: base (8453), ethereum (1), arbitrum (42161), optimism (10), polygon (137), bsc (56)`
    );
  }
  return spec;
}

function parseBoolFlag(val: unknown): boolean | null {
  if (val === "1" || val === 1 || val === true) return true;
  if (val === "0" || val === 0 || val === false) return false;
  return null;
}

function parsePercentTax(val: unknown): number | null {
  if (val === undefined || val === null || val === "") return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 10000) / 100; // GoPlus returns 0.05 for 5%
}

function parseIntOrNull(val: unknown): number | null {
  if (val === undefined || val === null || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

interface GoPlusTokenData {
  token_name?: string;
  token_symbol?: string;
  is_honeypot?: string;
  is_open_source?: string;
  is_proxy?: string;
  is_mintable?: string;
  is_blacklisted?: string;
  transfer_pausable?: string;
  can_take_back_ownership?: string;
  owner_change_balance?: string;
  hidden_owner?: string;
  selfdestruct?: string;
  cannot_buy?: string;
  cannot_sell_all?: string;
  slippage_modifiable?: string;
  buy_tax?: string;
  sell_tax?: string;
  holder_count?: string;
  owner_address?: string;
  creator_address?: string;
}

interface DexScreenerPair {
  chainId?: string;
  dexId?: string;
  url?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  quoteToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  liquidity?: { usd?: number };
  volume?: { h24?: number };
  priceChange?: { h24?: number };
}

export async function analyzeTokenSafety(
  input: TokenSafetyInput
): Promise<TokenSafetyResult> {
  const rawAddress = typeof input.address === "string" ? input.address.trim() : "";
  if (!EVM_ADDRESS_RE.test(rawAddress)) {
    throw new Error(
      'Invalid EVM token address. Expected 0x followed by 40 hex characters (e.g. "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913").'
    );
  }

  const chainSpec = resolveChain(input.chain);
  const addrLower = rawAddress.toLowerCase();

  const goplusUrl = `https://api.gopluslabs.io/api/v1/token_security/${chainSpec.id}?contract_addresses=${addrLower}`;
  const dexUrl = `https://api.dexscreener.com/latest/dex/tokens/${rawAddress}`;

  const [goplusFetch, dexFetch] = await Promise.allSettled([
    fetch(goplusUrl, {
      headers: { Accept: "application/json", "User-Agent": "x402-agent-utils/1.0" },
      signal: AbortSignal.timeout(6500),
    }),
    fetch(dexUrl, {
      headers: { Accept: "application/json", "User-Agent": "x402-agent-utils/1.0" },
      signal: AbortSignal.timeout(6500),
    }),
  ]);

  let goplusStatus: "ok" | "not_found" | "error" = "error";
  let gpData: GoPlusTokenData | null = null;

  if (goplusFetch.status === "fulfilled" && goplusFetch.value.ok) {
    try {
      const json = (await goplusFetch.value.json()) as {
        code?: number;
        result?: Record<string, GoPlusTokenData>;
      };
      const entry = json.result?.[addrLower] ?? json.result?.[rawAddress];
      if (entry && Object.keys(entry).length > 0) {
        gpData = entry;
        goplusStatus = "ok";
      } else {
        goplusStatus = "not_found";
      }
    } catch {
      goplusStatus = "error";
    }
  }

  let dexStatus: "ok" | "not_found" | "error" = "error";
  let matchedPairs: DexScreenerPair[] = [];

  if (dexFetch.status === "fulfilled" && dexFetch.value.ok) {
    try {
      const json = (await dexFetch.value.json()) as { pairs?: DexScreenerPair[] | null };
      const allPairs = Array.isArray(json.pairs) ? json.pairs : [];
      const chainPairs = allPairs.filter(
        (p) => (p.chainId || "").toLowerCase() === chainSpec.dexSlug
      );
      matchedPairs = chainPairs;
      dexStatus = chainPairs.length > 0 ? "ok" : "not_found";
    } catch {
      dexStatus = "error";
    }
  }

  if (goplusStatus === "error" && dexStatus === "error") {
    throw new Error("Upstream token security and DEX market data providers are unavailable");
  }

  // Extract security flags from GoPlus
  const security = {
    isHoneypot: parseBoolFlag(gpData?.is_honeypot),
    isOpenSource: parseBoolFlag(gpData?.is_open_source),
    isProxy: parseBoolFlag(gpData?.is_proxy),
    isMintable: parseBoolFlag(gpData?.is_mintable),
    isBlacklisted: parseBoolFlag(gpData?.is_blacklisted),
    transferPausable: parseBoolFlag(gpData?.transfer_pausable),
    canTakeBackOwnership: parseBoolFlag(gpData?.can_take_back_ownership),
    ownerChangeBalance: parseBoolFlag(gpData?.owner_change_balance),
    hiddenOwner: parseBoolFlag(gpData?.hidden_owner),
    selfdestruct: parseBoolFlag(gpData?.selfdestruct),
    cannotBuy: parseBoolFlag(gpData?.cannot_buy),
    cannotSellAll: parseBoolFlag(gpData?.cannot_sell_all),
    slippageModifiable: parseBoolFlag(gpData?.slippage_modifiable),
    buyTaxPercent: parsePercentTax(gpData?.buy_tax),
    sellTaxPercent: parsePercentTax(gpData?.sell_tax),
    holderCount: parseIntOrNull(gpData?.holder_count),
    ownerAddress: gpData?.owner_address || null,
    creatorAddress: gpData?.creator_address || null,
  };

  // Extract market metrics from DexScreener
  const sortedPairs = [...matchedPairs].sort(
    (a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0)
  );
  const topPair = sortedPairs[0];

  let totalLiquidityUsd: number | null = null;
  let volume24hUsd: number | null = null;
  if (sortedPairs.length > 0) {
    totalLiquidityUsd =
      Math.round(
        sortedPairs.reduce((acc, p) => acc + (Number(p.liquidity?.usd) || 0), 0) * 100
      ) / 100;
    volume24hUsd =
      Math.round(
        sortedPairs.reduce((acc, p) => acc + (Number(p.volume?.h24) || 0), 0) * 100
      ) / 100;
  }

  const topPriceNum = topPair?.priceUsd !== undefined ? Number(topPair.priceUsd) : NaN;
  const priceUsd = Number.isFinite(topPriceNum) ? topPriceNum : null;
  const priceChange24h =
    typeof topPair?.priceChange?.h24 === "number" && Number.isFinite(topPair.priceChange.h24)
      ? topPair.priceChange.h24
      : null;

  // Token name/symbol fallback from DexScreener if GoPlus omitted
  const dexTokenMeta =
    topPair?.baseToken?.address?.toLowerCase() === addrLower
      ? topPair.baseToken
      : topPair?.quoteToken?.address?.toLowerCase() === addrLower
        ? topPair.quoteToken
        : null;

  const name = gpData?.token_name || dexTokenMeta?.name || null;
  const symbol = gpData?.token_symbol || dexTokenMeta?.symbol || null;

  // Risk scoring (0-100)
  let riskScore = 0;
  const warnings: string[] = [];

  if (security.isHoneypot === true) {
    riskScore += 80;
    warnings.push("Honeypot detected: token appears unsellable");
  }
  if (security.cannotSellAll === true) {
    riskScore += 40;
    warnings.push("Holders cannot sell 100% of their token balance");
  }
  if (security.cannotBuy === true) {
    riskScore += 30;
    warnings.push("Token cannot be bought on DEX");
  }
  if (security.selfdestruct === true) {
    riskScore += 35;
    warnings.push("Contract contains selfdestruct capability");
  }
  if (security.ownerChangeBalance === true) {
    riskScore += 35;
    warnings.push("Owner can arbitrarily modify holder balances");
  }
  if (security.canTakeBackOwnership === true) {
    riskScore += 25;
    warnings.push("Owner can reclaim ownership after renouncing");
  }
  if (security.hiddenOwner === true) {
    riskScore += 25;
    warnings.push("Contract has a hidden owner");
  }
  if (security.isOpenSource === false) {
    riskScore += 25;
    warnings.push("Contract source code is not verified/open-source");
  }
  if (security.buyTaxPercent !== null && security.buyTaxPercent > 10) {
    riskScore += 20;
    warnings.push(`High buy tax (${security.buyTaxPercent}%)`);
  } else if (security.buyTaxPercent !== null && security.buyTaxPercent > 5) {
    riskScore += 10;
    warnings.push(`Elevated buy tax (${security.buyTaxPercent}%)`);
  }
  if (security.sellTaxPercent !== null && security.sellTaxPercent > 10) {
    riskScore += 25;
    warnings.push(`High sell tax (${security.sellTaxPercent}%)`);
  } else if (security.sellTaxPercent !== null && security.sellTaxPercent > 5) {
    riskScore += 10;
    warnings.push(`Elevated sell tax (${security.sellTaxPercent}%)`);
  }
  if (security.slippageModifiable === true) {
    riskScore += 15;
    warnings.push("Buy/sell tax can be modified by contract owner");
  }
  if (security.transferPausable === true) {
    riskScore += 8;
    warnings.push("Transfers can be paused by admin/owner");
  }
  if (security.isMintable === true) {
    riskScore += 8;
    warnings.push("Token supply is mintable by privileged role");
  }
  if (security.isProxy === true) {
    riskScore += 6;
    warnings.push("Upgradeable proxy contract (implementation can change)");
  }
  if (security.isBlacklisted === true) {
    riskScore += 6;
    warnings.push("Contract includes address blacklist functionality");
  }
  if (
    dexStatus === "ok" &&
    totalLiquidityUsd !== null &&
    totalLiquidityUsd < 5000 &&
    (security.holderCount === null || security.holderCount < 10_000)
  ) {
    riskScore += 15;
    warnings.push(`Very low DEX liquidity ($${totalLiquidityUsd.toFixed(2)})`);
  }
  if (goplusStatus === "not_found" && dexStatus === "not_found") {
    riskScore += 20;
    warnings.push("Token not indexed by GoPlus or DexScreener on this chain");
  }

  riskScore = Math.min(100, riskScore);
  const verdict: "safe" | "caution" | "danger" =
    riskScore >= 60 ? "danger" : riskScore >= 25 ? "caution" : "safe";

  return {
    address: rawAddress,
    chain: chainSpec.name,
    chainId: chainSpec.id,
    name,
    symbol,
    verdict,
    riskScore,
    warnings,
    security,
    market: {
      priceUsd,
      totalLiquidityUsd,
      volume24hUsd,
      pairCount: sortedPairs.length,
      topDex: topPair?.dexId || null,
      topPairUrl: topPair?.url || null,
      priceChange24hPercent: priceChange24h,
    },
    sources: {
      goplus: goplusStatus,
      dexscreener: dexStatus,
    },
  };
}
