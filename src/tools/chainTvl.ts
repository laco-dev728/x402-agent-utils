const DEFILLAMA_CHAINS_URL = "https://api.llama.fi/v2/chains";
const FETCH_TIMEOUT_MS = 8_000;

export class ChainTvlInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChainTvlInputError";
  }
}

interface RawLlamaChain {
  gecko_id?: string | null;
  tvl?: number;
  tokenSymbol?: string | null;
  cmcId?: string | null;
  name?: string;
  chainId?: number | string | null;
}

export interface RankedChainTvl {
  rank: number;
  name: string;
  tvlUsd: number;
  marketSharePct: number;
  tokenSymbol: string | null;
  chainId: number | string | null;
  geckoId: string | null;
}

export interface ChainTvlResult {
  source: "defillama";
  fetchedAt: string;
  totalChainsCount: number;
  totalDefiTvlUsd: number;
  matchedChain: RankedChainTvl | null;
  topChains: RankedChainTvl[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export async function getChainTvl(input: {
  chain?: string;
  limit?: number;
  minTvlUsd?: number;
}): Promise<ChainTvlResult> {
  const limit = input.limit === undefined ? 15 : Math.floor(input.limit);
  if (!Number.isFinite(limit) || limit < 1 || limit > 50) {
    throw new ChainTvlInputError('Parameter "limit" must be an integer between 1 and 50.');
  }

  const minTvlUsd = input.minTvlUsd === undefined ? 0 : input.minTvlUsd;
  if (!Number.isFinite(minTvlUsd) || minTvlUsd < 0) {
    throw new ChainTvlInputError('Parameter "minTvlUsd" must be a non-negative number.');
  }

  const chainQuery = typeof input.chain === "string" ? input.chain.trim() : "";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  let rawChains: RawLlamaChain[];
  try {
    const res = await fetch(DEFILLAMA_CHAINS_URL, {
      method: "GET",
      signal: controller.signal,
      headers: {
        "User-Agent": "AgentUtils-x402/1.6 (+https://x402.org)",
        Accept: "application/json",
      },
    });
    if (!res.ok) {
      throw new Error(`DefiLlama API returned HTTP ${res.status}`);
    }
    const parsed = await res.json();
    if (!Array.isArray(parsed)) {
      throw new Error("Unexpected DefiLlama response format");
    }
    rawChains = parsed as RawLlamaChain[];
  } catch (err) {
    if (err instanceof ChainTvlInputError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`DefiLlama request timed out after ${FETCH_TIMEOUT_MS / 1000}s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const valid = rawChains
    .filter((c) => typeof c.name === "string" && c.name.trim().length > 0 && typeof c.tvl === "number" && Number.isFinite(c.tvl) && c.tvl > 0)
    .sort((a, b) => (b.tvl ?? 0) - (a.tvl ?? 0));

  const totalDefiTvlUsd = valid.reduce((sum, c) => sum + (c.tvl ?? 0), 0);

  const ranked: RankedChainTvl[] = valid.map((c, idx) => {
    const tvl = c.tvl ?? 0;
    const share = totalDefiTvlUsd > 0 ? (tvl / totalDefiTvlUsd) * 100 : 0;
    return {
      rank: idx + 1,
      name: c.name!.trim(),
      tvlUsd: round2(tvl),
      marketSharePct: round4(share),
      tokenSymbol: typeof c.tokenSymbol === "string" && c.tokenSymbol.trim() ? c.tokenSymbol.trim() : null,
      chainId: c.chainId ?? null,
      geckoId: typeof c.gecko_id === "string" && c.gecko_id.trim() ? c.gecko_id.trim() : null,
    };
  });

  let matchedChain: RankedChainTvl | null = null;
  if (chainQuery) {
    const q = chainQuery.toLowerCase();
    matchedChain =
      ranked.find((c) => c.name.toLowerCase() === q) ||
      ranked.find((c) => c.tokenSymbol?.toLowerCase() === q) ||
      ranked.find((c) => c.name.toLowerCase().startsWith(q)) ||
      ranked.find((c) => c.name.toLowerCase().includes(q)) ||
      null;
  }

  const topChains = ranked
    .filter((c) => c.tvlUsd >= minTvlUsd)
    .slice(0, limit);

  return {
    source: "defillama",
    fetchedAt: new Date().toISOString(),
    totalChainsCount: ranked.length,
    totalDefiTvlUsd: round2(totalDefiTvlUsd),
    matchedChain,
    topChains,
  };
}
