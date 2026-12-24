import { safeFetchText } from "../ssrf";

export class PageDiffInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PageDiffInputError";
  }
}

export interface DiffHunk {
  beforeStart: number;
  afterStart: number;
  lines: string[];
}

export interface PageDiffResult {
  mode: "text" | "url";
  sourceA?: string;
  sourceB?: string;
  changed: boolean;
  similarity: number;
  beforeLineCount: number;
  afterLineCount: number;
  addedCount: number;
  removedCount: number;
  unchangedCount: number;
  addedLines: string[];
  removedLines: string[];
  hunks: DiffHunk[];
  truncated: boolean;
}

const MAX_LINES = 1000;
const MAX_LCS_CELLS = 250_000;
const MAX_HUNKS = 30;

function htmlToCleanText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, "\n")
    .replace(/<\/?(p|div|h[1-6]|li|tr|br|hr|section|article|header|footer|main|blockquote|pre)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function normalizeLines(text: string, ignoreWhitespace: boolean): { lines: string[]; truncated: boolean } {
  const raw = text.length === 0 ? [] : text.split(/\r?\n/);
  const truncated = raw.length > MAX_LINES;
  const sliced = truncated ? raw.slice(0, MAX_LINES) : raw;
  const lines = ignoreWhitespace ? sliced.map((l) => l.trim()) : sliced;
  return { lines, truncated };
}

type DiffOp = { type: "=" | "+" | "-"; line: string; beforeIdx: number; afterIdx: number };

function diffMiddleLcs(a: string[], b: string[], aOffset: number, bOffset: number): DiffOp[] {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];
  if (n === 0) {
    return b.map((line, j) => ({ type: "+", line, beforeIdx: aOffset, afterIdx: bOffset + j + 1 }));
  }
  if (m === 0) {
    return a.map((line, i) => ({ type: "-", line, beforeIdx: aOffset + i + 1, afterIdx: bOffset }));
  }

  // Exact LCS DP when small enough (<250k cells -> <2ms CPU)
  if (n * m <= MAX_LCS_CELLS) {
    const stride = m + 1;
    const dp = new Uint16Array((n + 1) * stride);
    for (let i = n - 1; i >= 0; i--) {
      const row = i * stride;
      const nextRow = (i + 1) * stride;
      const ai = a[i];
      for (let j = m - 1; j >= 0; j--) {
        if (ai === b[j]) {
          dp[row + j] = dp[nextRow + j + 1] + 1;
        } else {
          const down = dp[nextRow + j];
          const right = dp[row + j + 1];
          dp[row + j] = down >= right ? down : right;
        }
      }
    }

    const ops: DiffOp[] = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        ops.push({ type: "=", line: a[i], beforeIdx: aOffset + i + 1, afterIdx: bOffset + j + 1 });
        i++;
        j++;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
        ops.push({ type: "-", line: a[i], beforeIdx: aOffset + i + 1, afterIdx: bOffset + j });
        i++;
      } else {
        ops.push({ type: "+", line: b[j], beforeIdx: aOffset + i, afterIdx: bOffset + j + 1 });
        j++;
      }
    }
    while (i < n) {
      ops.push({ type: "-", line: a[i], beforeIdx: aOffset + i + 1, afterIdx: bOffset + j });
      i++;
    }
    while (j < m) {
      ops.push({ type: "+", line: b[j], beforeIdx: aOffset + i, afterIdx: bOffset + j + 1 });
      j++;
    }
    return ops;
  }

  // Fast O(n + m) greedy index-map fallback for large dissimilar inputs
  const bPositions = new Map<string, number[]>();
  for (let j = 0; j < m; j++) {
    const arr = bPositions.get(b[j]);
    if (arr) arr.push(j);
    else bPositions.set(b[j], [j]);
  }

  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: "=", line: a[i], beforeIdx: aOffset + i + 1, afterIdx: bOffset + j + 1 });
      i++;
      j++;
      continue;
    }
    const candidates = bPositions.get(a[i]);
    const nextJ = candidates?.find((idx) => idx >= j && idx - j <= 16);
    if (nextJ !== undefined) {
      while (j < nextJ) {
        ops.push({ type: "+", line: b[j], beforeIdx: aOffset + i, afterIdx: bOffset + j + 1 });
        j++;
      }
    } else {
      ops.push({ type: "-", line: a[i], beforeIdx: aOffset + i + 1, afterIdx: bOffset + j });
      i++;
    }
  }
  while (i < n) {
    ops.push({ type: "-", line: a[i], beforeIdx: aOffset + i + 1, afterIdx: bOffset + j });
    i++;
  }
  while (j < m) {
    ops.push({ type: "+", line: b[j], beforeIdx: aOffset + i, afterIdx: bOffset + j + 1 });
    j++;
  }
  return ops;
}

