export class CronExplainInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CronExplainInputError";
  }
}

export interface CronExplainResult {
  expression: string;
  normalizedExpression: string;
  description: string;
  fields: {
    minute: string;
    hour: string;
    dayOfMonth: string;
    month: string;
    dayOfWeek: string;
  };
  highFrequencyWarning: boolean;
  warnings: string[];
  from: string;
  nextRunsUtc: string[];
}

const MACROS: Record<string, string> = {
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *",
  "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
};

const MONTH_NAMES: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};

const DOW_NAMES: Record<string, number> = {
  SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6,
};

const DOW_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_LABELS = [
  "", "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function parseAtom(token: string, min: number, max: number, names?: Record<string, number>, isDow = false): number {
  const upper = token.toUpperCase();
  if (names && upper in names) return names[upper];
  if (!/^\d+$/.test(token)) {
    throw new CronExplainInputError(`Invalid cron value "${token}"`);
  }
  let n = Number.parseInt(token, 10);
  if (isDow && n === 7) n = 0;
  if (n < min || n > max) {
    throw new CronExplainInputError(`Cron value "${token}" out of range [${min}..${max}]`);
  }
  return n;
}

function parseField(
  raw: string,
  min: number,
  max: number,
  names?: Record<string, number>,
  isDow = false
): Set<number> {
  const set = new Set<number>();
  const parts = raw.split(",");
  for (const part of parts) {
    if (!part) throw new CronExplainInputError(`Empty item in cron field "${raw}"`);
    const [rangePart, stepPart, extra] = part.split("/");
    if (extra !== undefined) throw new CronExplainInputError(`Invalid step syntax in "${part}"`);
    let step = 1;
    if (stepPart !== undefined) {
      if (!/^\d+$/.test(stepPart)) throw new CronExplainInputError(`Invalid step "${stepPart}"`);
      step = Number.parseInt(stepPart, 10);
      if (step < 1) throw new CronExplainInputError(`Step must be >= 1 in "${part}"`);
    }

    if (rangePart === "*") {
      for (let v = min; v <= max; v += step) set.add(isDow && v === 7 ? 0 : v);
    } else if (rangePart.includes("-")) {
      const [startStr, endStr, extraDash] = rangePart.split("-");
      if (extraDash !== undefined || !startStr || !endStr) {
        throw new CronExplainInputError(`Invalid range "${rangePart}"`);
      }
      const start = parseAtom(startStr, min, max, names, isDow);
      const end = parseAtom(endStr, min, max, names, isDow);
      if (start > end) {
        throw new CronExplainInputError(`Range start > end in "${rangePart}"`);
      }
      for (let v = start; v <= end; v += step) set.add(isDow && v === 7 ? 0 : v);
    } else {
      const val = parseAtom(rangePart, min, max, names, isDow);
      if (stepPart !== undefined) {
        for (let v = val; v <= max; v += step) set.add(isDow && v === 7 ? 0 : v);
      } else {
        set.add(val);
      }
    }
  }
  if (set.size === 0) throw new CronExplainInputError(`Cron field "${raw}" matched no values`);
  return set;
}

function pad2(n: number): string {
  return n.toString().padStart(2, "0");
}

function buildDescription(
  f: { minute: string; hour: string; dayOfMonth: string; month: string; dayOfWeek: string },
  mins: Set<number>,
  hours: Set<number>,
  doms: Set<number>,
  months: Set<number>,
  dows: Set<number>
): string {
  const parts: string[] = [];

  if (f.minute === "*" && f.hour === "*") {
    parts.push("Every minute");
  } else if (f.minute.startsWith("*/") && f.hour === "*") {
    parts.push(`Every ${f.minute.slice(2)} minutes`);
  } else if (mins.size === 1 && f.hour === "*") {
    const m = Array.from(mins)[0];
    parts.push(m === 0 ? "Every hour on the hour" : `Every hour at minute ${pad2(m)}`);
  } else if (mins.size === 1 && hours.size === 1) {
    parts.push(`At ${pad2(Array.from(hours)[0])}:${pad2(Array.from(mins)[0])} UTC`);
  } else {
    const mDesc = f.minute === "*" ? "every minute" : `minute ${f.minute}`;
    const hDesc = f.hour === "*" ? "every hour" : `hour ${f.hour}`;
    parts.push(`At ${mDesc} past ${hDesc} UTC`);
  }

  if (f.dayOfMonth !== "*") {
    const list = Array.from(doms).sort((a, b) => a - b);
    parts.push(list.length === 1 ? `on day ${list[0]} of the month` : `on days ${f.dayOfMonth} of the month`);
  }

  if (f.month !== "*") {
    const list = Array.from(months).sort((a, b) => a - b).map((m) => MONTH_LABELS[m]);
    parts.push(`in ${list.join(", ")}`);
  }

  if (f.dayOfWeek !== "*") {
    const list = Array.from(dows).sort((a, b) => a - b);
    if (list.length === 5 && list[0] === 1 && list[4] === 5) {
      parts.push("Monday through Friday");
    } else if (list.length === 2 && list[0] === 0 && list[1] === 6) {
      parts.push("on weekends");
    } else {
      parts.push(`on ${list.map((d) => DOW_LABELS[d]).join(", ")}`);
    }
  }

  return parts.join(", ");
}

