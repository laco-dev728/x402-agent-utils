export interface GasQuoteInput {
  chain?: string;
  gasLimit?: number;
}

export interface TxCostEstimate {
  gasLimit: number;
  nativeCost: number;
  usdCost: number | null;
}

export interface ChainGasQuote {
  chain: string;
  chainId: number;
  nativeSymbol: "ETH" | "POL";
  nativePriceUsd: number | null;
  blockNumber: number | null;
  gasPriceGwei: number;
  baseFeeGwei: number | null;
  priorityFeeGwei: number | null;
  recommendedMaxFeeGwei: number;
  estimates: {
    nativeTransfer: TxCostEstimate;
    erc20Transfer: TxCostEstimate;
    dexSwap: TxCostEstimate;
    nftMint: TxCostEstimate;
    custom?: TxCostEstimate;
  };
}

export interface MultiChainGasQuote {
  mode: "all";
  cheapestChain: string | null;
  chains: ChainGasQuote[];
  failedChains: string[];
}

interface EvmChainConfig {
  key: "base" | "ethereum" | "arbitrum" | "optimism" | "polygon";
  chainId: number;
  nativeSymbol: "ETH" | "POL";
  rpcUrl: string;
}

const CHAIN_CONFIGS: Record<EvmChainConfig["key"], EvmChainConfig> = {
  base: {
    key: "base",
    chainId: 8453,
    nativeSymbol: "ETH",
    rpcUrl: "https://mainnet.base.org",
  },
  ethereum: {
    key: "ethereum",
    chainId: 1,
    nativeSymbol: "ETH",
    rpcUrl: "https://ethereum-rpc.publicnode.com",
  },
  arbitrum: {
    key: "arbitrum",
    chainId: 42161,
    nativeSymbol: "ETH",
    rpcUrl: "https://arb1.arbitrum.io/rpc",
  },
  optimism: {
    key: "optimism",
    chainId: 10,
    nativeSymbol: "ETH",
    rpcUrl: "https://mainnet.optimism.io",
  },
  polygon: {
    key: "polygon",
    chainId: 137,
    nativeSymbol: "POL",
    rpcUrl: "https://polygon-bor-rpc.publicnode.com",
  },
};

const CHAIN_ALIASES: Record<string, EvmChainConfig["key"] | "all"> = {
  base: "base",
  "8453": "base",
  ethereum: "ethereum",
  eth: "ethereum",
  mainnet: "ethereum",
  "1": "ethereum",
  arbitrum: "arbitrum",
  arb: "arbitrum",
  "42161": "arbitrum",
  optimism: "optimism",
  op: "optimism",
  "10": "optimism",
  polygon: "polygon",
  matic: "polygon",
  pol: "polygon",
  "137": "polygon",
  all: "all",
};

function hexToBigInt(hex: unknown): bigint | null {
  if (typeof hex !== "string" || !/^0x[0-9a-fA-F]+$/.test(hex)) return null;
  try {
    return BigInt(hex);
  } catch {
    return null;
  }
}

function weiToGwei(wei: bigint): number {
  return Math.round((Number(wei) / 1e9) * 1e6) / 1e6;
}

function computeEstimate(
  gasLimit: number,
  effectiveWei: bigint,
  nativePriceUsd: number | null
): TxCostEstimate {
  const totalWei = BigInt(gasLimit) * effectiveWei;
  const nativeCost = Math.round((Number(totalWei) / 1e18) * 1e9) / 1e9;
  const usdCost =
    nativePriceUsd !== null
      ? Math.round(nativeCost * nativePriceUsd * 1e6) / 1e6
      : null;
  return { gasLimit, nativeCost, usdCost };
}

