export class BaseTxDecodeInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BaseTxDecodeInputError";
  }
}

export class BaseTxNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BaseTxNotFoundError";
  }
}

export interface DecodedErc20Event {
  type: "Transfer" | "Approval";
  tokenAddress: string;
  tokenSymbol: string | null;
  tokenDecimals: number | null;
  from: string;
  to: string;
  amountRaw: string;
  amountFormatted: string | null;
  logIndex: number;
}

export interface BaseTxDecodeResult {
  txHash: string;
  network: "base";
  status: "success" | "reverted" | "pending";
  blockNumber: number | null;
  from: string;
  to: string | null;
  nonce: number;
  valueWei: string;
  valueEth: string;
  gasLimit: number;
  gasUsed: number | null;
  effectiveGasPriceGwei: number | null;
  feeEth: string | null;
  feeUsd: number | null;
  ethPriceUsd: number | null;
  methodSelector: string | null;
  methodName: string | null;
  erc20Events: DecodedErc20Event[];
}

const BASE_RPC = "https://mainnet.base.org";
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const APPROVAL_TOPIC = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";

const KNOWN_SELECTORS: Record<string, string> = {
  "0xa9059cbb": "transfer(address,uint256)",
  "0x095ea7b3": "approve(address,uint256)",
  "0x23b872dd": "transferFrom(address,address,uint256)",
  "0xe3ee160e": "transferWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)",
  "0xcf092995": "transferWithAuthorization(address,address,uint256,uint256,uint256,bytes32,bytes)",
  "0xef55bec6": "receiveWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)",
  "0x38ed1739": "swapExactTokensForTokens",
  "0x7ff36ab5": "swapExactETHForTokens",
  "0x18cbafe5": "swapExactTokensForETH",
  "0x3593564c": "execute(bytes,bytes[],uint256)",
  "0xac9650d8": "multicall(bytes[])",
  "0x5ae401dc": "multicall(uint256,bytes[])",
  "0x414bf389": "exactInputSingle",
  "0xc04b8d59": "exactInput",
  "0xd0e30db0": "deposit()",
  "0x2e1a7d4d": "withdraw(uint256)",
  "0x42842e0e": "safeTransferFrom(address,address,uint256)",
  "0xa22cb465": "setApprovalForAll(address,bool)",
  "0xd505accf": "permit(address,address,uint256,uint256,uint8,bytes32,bytes32)",
  "0x40c10f19": "mint(address,uint256)",
  "0x42966c68": "burn(uint256)",
  "0x1249c58b": "mint()",
};

const KNOWN_BASE_TOKENS: Record<string, { symbol: string; decimals: number }> = {
  "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913": { symbol: "USDC", decimals: 6 },
  "0x4200000000000000000000000000000000000006": { symbol: "WETH", decimals: 18 },
  "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf": { symbol: "cbBTC", decimals: 8 },
  "0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec22": { symbol: "cbETH", decimals: 18 },
  "0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca": { symbol: "USDbC", decimals: 6 },
  "0x50c5725949a6f0c72e6c4a641f24049a917db0cb": { symbol: "DAI", decimals: 18 },
  "0x940181a94a35a4569e4529a3cdfb74e38fd98631": { symbol: "AERO", decimals: 18 },
};

function formatUnits(raw: bigint, decimals: number, maxFrac = 6): string {
  const neg = raw < 0n;
  const abs = neg ? -raw : raw;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const rem = abs % base;
  if (rem === 0n) return `${neg ? "-" : ""}${whole}`;
  const fracStr = rem.toString().padStart(decimals, "0").slice(0, maxFrac).replace(/0+$/, "");
  return fracStr ? `${neg ? "-" : ""}${whole}.${fracStr}` : `${neg ? "-" : ""}${whole}`;
}

function topicToAddress(topic: string): string {
  const clean = topic.toLowerCase().replace(/^0x/, "");
  return "0x" + clean.slice(-40).padStart(40, "0");
}

function hexToBigInt(hex: string | null | undefined): bigint {
  if (!hex || hex === "0x") return 0n;
  return BigInt(hex);
}

