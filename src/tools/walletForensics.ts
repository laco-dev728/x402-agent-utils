import { checkBaseBalances } from "./baseBalances";
import { peekBaseOnchain, type BaseAddressPeekResult } from "./basePeek";
import { inspectBaseContract } from "./contractInfo";
import { resolveEnsName } from "./ensResolve";

const BLOCKSCOUT_BASE = "https://base.blockscout.com/api/v2";
const FETCH_TIMEOUT_MS = 7_500;
const EVM_ADDR_RE = /^0x[a-fA-F0-9]{40}$/;

export class WalletForensicsInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WalletForensicsInputError";
  }
}

interface BlockscoutTxItem {
  hash?: string;
  timestamp?: string;
  status?: string;
  method?: string | null;
  from?: { hash?: string };
  to?: { hash?: string; name?: string | null; is_contract?: boolean } | null;
  value?: string;
  tx_types?: string[];
}

interface BlockscoutTransferItem {
  timestamp?: string;
  from?: { hash?: string };
  to?: { hash?: string };
  token?: { symbol?: string; name?: string; address?: string };
  total?: { value?: string; decimals?: string };
}

export interface WalletForensicsResult {
  analyzedAt: string;
  query: string;
  address: string;
  resolvedEns: string | null;
  network: "base";
  chainId: 8453;
  profile: {
    entityType: "eoa" | "contract";
    classification:
      | "SMART_CONTRACT"
      | "FRESH_WALLET"
      | "EOA_DORMANT"
      | "EOA_ACTIVE"
      | "EOA_HIGH_FREQUENCY"
      | "WHALE";
    nonce: number | null;
    isProxy: boolean | null;
    bytecodeSize: number | null;
  };
  portfolio: {
    totalUsd: number;
    hasGasForTx: boolean;
    hasUsdcForX402: boolean;
    nonZeroTokenCount: number;
    holdings: Array<{
      symbol: string;
      formatted: string;
      valueUsd: number | null;
    }>;
  };
  activitySummary: {
    recentTxCount: number;
    recentTokenTransferCount: number;
    inboundTransferCount: number;
    outboundTransferCount: number;
    failedTxCount: number;
    failedTxRatePct: number;
    uniqueCounterparties: number;
    lastActivityAt: string | null;
    topMethods: Array<{ method: string; count: number }>;
    topCounterparties: Array<{ address: string; label: string | null; interactions: number }>;
  };
  trustScore: number;
  riskSignals: string[];
  positiveSignals: string[];
  basescanUrl: string;
  sourcesStatus: Record<string, "ok" | "error" | "skipped">;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

async function fetchBlockscout<T>(path: string): Promise<T> {
  const res = await fetch(`${BLOCKSCOUT_BASE}${path}`, {
    headers: { Accept: "application/json", "User-Agent": "x402-agent-utils/2.0" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Blockscout HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function runWalletForensics(input: {
  address: string;
}): Promise<WalletForensicsResult> {
  const raw = (input.address ?? "").trim();
  if (!raw) {
    throw new WalletForensicsInputError(
      'Missing required parameter "address" (0x Base address or .eth ENS name)'
    );
  }

  let address = raw;
  let resolvedEns: string | null = null;
  const sourcesStatus: Record<string, "ok" | "error" | "skipped"> = {};

  if (!EVM_ADDR_RE.test(raw)) {
    if (raw.includes(".")) {
      const ens = await resolveEnsName({ query: raw });
      if (!ens.resolved || !ens.address || !EVM_ADDR_RE.test(ens.address)) {
        throw new WalletForensicsInputError(`Could not resolve ENS name "${raw}" to an EVM address`);
      }
      address = ens.address;
      resolvedEns = ens.name ?? raw;
      sourcesStatus.ensResolve = "ok";
    } else {
      throw new WalletForensicsInputError(
        `Invalid address "${raw}": expected 0x-prefixed 40-hex address or .eth ENS name`
      );
    }
  } else {
    sourcesStatus.ensResolve = "skipped";
  }

  const addrLower = address.toLowerCase();

  const [balRes, peekRes, contractRes, txRes, xferRes] = await Promise.allSettled([
    checkBaseBalances({ address }),
    peekBaseOnchain({ address }),
    inspectBaseContract({ address }),
    fetchBlockscout<{ items?: BlockscoutTxItem[] }>(`/addresses/${address}/transactions`),
    fetchBlockscout<{ items?: BlockscoutTransferItem[] }>(`/addresses/${address}/token-transfers`),
  ]);

  sourcesStatus.baseBalances = balRes.status === "fulfilled" ? "ok" : "error";
  sourcesStatus.basePeek = peekRes.status === "fulfilled" ? "ok" : "error";
  sourcesStatus.contractInfo = contractRes.status === "fulfilled" ? "ok" : "error";
  sourcesStatus.blockscoutTxs = txRes.status === "fulfilled" ? "ok" : "error";
  sourcesStatus.blockscoutTransfers = xferRes.status === "fulfilled" ? "ok" : "error";

  if (
    balRes.status === "rejected" &&
    peekRes.status === "rejected" &&
    txRes.status === "rejected"
  ) {
    throw new Error(`All Base on-chain forensics sources failed for ${address}`);
  }

  const bal = balRes.status === "fulfilled" ? balRes.value : null;
  const peek =
    peekRes.status === "fulfilled" && peekRes.value.kind === "address"
      ? (peekRes.value as BaseAddressPeekResult)
      : null;
  const contract = contractRes.status === "fulfilled" ? contractRes.value : null;
  const txs = txRes.status === "fulfilled" && Array.isArray(txRes.value.items) ? txRes.value.items : [];
  const xfers =
    xferRes.status === "fulfilled" && Array.isArray(xferRes.value.items) ? xferRes.value.items : [];

  const isContract = contract?.isContract ?? peek?.type === "contract";
  const nonce = peek?.nonce ?? null;
  const totalUsd = bal?.totalUsd ?? 0;

  // Analyze recent transactions & transfers
  let failedTxCount = 0;
  const methodCounts = new Map<string, number>();
  const counterpartyMap = new Map<string, { label: string | null; count: number }>();

  for (const tx of txs) {
    if (tx.status && tx.status.toLowerCase() !== "ok" && tx.status.toLowerCase() !== "success") {
      failedTxCount++;
    }
    const method = tx.method || (Array.isArray(tx.tx_types) && tx.tx_types[0]) || "transfer";
    methodCounts.set(method, (methodCounts.get(method) ?? 0) + 1);

    const fromH = (tx.from?.hash ?? "").toLowerCase();
    const toH = (tx.to?.hash ?? "").toLowerCase();
    const other = fromH === addrLower ? toH : fromH;
    const otherLabel = fromH === addrLower ? (tx.to?.name ?? null) : null;
    if (other && other !== addrLower) {
      const prev = counterpartyMap.get(other) ?? { label: otherLabel, count: 0 };
      prev.count += 1;
      if (!prev.label && otherLabel) prev.label = otherLabel;
      counterpartyMap.set(other, prev);
    }
  }

  let inboundTransferCount = 0;
  let outboundTransferCount = 0;
  for (const xf of xfers) {
    const toH = (xf.to?.hash ?? "").toLowerCase();
    const fromH = (xf.from?.hash ?? "").toLowerCase();
    if (toH === addrLower) inboundTransferCount++;
    if (fromH === addrLower) outboundTransferCount++;
  }

  const failedTxRatePct = txs.length > 0 ? round2((failedTxCount / txs.length) * 100) : 0;
  const lastActivityAt = txs[0]?.timestamp ?? xfers[0]?.timestamp ?? null;

  const topMethods = [...methodCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([method, count]) => ({ method, count }));

  const topCounterparties = [...counterpartyMap.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 5)
    .map(([addr, info]) => ({ address: addr, label: info.label, interactions: info.count }));

  // Classification
  let classification: WalletForensicsResult["profile"]["classification"] = "EOA_ACTIVE";
  if (isContract) {
    classification = "SMART_CONTRACT";
  } else if (totalUsd >= 100_000) {
    classification = "WHALE";
  } else if ((nonce ?? 0) === 0 && txs.length === 0 && xfers.length === 0) {
    classification = "FRESH_WALLET";
  } else if ((nonce ?? 0) >= 500 || txs.length >= 40) {
    classification = "EOA_HIGH_FREQUENCY";
  } else if (txs.length === 0 && xfers.length === 0) {
    classification = "EOA_DORMANT";
  }

  // Risk & trust scoring
  const riskSignals: string[] = [];
  const positiveSignals: string[] = [];
  let trustScore = 75;

  if (classification === "FRESH_WALLET") {
    riskSignals.push("Fresh wallet with zero prior on-chain transaction history");
    trustScore -= 20;
  } else if ((nonce ?? 0) >= 20 || txs.length >= 10) {
    positiveSignals.push(`Established Base on-chain history (${nonce ?? txs.length} tx(s))`);
    trustScore += 10;
  }

  if (failedTxRatePct >= 30 && txs.length >= 5) {
    riskSignals.push(`High transaction failure rate (${failedTxRatePct}% of recent txs)`);
    trustScore -= 18;
  } else if (txs.length >= 5 && failedTxRatePct <= 5) {
    positiveSignals.push("Clean transaction execution (<5% failed rate)");
    trustScore += 5;
  }

  if (bal?.hasGasForTx) {
    positiveSignals.push("Holds sufficient Base ETH for gas");
  } else if (totalUsd > 0) {
    riskSignals.push("Holds tokens but lacks ETH gas for transactions");
    trustScore -= 5;
  }

  if (bal?.hasUsdcForX402) {
    positiveSignals.push("Funded with Base USDC (x402 payment ready)");
    trustScore += 5;
  }

  if (contract?.isContract && contract.proxy?.isProxy) {
    riskSignals.push(`Upgradeable proxy contract (${contract.proxy.proxyType ?? "proxy"})`);
    trustScore -= 8;
  }

  if (counterpartyMap.size >= 5) {
    positiveSignals.push(`Diverse counterparty graph (${counterpartyMap.size} unique recent addresses)`);
    trustScore += 5;
  }

  trustScore = Math.max(0, Math.min(100, Math.round(trustScore)));

  const holdings = (bal?.balances ?? [])
    .filter((b) => Number(b.formatted) > 0)
    .map((b) => ({
      symbol: b.symbol,
      formatted: b.formatted,
      valueUsd: b.valueUsd,
    }));

  return {
    analyzedAt: new Date().toISOString(),
    query: raw,
    address,
    resolvedEns,
    network: "base",
    chainId: 8453,
    profile: {
      entityType: isContract ? "contract" : "eoa",
      classification,
      nonce,
      isProxy: contract ? contract.proxy.isProxy : null,
      bytecodeSize: contract ? contract.bytecodeSize : null,
    },
    portfolio: {
      totalUsd: round2(totalUsd),
      hasGasForTx: bal?.hasGasForTx ?? false,
      hasUsdcForX402: bal?.hasUsdcForX402 ?? false,
      nonZeroTokenCount: holdings.length,
      holdings,
    },
    activitySummary: {
      recentTxCount: txs.length,
      recentTokenTransferCount: xfers.length,
      inboundTransferCount,
      outboundTransferCount,
      failedTxCount,
      failedTxRatePct,
      uniqueCounterparties: counterpartyMap.size,
      lastActivityAt,
      topMethods,
      topCounterparties,
    },
    trustScore,
    riskSignals,
    positiveSignals,
    basescanUrl: `https://basescan.org/address/${address}`,
    sourcesStatus,
  };
}
