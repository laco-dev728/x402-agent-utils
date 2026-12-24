export class DexQuoteInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DexQuoteInputError";
  }
}

export interface DexQuoteInput {
  query: string;
  chain?: string;
  limit?: number;
}

export interface DexPairQuote {
  chainId: string;
  dexId: string;
  pairAddress: string;
  baseToken: {
    address: string;
    symbol: string;
    name: string;
  };
  quoteToken: {
    symbol: string;
  };
  priceUsd: number | null;
  liquidityUsd: number | null;
  fdv: number | null;
  marketCap: number | null;
  volume24hUsd: number | null;
  priceChange: {
    m5: number | null;
    h1: number | null;
    h6: number | null;
    h24: number | null;
  };
  txns24h: {
    buys: number | null;
    sells: number | null;
  };
  url: string | null;
}

export interface DexQuoteResult {
  query: string;
  lookupType: "token" | "search";
  chainFilter: string | null;
  totalMatched: number;
  returnedCount: number;
  topPair: DexPairQuote | null;
  pairs: DexPairQuote[];
  summary: string;
}

const DEXSCREENER_TIMEOUT_MS = 6_000;
const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function toNumberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function isTokenAddress(query: string): boolean {
  return EVM_ADDRESS_RE.test(query) || SOLANA_ADDRESS_RE.test(query);
}

interface RawDexPair {
  chainId?: string;
  dexId?: string;
  pairAddress?: string;
  url?: string;
  baseToken?: { address?: string; symbol?: string; name?: string };
  quoteToken?: { symbol?: string };
  priceUsd?: string | number;
  liquidity?: { usd?: number | string };
  fdv?: number | string;
  marketCap?: number | string;
  volume?: { h24?: number | string };
  priceChange?: { m5?: number | string; h1?: number | string; h6?: number | string; h24?: number | string };
  txns?: { h24?: { buys?: number; sells?: number } };
}

export async function getDexQuote(input: DexQuoteInput): Promise<DexQuoteResult> {
  const query = typeof input.query === "string" ? input.query.trim() : "";
  if (!query) {
    throw new DexQuoteInputError('Missing required parameter "query" (token address, ticker, or name)');
  }
  if (query.length > 120) {
    throw new DexQuoteInputError('Parameter "query" must be 120 characters or fewer');
  }

  const chainFilter =
    typeof input.chain === "string" && input.chain.trim()
      ? input.chain.trim().toLowerCase()
      : null;

  let limit = 5;
  if (input.limit !== undefined && input.limit !== null) {
    const n = Number(input.limit);
    if (!Number.isInteger(n) || n < 1 || n > 10) {
      throw new DexQuoteInputError('Parameter "limit" must be an integer between 1 and 10');
    }
    limit = n;
  }

  const lookupType: "token" | "search" = isTokenAddress(query) ? "token" : "search";
  const endpoint =
    lookupType === "token"
      ? `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(query)}`
      : `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(query)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEXSCREENER_TIMEOUT_MS);

  let rawPairs: RawDexPair[] = [];
  try {
    const res = await fetch(endpoint, {
      method: "GET",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "AgentUtils-x402/1.8 (+https://x402.org)",
      },
    });
    if (!res.ok) {
      throw new Error(`DexScreener API returned HTTP ${res.status}`);
    }
    const data = (await res.json()) as { pairs?: RawDexPair[] | null };
    rawPairs = Array.isArray(data.pairs) ? data.pairs : [];
  } catch (err) {
    if (err instanceof DexQuoteInputError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`DexScreener request timed out after ${DEXSCREENER_TIMEOUT_MS}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const filtered = chainFilter
    ? rawPairs.filter((p) => (p.chainId || "").toLowerCase() === chainFilter)
    : rawPairs;

  const normalized: DexPairQuote[] = filtered.map((p) => ({
    chainId: String(p.chainId || "unknown"),
    dexId: String(p.dexId || "unknown"),
    pairAddress: String(p.pairAddress || ""),
    baseToken: {
      address: String(p.baseToken?.address || ""),
      symbol: String(p.baseToken?.symbol || ""),
      name: String(p.baseToken?.name || ""),
    },
    quoteToken: {
      symbol: String(p.quoteToken?.symbol || ""),
    },
    priceUsd: toNumberOrNull(p.priceUsd),
    liquidityUsd: toNumberOrNull(p.liquidity?.usd),
    fdv: toNumberOrNull(p.fdv),
    marketCap: toNumberOrNull(p.marketCap),
    volume24hUsd: toNumberOrNull(p.volume?.h24),
    priceChange: {
      m5: toNumberOrNull(p.priceChange?.m5),
      h1: toNumberOrNull(p.priceChange?.h1),
      h6: toNumberOrNull(p.priceChange?.h6),
      h24: toNumberOrNull(p.priceChange?.h24),
    },
    txns24h: {
      buys: toNumberOrNull(p.txns?.h24?.buys),
      sells: toNumberOrNull(p.txns?.h24?.sells),
    },
    url: typeof p.url === "string" ? p.url : null,
  }));

  normalized.sort((a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1));

  const pairs = normalized.slice(0, limit);
  const topPair = pairs[0] ?? null;

  let summary: string;
  if (!topPair) {
    summary = chainFilter
      ? `No DEX pairs found for "${query}" on chain "${chainFilter}".`
      : `No DEX pairs found for "${query}".`;
  } else {
    const priceStr = topPair.priceUsd !== null ? `$${topPair.priceUsd}` : "N/A";
    const liqStr =
      topPair.liquidityUsd !== null
        ? `$${Math.round(topPair.liquidityUsd).toLocaleString("en-US")}`
        : "N/A";
    summary = `Top pair for ${topPair.baseToken.symbol || query}/${topPair.quoteToken.symbol || "?"} on ${topPair.chainId} (${topPair.dexId}): price ${priceStr}, liquidity ${liqStr} (${normalized.length} matched).`;
  }

  return {
    query,
    lookupType,
    chainFilter,
    totalMatched: normalized.length,
    returnedCount: pairs.length,
    topPair,
    pairs,
    summary,
  };
}