async function rpcCall(method: string, params: unknown[]): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(BASE_RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Base RPC HTTP ${res.status}`);
    const data = (await res.json()) as { result?: unknown; error?: { message?: string } };
    if (data.error) throw new Error(data.error.message || "Base RPC error");
    return data.result;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchEthPriceUsd(): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch("https://api.coinbase.com/v2/prices/ETH-USD/spot", {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { data?: { amount?: string } };
    const n = Number(data.data?.amount);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function decodeBaseTx(input: { txHash: string }): Promise<BaseTxDecodeResult> {
  const txHash = (input.txHash || "").trim().toLowerCase();
  if (!/^0x[0-9a-f]{64}$/.test(txHash)) {
    throw new BaseTxDecodeInputError('Invalid "txHash": expected 0x followed by 64 hex characters');
  }

  const [txRaw, receiptRaw, ethPriceUsd] = await Promise.all([
    rpcCall("eth_getTransactionByHash", [txHash]),
    rpcCall("eth_getTransactionReceipt", [txHash]),
    fetchEthPriceUsd(),
  ]);

  const tx = txRaw as {
    hash?: string;
    blockNumber?: string | null;
    from?: string;
    to?: string | null;
    nonce?: string;
    value?: string;
    gas?: string;
    gasPrice?: string;
    input?: string;
  } | null;

  if (!tx) {
    throw new BaseTxNotFoundError(`Transaction not found on Base mainnet: ${txHash}`);
  }

  const receipt = receiptRaw as {
    status?: string;
    blockNumber?: string;
    gasUsed?: string;
    effectiveGasPrice?: string;
    logs?: Array<{
      address?: string;
      topics?: string[];
      data?: string;
      logIndex?: string;
    }>;
  } | null;

  const status: "success" | "reverted" | "pending" = !receipt
    ? "pending"
    : receipt.status === "0x1"
      ? "success"
      : "reverted";

  const blockHex = receipt?.blockNumber || tx.blockNumber;
  const blockNumber = blockHex ? Number(BigInt(blockHex)) : null;
  const valueWei = hexToBigInt(tx.value);
  const gasLimit = Number(hexToBigInt(tx.gas));
  const gasUsed = receipt?.gasUsed ? Number(hexToBigInt(receipt.gasUsed)) : null;
  const effPriceWei = receipt?.effectiveGasPrice
    ? hexToBigInt(receipt.effectiveGasPrice)
    : tx.gasPrice
      ? hexToBigInt(tx.gasPrice)
      : null;

  const effectiveGasPriceGwei =
    effPriceWei !== null ? Math.round((Number(effPriceWei) / 1e9) * 1e6) / 1e6 : null;

  let feeEth: string | null = null;
  let feeUsd: number | null = null;
  if (gasUsed !== null && effPriceWei !== null) {
    const feeWei = BigInt(gasUsed) * effPriceWei;
    feeEth = formatUnits(feeWei, 18, 9);
    if (ethPriceUsd !== null) {
      const feeEthNum = Number(feeWei) / 1e18;
      feeUsd = Math.round(feeEthNum * ethPriceUsd * 1e6) / 1e6;
    }
  }

  const inputData = (tx.input || "0x").toLowerCase();
  const methodSelector = inputData.length >= 10 ? inputData.slice(0, 10) : null;
  const methodName = methodSelector
    ? KNOWN_SELECTORS[methodSelector] ?? null
    : tx.to
      ? "nativeTransfer"
      : "contractDeployment";

  const erc20Events: DecodedErc20Event[] = [];
  for (const log of receipt?.logs || []) {
    const topics = log.topics || [];
    const t0 = (topics[0] || "").toLowerCase();
    if ((t0 === TRANSFER_TOPIC || t0 === APPROVAL_TOPIC) && topics.length >= 3) {
      const tokenAddress = (log.address || "").toLowerCase();
      const known = KNOWN_BASE_TOKENS[tokenAddress];
      const amountRaw = hexToBigInt(log.data);
      erc20Events.push({
        type: t0 === TRANSFER_TOPIC ? "Transfer" : "Approval",
        tokenAddress,
        tokenSymbol: known?.symbol ?? null,
        tokenDecimals: known?.decimals ?? null,
        from: topicToAddress(topics[1]),
        to: topicToAddress(topics[2]),
        amountRaw: amountRaw.toString(),
        amountFormatted: known ? formatUnits(amountRaw, known.decimals, 6) : null,
        logIndex: log.logIndex ? Number(BigInt(log.logIndex)) : 0,
      });
    }
  }

  return {
    txHash,
    network: "base",
    status,
    blockNumber,
    from: (tx.from || "").toLowerCase(),
    to: tx.to ? tx.to.toLowerCase() : null,
    nonce: Number(hexToBigInt(tx.nonce)),
    valueWei: valueWei.toString(),
    valueEth: formatUnits(valueWei, 18, 6),
    gasLimit,
    gasUsed,
    effectiveGasPriceGwei,
    feeEth,
    feeUsd,
    ethPriceUsd,
    methodSelector,
    methodName,
    erc20Events,
  };
}
