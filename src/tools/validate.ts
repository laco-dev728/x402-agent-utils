import { queryDoh } from "./dns";

// Standard ISO 13616 IBAN lengths by 2-letter country code
const IBAN_LENGTHS: Record<string, number> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22,
  BH: 22, BR: 29, BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22,
  DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FO: 18, FR: 27,
  GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28,
  IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20,
  LB: 28, LC: 32, LI: 21, LT: 20, LU: 20, LV: 21, LY: 25, MC: 27,
  MD: 24, ME: 22, MK: 19, MR: 27, MT: 31, MU: 30, NL: 18, NO: 15,
  PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, SA: 24,
  SC: 31, SE: 24, SI: 19, SK: 24, SM: 27, ST: 25, SV: 28, TL: 23,
  TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20,
};

export function validateIban(raw: string) {
  const cleaned = raw.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(cleaned)) {
    return {
      type: "iban" as const,
      valid: false,
      normalized: cleaned,
      reason: "Invalid IBAN character format",
    };
  }

  const country = cleaned.slice(0, 2);
  const expectedLength = IBAN_LENGTHS[country];
  if (!expectedLength) {
    return {
      type: "iban" as const,
      valid: false,
      country,
      normalized: cleaned,
      reason: `Unknown IBAN country code: ${country}`,
    };
  }

  if (cleaned.length !== expectedLength) {
    return {
      type: "iban" as const,
      valid: false,
      country,
      normalized: cleaned,
      expectedLength,
      actualLength: cleaned.length,
      reason: `Invalid length for ${country}: expected ${expectedLength}, got ${cleaned.length}`,
    };
  }

  // Move first 4 chars to end and expand A-Z -> 10-35
  const rearranged = cleaned.slice(4) + cleaned.slice(0, 4);
  let numericStr = "";
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) {
      numericStr += String(code - 55);
    } else {
      numericStr += ch;
    }
  }

  const remainder = BigInt(numericStr) % 97n;
  const valid = remainder === 1n;

  return {
    type: "iban" as const,
    valid,
    country,
    normalized: cleaned,
    formatted: cleaned.replace(/(.{4})/g, "$1 ").trim(),
    ...(valid ? {} : { reason: "MOD-97 checksum failed" }),
  };
}

export function validateEan(raw: string) {
  const cleaned = raw.replace(/[\s-]+/g, "");
  if (!/^\d+$/.test(cleaned)) {
    return {
      type: "ean" as const,
      valid: false,
      normalized: cleaned,
      reason: "Barcode must contain only digits",
    };
  }

  const formats: Record<number, string> = {
    8: "EAN-8",
    12: "UPC-A",
    13: "EAN-13",
    14: "GTIN-14",
  };
  const format = formats[cleaned.length];
  if (!format) {
    return {
      type: "ean" as const,
      valid: false,
      normalized: cleaned,
      reason: `Unsupported length ${cleaned.length}. Expected 8 (EAN-8), 12 (UPC-A), 13 (EAN-13), or 14 (GTIN-14).`,
    };
  }

  const digits = cleaned.split("").map(Number);
  const checkDigit = digits[digits.length - 1];
  let sum = 0;
  // Standard GS1 weighting from right to left (excluding check digit): 3, 1, 3, 1...
  for (let i = digits.length - 2, pos = 0; i >= 0; i--, pos++) {
    sum += digits[i] * (pos % 2 === 0 ? 3 : 1);
  }
  const expectedCheckDigit = (10 - (sum % 10)) % 10;
  const valid = checkDigit === expectedCheckDigit;

  return {
    type: "ean" as const,
    valid,
    format,
    normalized: cleaned,
    checkDigit,
    expectedCheckDigit,
    ...(valid ? {} : { reason: "GS1 check digit mismatch" }),
  };
}

export async function validateEmail(raw: string, checkMx = false) {
  const normalized = raw.trim().toLowerCase();
  const syntaxOk =
    normalized.length <= 254 &&
    /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(
      normalized
    );

  if (!syntaxOk) {
    return {
      type: "email" as const,
      valid: false,
      normalized,
      syntaxValid: false,
      reason: "Invalid email syntax",
    };
  }

  const [localPart, domain] = normalized.split("@");
  if (localPart.length > 64 || localPart.startsWith(".") || localPart.endsWith(".") || localPart.includes("..")) {
    return {
      type: "email" as const,
      valid: false,
      normalized,
      syntaxValid: false,
      reason: "Invalid email local part",
    };
  }

  if (!checkMx) {
    return {
      type: "email" as const,
      valid: true,
      normalized,
      syntaxValid: true,
      domain,
    };
  }

  const mxAnswers = await queryDoh(domain, "MX");
  const hasMx = mxAnswers.length > 0;
  return {
    type: "email" as const,
    valid: hasMx,
    normalized,
    syntaxValid: true,
    domain,
    mxFound: hasMx,
    mxRecords: mxAnswers.map((a) => a.data),
    ...(hasMx ? {} : { reason: "No MX records found for domain" }),
  };
}