export function explainCron(input: {
  expression: string;
  count?: number;
  from?: string;
}): CronExplainResult {
  const rawExpr = (input.expression || "").trim();
  if (!rawExpr) {
    throw new CronExplainInputError('Missing required parameter "expression"');
  }
  const expanded = MACROS[rawExpr.toLowerCase()] ?? rawExpr;
  const tokens = expanded.split(/\s+/);
  if (tokens.length !== 5) {
    throw new CronExplainInputError(
      `Expected a 5-field standard cron expression (minute hour dom month dow), got ${tokens.length} field(s)`
    );
  }

  const count = input.count !== undefined ? input.count : 5;
  if (!Number.isInteger(count) || count < 1 || count > 20) {
    throw new CronExplainInputError('"count" must be an integer between 1 and 20');
  }

  let startDate: Date;
  if (input.from) {
    const ms = Date.parse(input.from);
    if (!Number.isFinite(ms)) {
      throw new CronExplainInputError('Invalid "from" ISO timestamp');
    }
    startDate = new Date(ms);
  } else {
    startDate = new Date();
  }

  const [minute, hour, dayOfMonth, month, dayOfWeek] = tokens;
  const mins = parseField(minute, 0, 59);
  const hours = parseField(hour, 0, 23);
  const doms = parseField(dayOfMonth, 1, 31);
  const months = parseField(month, 1, 12, MONTH_NAMES, false);
  const dows = parseField(dayOfWeek, 0, 6, DOW_NAMES, true);

  const domWild = dayOfMonth === "*";
  const dowWild = dayOfWeek === "*";

  const warnings: string[] = [];
  const highFrequencyWarning = mins.size >= 12 && hours.size === 24;
  if (highFrequencyWarning) {
    warnings.push("High-frequency schedule: runs 12+ times per hour (288+ times/day).");
  }
  if (!domWild && !dowWild) {
    warnings.push("Both day-of-month and day-of-week are specified; standard cron matches EITHER (OR semantics).");
  }

  // Compute next runs in UTC with fast field-jumping
  const nextRunsUtc: string[] = [];
  const cursor = new Date(startDate.getTime());
  cursor.setUTCSeconds(0, 0);
  cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);

  const maxYear = cursor.getUTCFullYear() + 8;
  let guard = 0;

  while (nextRunsUtc.length < count && cursor.getUTCFullYear() <= maxYear && guard < 10000) {
    guard++;
    const m = cursor.getUTCMonth() + 1;
    if (!months.has(m)) {
      cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1);
      cursor.setUTCHours(0, 0, 0, 0);
      continue;
    }

    const dom = cursor.getUTCDate();
    const dow = cursor.getUTCDay();
    const dayMatches =
      domWild && dowWild
        ? true
        : domWild
          ? dows.has(dow)
          : dowWild
            ? doms.has(dom)
            : doms.has(dom) || dows.has(dow);

    if (!dayMatches) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      cursor.setUTCHours(0, 0, 0, 0);
      continue;
    }

    const h = cursor.getUTCHours();
    if (!hours.has(h)) {
      cursor.setUTCHours(h + 1, 0, 0, 0);
      continue;
    }

    const min = cursor.getUTCMinutes();
    if (!mins.has(min)) {
      cursor.setUTCMinutes(min + 1, 0, 0);
      continue;
    }

    nextRunsUtc.push(cursor.toISOString());
    cursor.setUTCMinutes(min + 1, 0, 0);
  }

  const fields = { minute, hour, dayOfMonth, month, dayOfWeek };
  return {
    expression: rawExpr,
    normalizedExpression: expanded,
    description: buildDescription(fields, mins, hours, doms, months, dows),
    fields,
    highFrequencyWarning,
    warnings,
    from: startDate.toISOString(),
    nextRunsUtc,
  };
}
