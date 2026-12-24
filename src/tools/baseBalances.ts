import { formatUnits } from "./basePeek";

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

const BASE_RPCS = [
  "https://mainnet.base.org",
  "https://base.llamarpc.com",
  "https://1rpc.io/base",
] as const;

export const BASE_TOKENS = [
  {
    symbol: "USDC",
    name: "USD Coin",
    contract: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    decimals: 6,
    priceKind: "stable" as const,
  },
  {
    symbol: "WETH",
    name: "Wrapped Ether",
    contract: "0x4200000000000000000000000000000000000006",
    decimals: 18,
    priceKind: "eth" as const,
  },
  {
    symbol: "cbBTC",
    name: "Coinbase Wrapped BTC",
    contract: "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf",
    decimals: 8,
    priceKind: "btc" as const,
  },
  {
    symbol: "DAI",
    name: "Dai Stablecoin",
    contract: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb",
    decimals: 18,
    priceKind: "stable" as const,
  },
  {
    symbol: "USDbC",
    name: "USD Base Coin",
    contract: "0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA",
    decimals: 6,
    priceKind: "stable" as const,
  },
] as const;

export class BaseBalancesInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BaseBalancesInputError";
  }
}

export interface TokenBalanceEntry {
  symbol: string;
  name: string;
  contract: string | null;
  decimals: number;
  raw: string;
  formatted: string;
  priceUsd: number | null;
  valueUsd: number | null;
}

export interface BaseBalancesResult {
  address: string;
  network: "base";
  chainId: 8453;
  pricesUsd: {
    eth: number | null;
    btc: number | null;
  };
  balances: TokenBalanceEntry[];
  totalUsd: number;
  hasGasForTx: boolean;
  hasUsdcForX402: boolean;
  nonZeroCount: number;
  basescanUrl: string;
}

interface JsonRpcResponseItem {
  id: number;
  result?: string;
  error?: { code?: number; message?: string };
}

async function fetchCoinbaseSpot(pair: "ETH-USD" | "BTC-USD"): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_000);
  try {
    const res = await fetch(`https://api.coinbase.com/v2/prices/${pair}/spot`, {
      headers: { Accept: "application/json", "User-Agent": "x402-agent-utils/1.4" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { amount?: string } };
    const n = Number(json?.data?.amount);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBatchedBaseRpc(address: string): Promise<Map<number, string>> {
  const padded = address.slice(2).toLowerCase().padStart(64, "0");
  const balanceOfData = `0x70a08231${padded}`;

  const payload = [
    { jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [address, "latest"] },
    ...BASE_TOKENS.map((t, idx) => ({
      jsonrpc: "2.0",
      id: idx + 2,
      method: "eth_call",
      params: [{ to: t.contract, data: balanceOfData }, "latest"],
    })),
  ];

  let lastError: Error | null = null;
  for (const rpcUrl of BASE_RPCS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6_000);
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!res.ok) {
        lastError = new Error(`RPC ${rpcUrl} returned HTTP ${res.status}`);
        continue;
      }
      const data = (await res.json()) as JsonRpcResponseItem[];
      if (!Array.isArray(data) || data.length === 0) {
        lastError = new Error(`RPC ${rpcUrl} returned invalid batch response`);
        continue;
      }
      const map = new Map<number, string>();
      for (const item of data) {
        if (typeof item.id === "number" && typeof item.result === "string") {
          map.set(item.id, item.result);
        }
      }
      if (!map.has(1)) {
        lastError = new Error(`RPC ${rpcUrl} missing eth_getBalance result`);
        continue;
      }
      return map;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new Error("All Base RPC endpoints failed");
}

function hexToBigIntSafe(hex?: string): bigint {
  if (!hex || hex === "0x") return 0n;
  try {
    return BigInt(hex);
  } catch {
    return 0n;
  }
}

function roundUsd(val: number): number {
  return Number(val.toFixed(6));
}

export async function checkBaseBalances(input: {
  address: string;
}): Promise<BaseBalancesResult> {
  const address = typeof input.address === "string" ? input.address.trim() : "";
  if (!ADDRESS_RE.test(address)) {
    throw new BaseBalancesInputError(
      'Invalid Base address. Expected 0x followed by 40 hex characters (e.g. "0x0c6ebca299ffee8114cdbf896aebdda376027df8").'
    );
  }

  const [rpcMap, ethPrice, btcPrice] = await Promise.all([
    fetchBatchedBaseRpc(address),
    fetchCoinbaseSpot("ETH-USD"),
    fetchCoinbaseSpot("BTC-USD"),
  ]);

  const ethHex = rpcMap.get(1) ?? "0x0";
  const ethRaw = hexToBigIntSafe(ethHex);
  const ethFormatted = formatUnits(ethHex, 18);
  const ethValueUsd = ethPrice !== null ? roundUsd(Number(ethFormatted) * ethPrice) : null;

  const balances: TokenBalanceEntry[] = [
    {
      symbol: "ETH",
      name: "Ether",
      contract: null,
      decimals: 18,
      raw: ethRaw.toString(),
      formatted: ethFormatted,
      priceUsd: ethPrice,
      valueUsd: ethValueUsd,
    },
  ];

  let usdcRaw = 0n;

  for (let i = 0; i < BASE_TOKENS.length; i++) {
    const token = BASE_TOKENS[i];
    const hex = rpcMap.get(i + 2) ?? "0x0";
    const raw = hexToBigIntSafe(hex);
    if (token.symbol === "USDC") {
      usdcRaw = raw;
    }
    const formatted = formatUnits(hex, token.decimals);
    let priceUsd: number | null = null;
    if (token.priceKind === "stable") priceUsd = 1;
    else if (token.priceKind === "eth") priceUsd = ethPrice;
    else if (token.priceKind === "btc") priceUsd = btcPrice;

    const valueUsd = priceUsd !== null ? roundUsd(Number(formatted) * priceUsd) : null;

    balances.push({
      symbol: token.symbol,
      name: token.name,
      contract: token.contract,
      decimals: token.decimals,
      raw: raw.toString(),
      formatted,
      priceUsd,
      valueUsd,
    });
  }

  const totalUsd = roundUsd(
    balances.reduce((acc, b) => acc + (b.valueUsd ?? 0), 0)
  );
  const nonZeroCount = balances.filter((b) => BigInt(b.raw) > 0n).length;
  // >= 0.00001 ETH (1e13 wei) is plenty for a standard Base L2 tx
  const hasGasForTx = ethRaw >= 10_000_000_000_000n;
  // >= 0.001 USDC (1000 atomic units) covers micro x402 calls
  const hasUsdcForX402 = usdcRaw >= 1_000n;

  return {
    address,
    network: "base",
    chainId: 8453,
    pricesUsd: {
      eth: ethPrice,
      btc: btcPrice,
    },
    balances,
    totalUsd,
    hasGasForTx,
    hasUsdcForX402,
    nonZeroCount,
    basescanUrl: `https://basescan.org/address/${address}`,
  };
}