interface SimpleSchema {
  type?: string | string[];
  required?: string[];
  properties?: Record<string, SimpleSchema>;
  additionalProperties?: boolean | SimpleSchema;
  items?: SimpleSchema;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  enum?: unknown[];
  const?: unknown;
  format?: string;
}

function getJsonType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") {
    return Number.isInteger(value) ? "integer" : "number";
  }
  return typeof value;
}

function matchesType(value: unknown, expected: string): boolean {
  const actual = getJsonType(value);
  if (expected === "number") return actual === "number" || actual === "integer";
  return actual === expected;
}

function validateNode(
  value: unknown,
  schema: SimpleSchema,
  path: string,
  errors: { path: string; message: string }[],
  depth = 0
) {
  if (depth > 20) {
    errors.push({ path, message: "Maximum schema nesting depth exceeded" });
    return;
  }

  if (schema.const !== undefined && JSON.stringify(value) !== JSON.stringify(schema.const)) {
    errors.push({ path, message: `Expected constant value ${JSON.stringify(schema.const)}` });
  }

  if (schema.enum && !schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) {
    errors.push({ path, message: `Value must be one of: ${schema.enum.map((e) => JSON.stringify(e)).join(", ")}` });
  }

  if (schema.type) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!allowed.some((t) => matchesType(value, t))) {
      errors.push({ path, message: `Expected type ${allowed.join("|")}, got ${getJsonType(value)}` });
      return;
    }
  }

  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push({ path, message: `String length ${value.length} < minLength ${schema.minLength}` });
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      errors.push({ path, message: `String length ${value.length} > maxLength ${schema.maxLength}` });
    }
    if (schema.pattern) {
      try {
        if (!new RegExp(schema.pattern).test(value)) {
          errors.push({ path, message: `String does not match pattern "${schema.pattern}"` });
        }
      } catch {
        errors.push({ path, message: `Invalid regex pattern in schema: "${schema.pattern}"` });
      }
    }
    if (schema.format === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      errors.push({ path, message: "String is not a valid email format" });
    }
    if (schema.format === "uri") {
      try {
        new URL(value);
      } catch {
        errors.push({ path, message: "String is not a valid URI" });
      }
    }
    if (schema.format === "uuid" && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
      errors.push({ path, message: "String is not a valid UUID" });
    }
    if (schema.format === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      errors.push({ path, message: "String is not a valid YYYY-MM-DD date" });
    }
  }

  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) {
      errors.push({ path, message: `Number ${value} < minimum ${schema.minimum}` });
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      errors.push({ path, message: `Number ${value} > maximum ${schema.maximum}` });
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      errors.push({ path, message: `Array length ${value.length} < minItems ${schema.minItems}` });
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      errors.push({ path, message: `Array length ${value.length} > maxItems ${schema.maxItems}` });
    }
    if (schema.items) {
      value.forEach((item, i) =>
        validateNode(item, schema.items!, `${path}[${i}]`, errors, depth + 1)
      );
    }
  }

  if (value && typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    if (schema.required) {
      for (const reqKey of schema.required) {
        if (!(reqKey in obj) || obj[reqKey] === undefined) {
          errors.push({ path: `${path}.${reqKey}`, message: `Missing required property "${reqKey}"` });
        }
      }
    }
    if (schema.properties) {
      for (const [k, propSchema] of Object.entries(schema.properties)) {
        if (k in obj && obj[k] !== undefined) {
          validateNode(obj[k], propSchema, `${path}.${k}`, errors, depth + 1);
        }
      }
    }
    if (schema.additionalProperties === false && schema.properties) {
      for (const k of Object.keys(obj)) {
        if (!(k in schema.properties)) {
          errors.push({ path: `${path}.${k}`, message: `Additional property "${k}" is not allowed` });
        }
      }
    }
  }
}

export function validateJsonSchema(data: unknown, schema: unknown) {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    throw new Error("A valid JSON schema object is required");
  }
  const errors: { path: string; message: string }[] = [];
  validateNode(data, schema as SimpleSchema, "$", errors, 0);
  return {
    type: "json_schema" as const,
    valid: errors.length === 0,
    errorCount: errors.length,
    errors,
  };
}
