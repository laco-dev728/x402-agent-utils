import { safeFetchText } from "../ssrf";

export class OpenApiLintInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OpenApiLintInputError";
  }
}

export interface OpenApiLintResult {
  source: string;
  openapiVersion: string | null;
  title: string | null;
  score: number;
  grade: "A" | "B" | "C" | "D" | "F";
  agentReadiness: {
    hasUseWhenDescriptions: boolean;
    hasX402PaymentDocs: boolean;
    hasStructuredJsonSchemas: boolean;
    score: number;
  };
  stats: {
    paths: number;
    operations: number;
    schemas: number;
    operationsWithId: number;
    operationsWithDescription: number;
    operationsWith402: number;
  };
  errors: string[];
  warnings: string[];
  recommendations: string[];
}

const HTTP_METHODS = new Set(["get", "post", "put", "patch", "delete", "head", "options", "trace"]);

export function lintOpenApiSpecObject(
  rawSpec: unknown,
  source: string = "inline"
): OpenApiLintResult {
  if (!rawSpec || typeof rawSpec !== "object" || Array.isArray(rawSpec)) {
    throw new OpenApiLintInputError("OpenAPI spec must be a valid JSON object");
  }
  const spec = rawSpec as Record<string, unknown>;
  const errors: string[] = [];
  const warnings: string[] = [];
  const recommendations: string[] = [];

  let score = 100;

  // 1. OpenAPI version
  const openapiVersion = typeof spec.openapi === "string" ? spec.openapi : null;
  if (!openapiVersion) {
    if (typeof spec.swagger === "string") {
      errors.push(`Legacy Swagger ${spec.swagger} detected; OpenAPI 3.0/3.1 is required.`);
      score -= 20;
    } else {
      errors.push('Missing top-level "openapi" version field (expected "3.0.x" or "3.1.x").');
      score -= 25;
    }
  } else if (!openapiVersion.startsWith("3.")) {
    errors.push(`Unsupported OpenAPI version "${openapiVersion}"; expected 3.x.`);
    score -= 20;
  }

  // 2. Info object
  const info = spec.info && typeof spec.info === "object" && !Array.isArray(spec.info)
    ? (spec.info as Record<string, unknown>)
    : null;
  const title = info && typeof info.title === "string" ? info.title.trim() : null;
  if (!info) {
    errors.push('Missing required "info" object.');
    score -= 15;
  } else {
    if (!title) {
      errors.push('Missing "info.title".');
      score -= 8;
    }
    if (typeof info.version !== "string" || !info.version.trim()) {
      errors.push('Missing "info.version".');
      score -= 6;
    }
    if (typeof info.description !== "string" || info.description.trim().length < 10) {
      warnings.push('Missing or very short "info.description".');
      recommendations.push("Add a clear info.description explaining capabilities, authentication/payment, and rate limits.");
      score -= 5;
    }
  }

  // 3. Servers
  const servers = Array.isArray(spec.servers) ? spec.servers : [];
  if (servers.length === 0) {
    warnings.push('Missing or empty "servers" array.');
    recommendations.push("Define at least one HTTPS server URL in top-level servers[].");
    score -= 6;
  } else {
    const hasHttps = servers.some(
      (s) => s && typeof s === "object" && typeof (s as Record<string, unknown>).url === "string" &&
        ((s as Record<string, unknown>).url as string).startsWith("https://")
    );
    if (!hasHttps) {
      warnings.push("No HTTPS server URL found in servers[].");
      score -= 4;
    }
  }

  // 4. Components / schemas
  const components = spec.components && typeof spec.components === "object" && !Array.isArray(spec.components)
    ? (spec.components as Record<string, unknown>)
    : null;
  const schemasObj = components?.schemas && typeof components.schemas === "object" && !Array.isArray(components.schemas)
    ? (components.schemas as Record<string, unknown>)
    : null;
  const schemasCount = schemasObj ? Object.keys(schemasObj).length : 0;

  // 5. Paths & operations
  const pathsObj = spec.paths && typeof spec.paths === "object" && !Array.isArray(spec.paths)
    ? (spec.paths as Record<string, unknown>)
    : null;
  const pathKeys = pathsObj ? Object.keys(pathsObj) : [];

  let operationsCount = 0;
  let operationsWithId = 0;
  let operationsWithDescription = 0;
  let operationsWithUseWhen = 0;
  let operationsWith402 = 0;
  let operationsWith2xx = 0;
  let operationsWith4xx = 0;
  let operationsWithJsonSchema = 0;
  let missingParamSchemaCount = 0;

  if (!pathsObj || pathKeys.length === 0) {
    errors.push('Missing or empty "paths" object.');
    score -= 25;
  } else {
    for (const pathKey of pathKeys) {
      const pathItem = pathsObj[pathKey];
      if (!pathItem || typeof pathItem !== "object" || Array.isArray(pathItem)) continue;
      for (const [method, rawOp] of Object.entries(pathItem as Record<string, unknown>)) {
        if (!HTTP_METHODS.has(method.toLowerCase())) continue;
        if (!rawOp || typeof rawOp !== "object" || Array.isArray(rawOp)) continue;
        const op = rawOp as Record<string, unknown>;
        operationsCount++;

        if (typeof op.operationId === "string" && op.operationId.trim()) {
          operationsWithId++;
        }

        const descText = [
          typeof op.summary === "string" ? op.summary : "",
          typeof op.description === "string" ? op.description : "",
        ]
          .join(" ")
          .trim();

        if (descText.length >= 10) {
          operationsWithDescription++;
        }
        if (/\buse when\b/i.test(descText)) {
          operationsWithUseWhen++;
        }

        // Parameters schema check
        if (Array.isArray(op.parameters)) {
          for (const param of op.parameters) {
            if (param && typeof param === "object" && !("$ref" in param)) {
              const p = param as Record<string, unknown>;
              if (!p.schema || typeof p.schema !== "object") {
                missingParamSchemaCount++;
              }
            }
          }
        }

        // Responses check
        const responses = op.responses && typeof op.responses === "object" && !Array.isArray(op.responses)
          ? (op.responses as Record<string, unknown>)
          : null;
        let has2xx = false;
        let has4xx = false;
        let has402 = Boolean(op["x-payment-info"]);
        let hasJsonSchema = false;

        if (responses) {
          for (const [code, respVal] of Object.entries(responses)) {
            if (/^2\d\d$/.test(code)) {
              has2xx = true;
              if (respVal && typeof respVal === "object") {
                const content = (respVal as Record<string, unknown>).content;
                if (content && typeof content === "object") {
                  const appJson = (content as Record<string, unknown>)["application/json"];
                  if (appJson && typeof appJson === "object" && (appJson as Record<string, unknown>).schema) {
                    hasJsonSchema = true;
                  }
                }
              }
            }
            if (/^4\d\d$/.test(code)) has4xx = true;
            if (code === "402") has402 = true;
          }
        }

        if (has2xx) operationsWith2xx++;
        if (has4xx) operationsWith4xx++;
        if (has402) operationsWith402++;
        if (hasJsonSchema) operationsWithJsonSchema++;
      }
    }
  }

  if (operationsCount > 0) {
    if (operationsWithId < operationsCount) {
      warnings.push(`${operationsCount - operationsWithId}/${operationsCount} operations missing operationId.`);
      recommendations.push("Add unique operationId to every operation so AI agents and SDK generators can map tools cleanly.");
      score -= Math.min(10, Math.ceil(((operationsCount - operationsWithId) / operationsCount) * 10));
    }
    if (operationsWithDescription < operationsCount) {
      warnings.push(`${operationsCount - operationsWithDescription}/${operationsCount} operations missing clear summary/description.`);
      score -= Math.min(10, Math.ceil(((operationsCount - operationsWithDescription) / operationsCount) * 10));
    }
    if (operationsWith2xx < operationsCount) {
      errors.push(`${operationsCount - operationsWith2xx}/${operationsCount} operations missing 2xx success response.`);
      score -= 10;
    }
    if (operationsWith4xx < operationsCount) {
      warnings.push(`${operationsCount - operationsWith4xx}/${operationsCount} operations missing 4xx error responses.`);
      score -= 5;
    }
    if (missingParamSchemaCount > 0) {
      warnings.push(`${missingParamSchemaCount} parameter(s) missing explicit schema definitions.`);
      score -= Math.min(8, missingParamSchemaCount * 2);
    }
  } else if (pathKeys.length > 0) {
    errors.push("Paths are defined, but no valid HTTP operations were found.");
    score -= 15;
  }

  // Agent & x402 readiness
  const hasUseWhenDescriptions = operationsCount > 0 && operationsWithUseWhen > 0;
  const hasX402PaymentDocs = operationsCount > 0 && operationsWith402 > 0;
  const hasStructuredJsonSchemas = operationsCount > 0 && operationsWithJsonSchema === operationsCount;

  let agentScore = 0;
  if (operationsCount > 0) {
    agentScore += Math.round((operationsWithId / operationsCount) * 25);
    agentScore += Math.round((operationsWithDescription / operationsCount) * 20);
    agentScore += Math.round((operationsWithJsonSchema / operationsCount) * 25);
    if (hasUseWhenDescriptions) agentScore += 15;
    else recommendations.push('Use action-oriented "Use when..." descriptions so LLM tool routers pick the right endpoint.');
    if (hasX402PaymentDocs) agentScore += 15;
    else recommendations.push("Document HTTP 402 Payment Required responses and x-payment-info metadata for x402 agent discovery.");
  }

  if (!hasStructuredJsonSchemas && operationsCount > 0) {
    recommendations.push("Provide application/json response schemas on all 2xx responses for reliable structured parsing.");
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const grade: "A" | "B" | "C" | "D" | "F" =
    score >= 85 ? "A" : score >= 70 ? "B" : score >= 55 ? "C" : score >= 40 ? "D" : "F";

  return {
    source,
    openapiVersion,
    title,
    score,
    grade,
    agentReadiness: {
      hasUseWhenDescriptions,
      hasX402PaymentDocs,
      hasStructuredJsonSchemas,
      score: Math.max(0, Math.min(100, agentScore)),
    },
    stats: {
      paths: pathKeys.length,
      operations: operationsCount,
      schemas: schemasCount,
      operationsWithId,
      operationsWithDescription,
      operationsWith402,
    },
    errors,
    warnings,
    recommendations,
  };
}

export async function lintOpenApi(input: {
  url?: string;
  spec?: unknown;
}): Promise<OpenApiLintResult> {
  if (input.url && typeof input.url === "string" && input.url.trim()) {
    const res = await safeFetchText(input.url.trim());
    if (res.status < 200 || res.status >= 300) {
      throw new OpenApiLintInputError(`Failed to fetch OpenAPI spec from URL (HTTP ${res.status})`);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(res.body);
    } catch {
      throw new OpenApiLintInputError("Fetched document is not valid JSON (OpenAPI JSON required)");
    }
    return lintOpenApiSpecObject(parsed, res.finalUrl);
  }

  if (input.spec !== undefined) {
    let parsed = input.spec;
    if (typeof parsed === "string") {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        throw new OpenApiLintInputError('Invalid JSON string in "spec"');
      }
    }
    return lintOpenApiSpecObject(parsed, "inline");
  }

  throw new OpenApiLintInputError('Missing required parameter: provide either "url" or "spec"');
}
