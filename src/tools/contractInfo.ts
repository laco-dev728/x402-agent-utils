const BASE_RPC_URLS = [
  "https://mainnet.base.org",
  "https://base-rpc.publicnode.com",
];
const BLOCKSCOUT_BASE_API = "https://base.blockscout.com/api/v2/smart-contracts";
const RPC_TIMEOUT_MS = 5_500;
const BLOCKSCOUT_TIMEOUT_MS = 5_000;

// EIP-1967 standard storage slots
const EIP1967_IMPL_SLOT =
  "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const EIP1967_ADMIN_SLOT =
  "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103";

// Function selectors
const SEL_NAME = "0x06fdde03";
const SEL_SYMBOL = "0x95d89b41";
const SEL_DECIMALS = "0x313ce567";
const SEL_TOTAL_SUPPLY = "0x18160ddd";
const CALL_ERC165_721 =
  "0x01ffc9a580ac58cd00000000000000000000000000000000000000000000000000000000";
const CALL_ERC165_1155 =
  "0x01ffc9a5d9b67a2600000000000000000000000000000000000000000000000000000000";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

export class ContractInfoInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContractInfoInputError";
  }
}

export interface ContractInfoResult {
  address: string;
  network: "base";
  chainId: 8453;
  isContract: boolean;
  bytecodeSize: number;
  bytecodeSnippet: string | null;
  bytecodeHash: string | null;
  proxy: {
    isProxy: boolean;
    proxyType: "eip1967" | "eip1167" | "blockscout" | null;
    implementation: string | null;
    admin: string | null;
  };
  tokenStandard: "ERC-20" | "ERC-721" | "ERC-1155" | "Contract" | "EOA";
  erc20: {
    name: string | null;
    symbol: string | null;
    decimals: number | null;
    totalSupplyRaw: string | null;
    totalSupplyFormatted: string | null;
  } | null;
  erc165: {
    erc721: boolean;
    erc1155: boolean;
  };
  verification: {
    source: "blockscout";
    available: boolean;
    isVerified: boolean;
    contractName: string | null;
    compilerVersion: string | null;
    licenseType: string | null;
    isProxy: boolean;
    implementations: string[];
    abiFunctionCount: number;
    readFunctions: string[];
    writeFunctions: string[];
  };
  summary: string;
}

function assertValidEvmAddress(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(trimmed)) {
    throw new ContractInfoInputError(
      'Invalid EVM address. Expected 0x followed by 40 hex characters (e.g. 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913).'
    );
  }
  return trimmed;
}

async function rpcCall(method: string, params: unknown[]): Promise<string | null> {
  for (const rpcUrl of BASE_RPC_URLS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RPC_TIMEOUT_MS);
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { result?: string; error?: { message?: string } };
      if (json.error) {
        // Execution revert is an expected response for non-ERC20 / non-ERC165 calls — don't failover
        if (method === "eth_call") return null;
        continue;
      }
      return typeof json.result === "string" ? json.result : null;
    } catch {
      continue;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

function extractAddressFromSlot(slotHex: string | null): string | null {
  if (!slotHex || !slotHex.startsWith("0x")) return null;
  const clean = slotHex.slice(2).padStart(64, "0");
  const addr = "0x" + clean.slice(24, 64).toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(addr) || addr === ZERO_ADDRESS) return null;
  return addr;
}

