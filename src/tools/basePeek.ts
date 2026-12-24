const BASE_RPC_URLS = [
  "https://mainnet.base.org",
  "https://base.llamarpc.com",
  "https://base-rpc.publicnode.com",
] as const;

const BASE_USDC_ADDRESS = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const ADDRESS_REGEX = /^0x[0-9a-fA-F]{40}$/;
const TX_HASH_REGEX = /^0x[0-9a-fA-F]{64}$/;
const RPC_TIMEOUT_MS = 5_000;

export interface BaseAddressPeekResult {
  kind: "address";
  address: string;
  ethBalance: string;
  usdcBalance: string;
  type: "contract" | "eoa";
  nonce: number;
  basescanUrl: string;
}

export interface BaseTxPeekResult {
  kind: "tx";
  tx: string;
  found: boolean;
  status: "success" | "reverted" | "pending";
  from: string | null;
  to: string | null;
  valueEth: string | null;
  blockNumber: number | null;
  gasUsed: string | null;
  basescanUrl: string;
}

export type BasePeekResult = BaseAddressPeekResult | BaseTxPeekResult;

export function formatUnits(hexValue: string, decimals: number): string {
  const clean = !hexValue || hexValue === "0x" ? "0x0" : hexValue;
  const raw = BigInt(clean);
  if (raw === 0n) return "0";
  const base = 10n ** BigInt(decimals);
  const whole = raw / base;
  const frac = raw % base;
  if (frac === 0n) return whole.toString();
  const fracStr = frac.toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${whole.toString()}.${fracStr}`;
}

async function baseRpcCall<T>(method: string, params: unknown[]): Promise<T> {
  let lastError: Error | null = null;

  for (const rpcUrl of BASE_RPC_URLS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RPC_TIMEOUT_MS);
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: controller.signal,
      });

      if (!res.ok) {
        lastError = new Error(`RPC ${rpcUrl} returned HTTP ${res.status}`);
        continue;
      }

      const data = (await res.json()) as {
        result?: T;
        error?: { code?: number; message?: string };
      };
      if (data.error) {
        lastError = new Error(`RPC error (${rpcUrl}): ${data.error.message || "unknown error"}`);
        continue;
      }

      return data.result as T;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new Error(`All Base RPC endpoints failed for ${method}`);
}

export async function peekBaseOnchain(input: {
  address?: string;
  tx?: string;
}): Promise<BasePeekResult> {
  const address = input.address?.trim();
  const tx = input.tx?.trim();

  if (address && tx) {
    throw new Error('Provide either "address" or "tx", not both');
  }
  if (!address && !tx) {
    throw new Error('Missing required parameter: provide either "address" (0x + 40 hex) or "tx" (0x + 64 hex)');
  }

  if (address) {
    if (!ADDRESS_REGEX.test(address)) {
      throw new Error(`Invalid Base address format: "${address}". Expected 0x followed by 40 hex characters.`);
    }

    const balanceOfData = `0x70a08231${address.slice(2).toLowerCase().padStart(64, "0")}`;

    const [ethHex, codeHex, nonceHex, usdcHex] = await Promise.all([
      baseRpcCall<string>("eth_getBalance", [address, "latest"]),
      baseRpcCall<string>("eth_getCode", [address, "latest"]),
      baseRpcCall<string>("eth_getTransactionCount", [address, "latest"]),
      baseRpcCall<string>("eth_call", [
        { to: BASE_USDC_ADDRESS, data: balanceOfData },
        "latest",
      ]),
    ]);

    const isContract = Boolean(codeHex && codeHex !== "0x" && codeHex !== "0x0" && codeHex.length > 2);
    const nonce = nonceHex && nonceHex !== "0x" ? Number(BigInt(nonceHex)) : 0;

    return {
      kind: "address",
      address,
      ethBalance: formatUnits(ethHex || "0x0", 18),
      usdcBalance: formatUnits(usdcHex || "0x0", 6),
      type: isContract ? "contract" : "eoa",
      nonce,
      basescanUrl: `https://basescan.org/address/${address}`,
    };
  }

  if (!TX_HASH_REGEX.test(tx!)) {
    throw new Error(`Invalid Base transaction hash: "${tx}". Expected 0x followed by 64 hex characters.`);
  }

  interface RpcTx {
    from?: string;
    to?: string | null;
    value?: string;
    blockNumber?: string | null;
  }
  interface RpcReceipt {
    status?: string;
    blockNumber?: string;
    gasUsed?: string;
  }

  const [txObj, receipt] = await Promise.all([
    baseRpcCall<RpcTx | null>("eth_getTransactionByHash", [tx]),
    baseRpcCall<RpcReceipt | null>("eth_getTransactionReceipt", [tx]),
  ]);

  if (!txObj) {
    return {
      kind: "tx",
      tx: tx!,
      found: false,
      status: "pending",
      from: null,
      to: null,
      valueEth: null,
      blockNumber: null,
      gasUsed: null,
      basescanUrl: `https://basescan.org/tx/${tx}`,
    };
  }

  const status: BaseTxPeekResult["status"] = !receipt
    ? "pending"
    : receipt.status === "0x1"
      ? "success"
      : "reverted";

  const blockHex = receipt?.blockNumber ?? txObj.blockNumber ?? null;
  const blockNumber = blockHex && blockHex !== "0x" ? Number(BigInt(blockHex)) : null;
  const gasUsed = receipt?.gasUsed && receipt.gasUsed !== "0x" ? BigInt(receipt.gasUsed).toString() : null;

  return {
    kind: "tx",
    tx: tx!,
    found: true,
    status,
    from: txObj.from ?? null,
    to: txObj.to ?? null,
    valueEth: txObj.value ? formatUnits(txObj.value, 18) : "0",
    blockNumber,
    gasUsed,
    basescanUrl: `https://basescan.org/tx/${tx}`,
  };
}
