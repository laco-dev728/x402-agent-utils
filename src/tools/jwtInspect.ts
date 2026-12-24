export class JwtInspectInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JwtInspectInputError";
  }
}

export interface JwtFinding {
  severity: "critical" | "warning" | "info";
  code: string;
  message: string;
}

export interface JwtInspectResult {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signaturePresent: boolean;
  signatureVerified: false;
  verificationNote: string;
  timing: {
    issuedAt: string | null;
    notBefore: string | null;
    expiresAt: string | null;
    isExpired: boolean | null;
    expiresInSeconds: number | null;
    notYetValid: boolean | null;
    ageSeconds: number | null;
  };
  standardClaims: {
    iss: unknown;
    sub: unknown;
    aud: unknown;
    jti: unknown;
  };
  securityScore: number;
  grade: "A" | "B" | "C" | "D" | "F";
  findings: JwtFinding[];
}

function decodeBase64UrlJson(segment: string, label: string): Record<string, unknown> {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) {
    throw new JwtInspectInputError(`Invalid base64url encoding in JWT ${label}`);
  }
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (segment.length % 4)) % 4);
  let decodedStr: string;
  try {
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    decodedStr = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    throw new JwtInspectInputError(`Failed to base64url-decode JWT ${label}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodedStr);
  } catch {
    throw new JwtInspectInputError(`JWT ${label} is not valid JSON`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new JwtInspectInputError(`JWT ${label} must be a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

const SENSITIVE_KEY_RE = /(password|passwd|secret|private_?key|api_?key|credit_?card|ssn)/i;

export function inspectJwt(input: { token: string }): JwtInspectResult {
  let token = (input.token || "").trim();
  if (!token) {
    throw new JwtInspectInputError('Missing required field "token"');
  }
  if (token.toLowerCase().startsWith("bearer ")) {
    token = token.slice(7).trim();
  }
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new JwtInspectInputError("Invalid JWT format: expected 3 dot-separated segments (header.payload.signature)");
  }

  const header = decodeBase64UrlJson(parts[0], "header");
  const payload = decodeBase64UrlJson(parts[1], "payload");
  const signaturePresent = parts[2].length > 0;

  const findings: JwtFinding[] = [];
  let score = 100;

  const alg = typeof header.alg === "string" ? header.alg : null;
  if (!alg) {
    score -= 40;
    findings.push({ severity: "critical", code: "missing_alg", message: 'Header is missing "alg" claim.' });
  } else if (alg.toLowerCase() === "none") {
    score -= 50;
    findings.push({
      severity: "critical",
      code: "alg_none",
      message: 'Header uses insecure "alg": "none" (unsigned token).',
    });
  } else if (/^HS(256|384|512)$/i.test(alg)) {
    findings.push({
      severity: "info",
      code: "symmetric_alg",
      message: `Uses symmetric HMAC algorithm (${alg}); ensure secret is strong and never exposed to clients.`,
    });
  }

  if (!signaturePresent) {
    score -= 40;
    findings.push({ severity: "critical", code: "empty_signature", message: "JWT signature segment is empty." });
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === "number" && Number.isFinite(payload.exp) ? payload.exp : null;
  const nbf = typeof payload.nbf === "number" && Number.isFinite(payload.nbf) ? payload.nbf : null;
  const iat = typeof payload.iat === "number" && Number.isFinite(payload.iat) ? payload.iat : null;

  const isExpired = exp !== null ? nowSec >= exp : null;
  const expiresInSeconds = exp !== null ? Math.round(exp - nowSec) : null;
  const notYetValid = nbf !== null ? nowSec < nbf : null;
  const ageSeconds = iat !== null ? Math.round(nowSec - iat) : null;

  if (exp === null) {
    score -= 20;
    findings.push({ severity: "warning", code: "missing_exp", message: 'Token has no "exp" expiration claim.' });
  } else if (isExpired) {
    score -= 15;
    findings.push({ severity: "warning", code: "token_expired", message: "Token is expired." });
  } else if (iat !== null && exp - iat > 30 * 86400) {
    score -= 10;
    findings.push({
      severity: "warning",
      code: "long_lifetime",
      message: "Token lifetime exceeds 30 days; prefer short-lived access tokens.",
    });
  }

  if (notYetValid) {
    findings.push({ severity: "info", code: "not_yet_valid", message: 'Token is not yet valid ("nbf" is in the future).' });
  }

  if (payload.iss === undefined) {
    score -= 5;
    findings.push({ severity: "info", code: "missing_iss", message: 'No "iss" (issuer) claim present.' });
  }
  if (payload.aud === undefined) {
    score -= 5;
    findings.push({ severity: "info", code: "missing_aud", message: 'No "aud" (audience) claim present.' });
  }

  const sensitiveKeys = Object.keys(payload).filter((k) => SENSITIVE_KEY_RE.test(k));
  if (sensitiveKeys.length > 0) {
    score -= 15;
    findings.push({
      severity: "warning",
      code: "sensitive_payload_keys",
      message: `JWT payload is base64-readable and contains potentially sensitive keys: ${sensitiveKeys.join(", ")}`,
    });
  }

  score = Math.max(0, Math.min(100, score));
  const grade: "A" | "B" | "C" | "D" | "F" =
    score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 40 ? "D" : "F";

  return {
    header,
    payload,
    signaturePresent,
    signatureVerified: false,
    verificationNote:
      "Structural inspection only; cryptographic signature was not verified because no secret or JWKS was provided.",
    timing: {
      issuedAt: iat !== null ? new Date(iat * 1000).toISOString() : null,
      notBefore: nbf !== null ? new Date(nbf * 1000).toISOString() : null,
      expiresAt: exp !== null ? new Date(exp * 1000).toISOString() : null,
      isExpired,
      expiresInSeconds,
      notYetValid,
      ageSeconds,
    },
    standardClaims: {
      iss: payload.iss ?? null,
      sub: payload.sub ?? null,
      aud: payload.aud ?? null,
      jti: payload.jti ?? null,
    },
    securityScore: score,
    grade,
    findings,
  };
}