function extractEip1167Implementation(bytecodeHex: string): string | null {
  const clean = bytecodeHex.toLowerCase().replace(/^0x/, "");
  const m = clean.match(/^363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3/);
  if (!m) return null;
  const addr = "0x" + m[1];
  return addr === ZERO_ADDRESS ? null : addr;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/, "");
  const len = Math.floor(clean.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function decodeAbiString(hex: string | null): string | null {
  if (!hex || hex === "0x" || hex.length < 10) return null;
  const clean = hex.replace(/^0x/, "");
  try {
    // Dynamic ABI string (offset + length + data)
    if (clean.length >= 128) {
      const offset = parseInt(clean.slice(0, 64), 16);
      if (offset === 32) {
        const strLen = parseInt(clean.slice(64, 128), 16);
        if (strLen > 0 && strLen <= 256 && 128 + strLen * 2 <= clean.length) {
          const bytes = hexToBytes(clean.slice(128, 128 + strLen * 2));
          const decoded = new TextDecoder("utf-8").decode(bytes).replace(/\0+$/g, "").trim();
          return decoded || null;
        }
      }
    }
    // Fixed bytes32 string fallback (e.g. MKR-style tokens)
    if (clean.length === 64) {
      const bytes = hexToBytes(clean).filter((b) => b !== 0);
      if (bytes.length > 0) {
        const decoded = new TextDecoder("utf-8").decode(new Uint8Array(bytes)).trim();
        if (/^[\x20-\x7E]+$/.test(decoded)) return decoded;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function decodeUint(hex: string | null): bigint | null {
  if (!hex || hex === "0x") return null;
  const clean = hex.replace(/^0x/, "");
  if (!/^[0-9a-fA-F]+$/.test(clean) || clean.length > 64) return null;
  try {
    return BigInt("0x" + clean);
  } catch {
    return null;
  }
}

function decodeBool(hex: string | null): boolean {
  const n = decodeUint(hex);
  return n === 1n;
}

function formatUnits(raw: bigint, decimals: number): string {
  if (decimals <= 0 || decimals > 36) return raw.toString();
  const str = raw.toString().padStart(decimals + 1, "0");
  const whole = str.slice(0, str.length - decimals);
  const frac = str.slice(str.length - decimals).replace(/0+$/, "");
  return frac ? `${whole}.${frac.slice(0, 6)}` : whole;
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string | null> {
  try {
    if (typeof crypto !== "undefined" && crypto.subtle) {
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const arr = new Uint8Array(digest);
      return "0x" + Array.from(arr).map((b) => b.toString(16).padStart(2, "0")).join("");
    }
  } catch {
    // ignore if subtle unavailable
  }
  return null;
}

interface BlockscoutData {
  available: boolean;
  isVerified: boolean;
  contractName: string | null;
  compilerVersion: string | null;
  licenseType: string | null;
  isProxy: boolean;
  implementations: string[];
  abiFunctionCount: number;
  readFunctions: string[];
  writeFunctions: string[];
}

async function fetchBlockscoutMetadata(address: string): Promise<BlockscoutData> {
  const empty: BlockscoutData = {
    available: false,
    isVerified: false,
    contractName: null,
    compilerVersion: null,
    licenseType: null,
    isProxy: false,
    implementations: [],
    abiFunctionCount: 0,
    readFunctions: [],
    writeFunctions: [],
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BLOCKSCOUT_TIMEOUT_MS);

  try {
    const res = await fetch(`${BLOCKSCOUT_BASE_API}/${address}`, {
      method: "GET",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "AgentUtils-x402/1.7",
      },
    });
    if (!res.ok) {
      return empty;
    }
    const data = (await res.json()) as {
      is_verified?: boolean;
      name?: string | null;
      compiler_version?: string | null;
      license_type?: string | null;
      proxy_type?: string | null;
      implementations?: Array<{ address?: string; address_hash?: string }>;
      abi?: Array<{ type?: string; name?: string; stateMutability?: string }>;
    };

    const abi = Array.isArray(data.abi) ? data.abi : [];
    const fns = abi.filter((item) => item?.type === "function" && typeof item.name === "string");
    const readFns: string[] = [];
    const writeFns: string[] = [];
    for (const fn of fns) {
      const name = fn.name!;
      if (fn.stateMutability === "view" || fn.stateMutability === "pure") {
        if (!readFns.includes(name) && readFns.length < 15) readFns.push(name);
      } else {
        if (!writeFns.includes(name) && writeFns.length < 15) writeFns.push(name);
      }
    }

    const implementations = Array.isArray(data.implementations)
      ? data.implementations
          .map((i) => i.address || i.address_hash || "")
          .filter((a) => /^0x[0-9a-fA-F]{40}$/.test(a))
      : [];

    return {
      available: true,
      isVerified: Boolean(data.is_verified),
      contractName: data.name || null,
      compilerVersion: data.compiler_version || null,
      licenseType: data.license_type || null,
      isProxy: Boolean(data.proxy_type) || implementations.length > 0,
      implementations,
      abiFunctionCount: fns.length,
      readFunctions: readFns,
      writeFunctions: writeFns,
    };
  } catch {
    return empty;
  } finally {
    clearTimeout(timer);
  }
}

export async function inspectBaseContract(input: { address: string }): Promise<ContractInfoResult> {
  const address = assertValidEvmAddress(input.address);

  const bytecode = await rpcCall("eth_getCode", [address, "latest"]);
  if (bytecode === null) {
    throw new Error("Base RPC eth_getCode failed across all public endpoints");
  }

  const cleanCode = bytecode.replace(/^0x/, "");
  const isContract = cleanCode.length > 0 && cleanCode !== "0";
  const bytecodeSize = isContract ? Math.floor(cleanCode.length / 2) : 0;

  if (!isContract) {
    return {
      address,
      network: "base",
      chainId: 8453,
      isContract: false,
      bytecodeSize: 0,
      bytecodeSnippet: null,
      bytecodeHash: null,
      proxy: {
        isProxy: false,
        proxyType: null,
        implementation: null,
        admin: null,
      },
      tokenStandard: "EOA",
      erc20: null,
      erc165: { erc721: false, erc1155: false },
      verification: {
        source: "blockscout",
        available: false,
        isVerified: false,
        contractName: null,
        compilerVersion: null,
        licenseType: null,
        isProxy: false,
        implementations: [],
        abiFunctionCount: 0,
        readFunctions: [],
        writeFunctions: [],
      },
      summary: `${address} on Base is an EOA (externally owned account, 0 bytes of bytecode).`,
    };
  }

  const [
    implSlotHex,
    adminSlotHex,
    nameHex,
    symbolHex,
    decimalsHex,
    totalSupplyHex,
    erc721Hex,
    erc1155Hex,
    blockscout,
    bytecodeHash,
  ] = await Promise.all([
    rpcCall("eth_getStorageAt", [address, EIP1967_IMPL_SLOT, "latest"]),
    rpcCall("eth_getStorageAt", [address, EIP1967_ADMIN_SLOT, "latest"]),
    rpcCall("eth_call", [{ to: address, data: SEL_NAME }, "latest"]),
    rpcCall("eth_call", [{ to: address, data: SEL_SYMBOL }, "latest"]),
    rpcCall("eth_call", [{ to: address, data: SEL_DECIMALS }, "latest"]),
    rpcCall("eth_call", [{ to: address, data: SEL_TOTAL_SUPPLY }, "latest"]),
    rpcCall("eth_call", [{ to: address, data: CALL_ERC165_721 }, "latest"]),
    rpcCall("eth_call", [{ to: address, data: CALL_ERC165_1155 }, "latest"]),
    fetchBlockscoutMetadata(address),
    computeSha256Hex(hexToBytes(cleanCode)),
  ]);

  const eip1967Impl = extractAddressFromSlot(implSlotHex);
  const eip1967Admin = extractAddressFromSlot(adminSlotHex);
  const eip1167Impl = extractEip1167Implementation(bytecode);

  let proxyType: "eip1967" | "eip1167" | "blockscout" | null = null;
  let implementation: string | null = null;
  if (eip1967Impl) {
    proxyType = "eip1967";
    implementation = eip1967Impl;
  } else if (eip1167Impl) {
    proxyType = "eip1167";
    implementation = eip1167Impl;
  } else if (blockscout.isProxy) {
    proxyType = "blockscout";
    implementation = blockscout.implementations[0] || null;
  }

  const isProxy = proxyType !== null;
  const erc721 = decodeBool(erc721Hex);
  const erc1155 = decodeBool(erc1155Hex);

  const tokenName = decodeAbiString(nameHex);
  const tokenSymbol = decodeAbiString(symbolHex);
  const decimalsBig = decodeUint(decimalsHex);
  const decimals = decimalsBig !== null && decimalsBig <= 36n ? Number(decimalsBig) : null;
  const totalSupplyBig = decodeUint(totalSupplyHex);

  const hasErc20Signals =
    !erc721 &&
    !erc1155 &&
    ((tokenSymbol !== null && decimals !== null) ||
      (tokenName !== null && totalSupplyBig !== null && decimals !== null));

  let tokenStandard: ContractInfoResult["tokenStandard"] = "Contract";
  if (erc721) tokenStandard = "ERC-721";
  else if (erc1155) tokenStandard = "ERC-1155";
  else if (hasErc20Signals) tokenStandard = "ERC-20";

  const erc20 =
    hasErc20Signals || tokenName || tokenSymbol || decimals !== null || totalSupplyBig !== null
      ? {
          name: tokenName,
          symbol: tokenSymbol,
          decimals,
          totalSupplyRaw: totalSupplyBig !== null ? totalSupplyBig.toString() : null,
          totalSupplyFormatted:
            totalSupplyBig !== null && decimals !== null
              ? formatUnits(totalSupplyBig, decimals)
              : null,
        }
      : null;

  const label = blockscout.contractName || tokenName || tokenSymbol || "Smart Contract";
  const parts = [
    `${label} (${tokenStandard}) on Base`,
    `${bytecodeSize} bytes`,
    isProxy ? `proxy (${proxyType}${implementation ? ` -> ${implementation}` : ""})` : "non-proxy",
    blockscout.available
      ? blockscout.isVerified
        ? `verified on Blockscout (${blockscout.abiFunctionCount} ABI functions)`
        : "unverified on Blockscout"
      : "Blockscout metadata unavailable",
  ];

  return {
    address,
    network: "base",
    chainId: 8453,
    isContract: true,
    bytecodeSize,
    bytecodeSnippet: "0x" + cleanCode.slice(0, 64),
    bytecodeHash,
    proxy: {
      isProxy,
      proxyType,
      implementation,
      admin: eip1967Admin,
    },
    tokenStandard,
    erc20,
    erc165: { erc721, erc1155 },
    verification: {
      source: "blockscout",
      ...blockscout,
    },
    summary: parts.join(" | "),
  };
}