async function fetchCoinbaseSpot(symbol: "ETH" | "POL"): Promise<number | null> {
  try {
    const res = await fetch(`https://api.coinbase.com/v2/prices/${symbol}-USD/spot`, {
      headers: { Accept: "application/json", "User-Agent": "x402-agent-utils/1.0" },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { amount?: string } };
    const price = Number(json.data?.amount);
    return Number.isFinite(price) && price > 0 ? price : null;
  } catch {
    return null;
  }
}

async function fetchChainGas(
  cfg: EvmChainConfig,
  nativePriceUsd: number | null,
  customGasLimit?: number
): Promise<ChainGasQuote> {
  const batchPayload = [
    { jsonrpc: "2.0", id: 1, method: "eth_gasPrice", params: [] },
    { jsonrpc: "2.0", id: 2, method: "eth_maxPriorityFeePerGas", params: [] },
    { jsonrpc: "2.0", id: 3, method: "eth_getBlockByNumber", params: ["latest", false] },
  ];

  const res = await fetch(cfg.rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(batchPayload),
    signal: AbortSignal.timeout(5500),
  });

  if (!res.ok) {
    throw new Error(`RPC error for ${cfg.key}: HTTP ${res.status}`);
  }

  const arr = (await res.json()) as Array<{
    id?: number;
    result?: unknown;
    error?: { message?: string };
  }>;

  if (!Array.isArray(arr)) {
    throw new Error(`Invalid batch RPC response from ${cfg.key}`);
  }

  const gasPriceWei = hexToBigInt(arr.find((r) => r.id === 1)?.result);
  const priorityFeeWei = hexToBigInt(arr.find((r) => r.id === 2)?.result);
  const blockObj = arr.find((r) => r.id === 3)?.result as
    | { number?: string; baseFeePerGas?: string }
    | undefined;

  const baseFeeWei = hexToBigInt(blockObj?.baseFeePerGas);
  const blockNumBig = hexToBigInt(blockObj?.number);

  if (gasPriceWei === null && baseFeeWei === null) {
    throw new Error(`Could not read gas metrics from ${cfg.key} RPC`);
  }

  const effectiveGasPriceWei =
    gasPriceWei ?? (baseFeeWei ?? 0n) + (priorityFeeWei ?? 0n);

  const recommendedMaxFeeWei =
    baseFeeWei !== null
      ? baseFeeWei * 2n + (priorityFeeWei ?? 0n)
      : effectiveGasPriceWei;

  const estimates: ChainGasQuote["estimates"] = {
    nativeTransfer: computeEstimate(21_000, effectiveGasPriceWei, nativePriceUsd),
    erc20Transfer: computeEstimate(65_000, effectiveGasPriceWei, nativePriceUsd),
    dexSwap: computeEstimate(180_000, effectiveGasPriceWei, nativePriceUsd),
    nftMint: computeEstimate(150_000, effectiveGasPriceWei, nativePriceUsd),
  };

  if (customGasLimit !== undefined) {
    estimates.custom = computeEstimate(
      customGasLimit,
      effectiveGasPriceWei,
      nativePriceUsd
    );
  }

  return {
    chain: cfg.key,
    chainId: cfg.chainId,
    nativeSymbol: cfg.nativeSymbol,
    nativePriceUsd,
    blockNumber: blockNumBig !== null ? Number(blockNumBig) : null,
    gasPriceGwei: weiToGwei(effectiveGasPriceWei),
    baseFeeGwei: baseFeeWei !== null ? weiToGwei(baseFeeWei) : null,
    priorityFeeGwei: priorityFeeWei !== null ? weiToGwei(priorityFeeWei) : null,
    recommendedMaxFeeGwei: weiToGwei(recommendedMaxFeeWei),
    estimates,
  };
}

export async function estimateGasQuote(
  input: GasQuoteInput = {}
): Promise<ChainGasQuote | MultiChainGasQuote> {
  const rawChain = (input.chain ?? "base").trim().toLowerCase();
  const target = CHAIN_ALIASES[rawChain];
  if (!target) {
    throw new Error(
      `Unsupported chain "${input.chain}". Supported: base, ethereum, arbitrum, optimism, polygon, all`
    );
  }

  let customGasLimit: number | undefined;
  if (input.gasLimit !== undefined) {
    const n = Number(input.gasLimit);
    if (!Number.isInteger(n) || n < 21_000 || n > 30_000_000) {
      throw new Error(
        'Invalid "gasLimit". Must be an integer between 21000 and 30000000.'
      );
    }
    customGasLimit = n;
  }

  if (target === "all") {
    const [ethPrice, polPrice] = await Promise.all([
      fetchCoinbaseSpot("ETH"),
      fetchCoinbaseSpot("POL"),
    ]);

    const chainList = Object.values(CHAIN_CONFIGS);
    const settled = await Promise.allSettled(
      chainList.map((cfg) =>
        fetchChainGas(
          cfg,
          cfg.nativeSymbol === "POL" ? polPrice : ethPrice,
          customGasLimit
        )
      )
    );

    const chains: ChainGasQuote[] = [];
    const failedChains: string[] = [];

    settled.forEach((res, idx) => {
      if (res.status === "fulfilled") {
        chains.push(res.value);
      } else {
        failedChains.push(chainList[idx].key);
      }
    });

    if (chains.length === 0) {
      throw new Error("All EVM chain RPCs failed to respond");
    }

    const withUsd = chains.filter((c) => c.estimates.erc20Transfer.usdCost !== null);
    const cheapest =
      withUsd.length > 0
        ? withUsd.reduce((best, cur) =>
            (cur.estimates.erc20Transfer.usdCost ?? Infinity) <
            (best.estimates.erc20Transfer.usdCost ?? Infinity)
              ? cur
              : best
          ).chain
        : chains[0].chain;

    return {
      mode: "all",
      cheapestChain: cheapest,
      chains,
      failedChains,
    };
  }

  const cfg = CHAIN_CONFIGS[target];
  const nativePriceUsd = await fetchCoinbaseSpot(cfg.nativeSymbol);
  return fetchChainGas(cfg, nativePriceUsd, customGasLimit);
}