export function computeLineDiff(
  beforeText: string,
  afterText: string,
  options?: { maxDiffLines?: number; ignoreWhitespace?: boolean; mode?: "text" | "url"; sourceA?: string; sourceB?: string }
): PageDiffResult {
  const ignoreWhitespace = Boolean(options?.ignoreWhitespace);
  const maxDiffLines = Math.max(1, Math.min(300, Math.floor(options?.maxDiffLines ?? 100)));

  const normA = normalizeLines(beforeText, ignoreWhitespace);
  const normB = normalizeLines(afterText, ignoreWhitespace);
  const a = normA.lines;
  const b = normB.lines;

  // Trim common prefix & suffix
  let prefix = 0;
  const minLen = Math.min(a.length, b.length);
  while (prefix < minLen && a[prefix] === b[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const ops: DiffOp[] = [];
  for (let i = 0; i < prefix; i++) {
    ops.push({ type: "=", line: a[i], beforeIdx: i + 1, afterIdx: i + 1 });
  }

  const midOps = diffMiddleLcs(
    a.slice(prefix, a.length - suffix),
    b.slice(prefix, b.length - suffix),
    prefix,
    prefix
  );
  for (const op of midOps) ops.push(op);

  for (let k = 0; k < suffix; k++) {
    const ai = a.length - suffix + k;
    const bi = b.length - suffix + k;
    ops.push({ type: "=", line: a[ai], beforeIdx: ai + 1, afterIdx: bi + 1 });
  }

  const addedAll: string[] = [];
  const removedAll: string[] = [];
  let unchangedCount = 0;

  for (const op of ops) {
    if (op.type === "+") addedAll.push(op.line);
    else if (op.type === "-") removedAll.push(op.line);
    else unchangedCount++;
  }

  // Build concise hunks with 1 line of context
  const hunks: DiffHunk[] = [];
  let idx = 0;
  while (idx < ops.length && hunks.length < MAX_HUNKS) {
    if (ops[idx].type === "=") {
      idx++;
      continue;
    }
    const start = Math.max(0, idx - 1);
    let end = idx;
    while (end < ops.length) {
      if (ops[end].type !== "=") {
        end++;
      } else if (end + 1 < ops.length && ops[end + 1].type !== "=") {
        end++;
      } else {
        break;
      }
    }
    const hunkEnd = Math.min(ops.length, end + 1);
    const slice = ops.slice(start, hunkEnd);
    hunks.push({
      beforeStart: slice[0].beforeIdx,
      afterStart: slice[0].afterIdx,
      lines: slice.slice(0, 40).map((o) => `${o.type === "=" ? " " : o.type}${o.line}`),
    });
    idx = hunkEnd;
  }

  const denom = a.length + b.length;
  const similarity = denom === 0 ? 1 : Math.round(((2 * unchangedCount) / denom) * 10000) / 10000;
  const changed = addedAll.length > 0 || removedAll.length > 0;

  return {
    mode: options?.mode ?? "text",
    ...(options?.sourceA ? { sourceA: options.sourceA } : {}),
    ...(options?.sourceB ? { sourceB: options.sourceB } : {}),
    changed,
    similarity,
    beforeLineCount: a.length,
    afterLineCount: b.length,
    addedCount: addedAll.length,
    removedCount: removedAll.length,
    unchangedCount,
    addedLines: addedAll.slice(0, maxDiffLines),
    removedLines: removedAll.slice(0, maxDiffLines),
    hunks,
    truncated:
      normA.truncated ||
      normB.truncated ||
      addedAll.length > maxDiffLines ||
      removedAll.length > maxDiffLines,
  };
}

export async function diffPages(input: {
  before?: string;
  after?: string;
  urlA?: string;
  urlB?: string;
  maxDiffLines?: number;
  ignoreWhitespace?: boolean;
}): Promise<PageDiffResult> {
  const hasUrls = Boolean(input.urlA || input.urlB);
  const hasTexts = input.before !== undefined || input.after !== undefined;

  if (hasUrls) {
    if (!input.urlA || !input.urlB) {
      throw new PageDiffInputError('Both "urlA" and "urlB" are required when diffing URLs');
    }
    const [resA, resB] = await Promise.all([
      safeFetchText(input.urlA.trim()),
      safeFetchText(input.urlB.trim()),
    ]);
    if (resA.status < 200 || resA.status >= 300) {
      throw new PageDiffInputError(`Failed to fetch urlA (HTTP ${resA.status})`);
    }
    if (resB.status < 200 || resB.status >= 300) {
      throw new PageDiffInputError(`Failed to fetch urlB (HTTP ${resB.status})`);
    }
    const textA = resA.contentType.includes("html") ? htmlToCleanText(resA.body) : resA.body;
    const textB = resB.contentType.includes("html") ? htmlToCleanText(resB.body) : resB.body;
    return computeLineDiff(textA, textB, {
      mode: "url",
      sourceA: resA.finalUrl,
      sourceB: resB.finalUrl,
      maxDiffLines: input.maxDiffLines,
      ignoreWhitespace: input.ignoreWhitespace,
    });
  }

  if (hasTexts) {
    if (typeof input.before !== "string" || typeof input.after !== "string") {
      throw new PageDiffInputError('Both "before" and "after" strings are required when diffing text');
    }
    return computeLineDiff(input.before, input.after, {
      mode: "text",
      maxDiffLines: input.maxDiffLines,
      ignoreWhitespace: input.ignoreWhitespace,
    });
  }

  throw new PageDiffInputError('Provide either ("before" and "after") strings or ("urlA" and "urlB") URLs');
}
