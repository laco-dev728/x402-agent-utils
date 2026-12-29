import { assertSafePublicUrl } from "../ssrf";
import { probeHttpEndpoint } from "./httpProbe";
import { auditSslTls } from "./sslAudit";
import { auditWebSecurity } from "./webSecurity";
import { dnsLookup } from "./dns";
import { auditEmailAuth } from "./emailAuth";
import { detectTechStack } from "./techStack";
import { fetchPageMeta } from "./pageMeta";
import { auditAiReadiness } from "./aiReadiness";

export class FullSiteAuditInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FullSiteAuditInputError";
  }
}

export interface AuditActionItem {
  priority: "HIGH" | "MEDIUM" | "LOW";
  category: "security" | "ssl" | "email" | "seo" | "ai-readiness" | "performance";
  issue: string;
  recommendation: string;
}

export interface FullSiteAuditResult {
  auditedAt: string;
  url: string;
  domain: string;
  overallScore: number;
  grade: "A" | "B" | "C" | "D" | "F";
  pillarScores: {
    security: number | null;
    ssl: number | null;
    emailAuth: number | null;
    seo: number | null;
    aiReadiness: number | null;
  };
  http: {
    status: number | null;
    finalUrl: string | null;
    latencyMs: number | null;
    redirectCount: number | null;
    server: string | null;
  };
  ssl: {
    grade: string | null;
    score: number | null;
    httpsReachable: boolean | null;
    httpRedirectsToHttps: boolean | null;
    hstsPresent: boolean | null;
    certDaysUntilExpiry: number | null;
  };
  securityHeaders: {
    grade: string | null;
    score: number | null;
    missingHeaders: string[];
  };
  dnsAndEmail: {
    aRecordsCount: number;
    mxRecordsCount: number;
    emailAuthScore: number | null;
    emailAuthGrade: string | null;
    spfFound: boolean | null;
    dmarcFound: boolean | null;
    dkimFound: boolean | null;
  };
  techStack: {
    technologies: string[];
    categories: Record<string, string[]>;
  };
  seo: {
    title: string | null;
    description: string | null;
    canonical: string | null;
    hasOpenGraph: boolean;
    hasTwitterCard: boolean;
    linkCount: number;
  };
  aiReadiness: {
    score: number | null;
    grade: string | null;
    hasLlmsTxt: boolean | null;
    hasRobotsTxt: boolean | null;
    hasSitemap: boolean | null;
  };
  actionPlan: AuditActionItem[];
  sourcesStatus: Record<string, "ok" | "error">;
}

function gradeFromScore(score: number): "A" | "B" | "C" | "D" | "F" {
  if (score >= 85) return "A";
  if (score >= 70) return "B";
  if (score >= 55) return "C";
  if (score >= 40) return "D";
  return "F";
}

export async function runFullSiteAudit(input: { url: string }): Promise<FullSiteAuditResult> {
  const raw = (input.url ?? "").trim();
  if (!raw) {
    throw new FullSiteAuditInputError('Missing required parameter "url" (e.g. "https://example.com" or "example.com")');
  }
  const normalizedUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  const parsed = assertSafePublicUrl(normalizedUrl);
  const url = parsed.toString();
  const domain = parsed.hostname.toLowerCase().replace(/\.$/, "");

  const [httpRes, sslRes, secRes, dnsRes, emailRes, techRes, metaRes, aiRes] =
    await Promise.allSettled([
      probeHttpEndpoint({ url }),
      auditSslTls({ domain }),
      auditWebSecurity(url),
      dnsLookup(domain, ["A", "AAAA", "MX", "TXT"], false),
      auditEmailAuth({ domain }),
      detectTechStack({ url }),
      fetchPageMeta(url, 30),
      auditAiReadiness({ url }),
    ]);

  const sourcesStatus: Record<string, "ok" | "error"> = {
    httpProbe: httpRes.status === "fulfilled" ? "ok" : "error",
    sslAudit: sslRes.status === "fulfilled" ? "ok" : "error",
    webSecurity: secRes.status === "fulfilled" ? "ok" : "error",
    dns: dnsRes.status === "fulfilled" ? "ok" : "error",
    emailAuth: emailRes.status === "fulfilled" ? "ok" : "error",
    techStack: techRes.status === "fulfilled" ? "ok" : "error",
    pageMeta: metaRes.status === "fulfilled" ? "ok" : "error",
    aiReadiness: aiRes.status === "fulfilled" ? "ok" : "error",
  };

  if (Object.values(sourcesStatus).every((s) => s === "error")) {
    throw new Error(`All audit probes failed for ${url}`);
  }

  const httpVal = httpRes.status === "fulfilled" ? httpRes.value : null;
  const sslVal = sslRes.status === "fulfilled" ? sslRes.value : null;
  const secVal = secRes.status === "fulfilled" ? secRes.value : null;
  const dnsVal = dnsRes.status === "fulfilled" ? dnsRes.value : null;
  const emailVal = emailRes.status === "fulfilled" ? (emailRes.value as Record<string, unknown>) : null;
  const techVal = techRes.status === "fulfilled" ? techRes.value : null;
  const metaVal = metaRes.status === "fulfilled" ? metaRes.value : null;
  const aiVal = aiRes.status === "fulfilled" ? (aiRes.value as Record<string, unknown>) : null;

  const actionPlan: AuditActionItem[] = [];

  // Pillar 1: Security headers
  const securityScore = secVal ? secVal.score : null;
  if (secVal && secVal.missingHeaders.length > 0) {
    actionPlan.push({
      priority: secVal.score < 60 ? "HIGH" : "MEDIUM",
      category: "security",
      issue: `Missing ${secVal.missingHeaders.length} HTTP security header(s): ${secVal.missingHeaders.slice(0, 4).join(", ")}`,
      recommendation: "Add Content-Security-Policy, Strict-Transport-Security, X-Content-Type-Options, and Referrer-Policy headers.",
    });
  }

  // Pillar 2: SSL/TLS
  const sslScore = sslVal ? sslVal.score : null;
  if (sslVal) {
    if (!sslVal.httpRedirectsToHttps) {
      actionPlan.push({
        priority: "HIGH",
        category: "ssl",
        issue: "HTTP does not redirect cleanly to HTTPS",
        recommendation: "Configure a permanent 301/308 redirect from http:// to https://.",
      });
    }
    if (!sslVal.hsts.present) {
      actionPlan.push({
        priority: "MEDIUM",
        category: "ssl",
        issue: "HSTS header is not enabled",
        recommendation: "Enable Strict-Transport-Security with max-age>=31536000 and includeSubDomains.",
      });
    }
    if (sslVal.certificate && sslVal.certificate.daysUntilExpiry <= 14) {
      actionPlan.push({
        priority: "HIGH",
        category: "ssl",
        issue: `TLS certificate expires in ${sslVal.certificate.daysUntilExpiry} day(s)`,
        recommendation: "Renew TLS certificate immediately and verify automated ACME renewal.",
      });
    }
  }

  // Pillar 3: Email Auth
  const emailAuthScore = typeof emailVal?.score === "number" ? emailVal.score : null;
  const emailAuthGrade = typeof emailVal?.grade === "string" ? emailVal.grade : null;
  const spfObj = emailVal?.spf as { found?: boolean; present?: boolean } | undefined;
  const dmarcObj = emailVal?.dmarc as { found?: boolean; present?: boolean } | undefined;
  const dkimObj = emailVal?.dkim as { found?: boolean; foundSelectors?: string[] } | undefined;
  const spfFound = spfObj ? Boolean(spfObj.found ?? spfObj.present) : null;
  const dmarcFound = dmarcObj ? Boolean(dmarcObj.found ?? dmarcObj.present) : null;
  const dkimFound = dkimObj ? Boolean(dkimObj.found ?? (Array.isArray(dkimObj.foundSelectors) && dkimObj.foundSelectors.length > 0)) : null;

  if (dmarcFound === false) {
    actionPlan.push({
      priority: "HIGH",
      category: "email",
      issue: "No DMARC TXT record found at _dmarc." + domain,
      recommendation: "Publish a DMARC policy (starting with p=quarantine or p=reject) to prevent domain spoofing.",
    });
  }
  if (spfFound === false) {
    actionPlan.push({
      priority: "MEDIUM",
      category: "email",
      issue: "No SPF TXT record detected",
      recommendation: "Add an SPF TXT record defining authorized mail senders (or v=spf1 -all if non-sending).",
    });
  }

  // Pillar 4: SEO & Metadata
  let seoScore: number | null = null;
  const hasOg = metaVal ? Object.keys(metaVal.openGraph).length > 0 : false;
  const hasTwitter = metaVal ? Object.keys(metaVal.twitter).length > 0 : false;
  if (metaVal) {
    let s = 20;
    if (metaVal.title && metaVal.title.length >= 10) s += 25;
    else {
      actionPlan.push({
        priority: "MEDIUM",
        category: "seo",
        issue: "Missing or very short <title> tag",
        recommendation: "Add a descriptive 30-60 character <title> tag.",
      });
    }
    if (metaVal.description && metaVal.description.length >= 30) s += 25;
    else {
      actionPlan.push({
        priority: "LOW",
        category: "seo",
        issue: "Missing or short meta description",
        recommendation: "Add a 120-160 character meta description.",
      });
    }
    if (metaVal.canonical) s += 10;
    if (hasOg) s += 10;
    if (hasTwitter) s += 10;
    seoScore = Math.min(100, s);
  }

  // Pillar 5: AI Readiness
  const aiScore = typeof aiVal?.score === "number" ? aiVal.score : null;
  const aiGrade = typeof aiVal?.grade === "string" ? aiVal.grade : null;
  const llmsObj = aiVal?.llmsTxt as { found?: boolean } | undefined;
  const robotsObj = aiVal?.robotsTxt as { found?: boolean } | undefined;
  const sitemapObj = aiVal?.sitemap as { found?: boolean } | undefined;
  const hasLlmsTxt = llmsObj ? Boolean(llmsObj.found) : null;
  const hasRobotsTxt = robotsObj ? Boolean(robotsObj.found) : null;
  const hasSitemap = sitemapObj ? Boolean(sitemapObj.found) : null;

  if (hasLlmsTxt === false) {
    actionPlan.push({
      priority: "LOW",
      category: "ai-readiness",
      issue: "No /llms.txt file found",
      recommendation: "Publish /llms.txt so autonomous AI agents can quickly discover your docs and APIs.",
    });
  }

  if (httpVal && httpVal.latencyMs > 1500) {
    actionPlan.push({
      priority: "MEDIUM",
      category: "performance",
      issue: `Slow initial HTTP response (${httpVal.latencyMs}ms)`,
      recommendation: "Enable CDN edge caching and optimize server TTFB below 500ms.",
    });
  }

  // Weighted composite score across available pillars
  const weightedInputs: Array<{ score: number; weight: number }> = [];
  if (securityScore !== null) weightedInputs.push({ score: securityScore, weight: 0.25 });
  if (sslScore !== null) weightedInputs.push({ score: sslScore, weight: 0.25 });
  if (emailAuthScore !== null) weightedInputs.push({ score: emailAuthScore, weight: 0.15 });
  if (seoScore !== null) weightedInputs.push({ score: seoScore, weight: 0.15 });
  if (aiScore !== null) weightedInputs.push({ score: aiScore, weight: 0.20 });

  const totalWeight = weightedInputs.reduce((a, b) => a + b.weight, 0);
  const overallScore =
    totalWeight > 0
      ? Math.round(weightedInputs.reduce((a, b) => a + b.score * b.weight, 0) / totalWeight)
      : 50;

  // Sort action plan HIGH -> MEDIUM -> LOW
  const prioOrder = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  actionPlan.sort((a, b) => prioOrder[a.priority] - prioOrder[b.priority]);

  const dnsRecords = (dnsVal as { records?: Record<string, unknown[]> } | null)?.records ?? {};

  return {
    auditedAt: new Date().toISOString(),
    url,
    domain,
    overallScore,
    grade: gradeFromScore(overallScore),
    pillarScores: {
      security: securityScore,
      ssl: sslScore,
      emailAuth: emailAuthScore,
      seo: seoScore,
      aiReadiness: aiScore,
    },
    http: {
      status: httpVal?.status ?? null,
      finalUrl: httpVal?.finalUrl ?? null,
      latencyMs: httpVal?.latencyMs ?? null,
      redirectCount: httpVal?.redirectCount ?? null,
      server: httpVal?.server ?? null,
    },
    ssl: {
      grade: sslVal?.grade ?? null,
      score: sslVal?.score ?? null,
      httpsReachable: sslVal?.httpsReachable ?? null,
      httpRedirectsToHttps: sslVal?.httpRedirectsToHttps ?? null,
      hstsPresent: sslVal?.hsts.present ?? null,
      certDaysUntilExpiry: sslVal?.certificate?.daysUntilExpiry ?? null,
    },
    securityHeaders: {
      grade: secVal?.grade ?? null,
      score: secVal?.score ?? null,
      missingHeaders: secVal?.missingHeaders ?? [],
    },
    dnsAndEmail: {
      aRecordsCount: Array.isArray(dnsRecords.A) ? dnsRecords.A.length : 0,
      mxRecordsCount: Array.isArray(dnsRecords.MX) ? dnsRecords.MX.length : 0,
      emailAuthScore,
      emailAuthGrade,
      spfFound,
      dmarcFound,
      dkimFound,
    },
    techStack: {
      technologies: techVal ? techVal.technologies.map((t) => t.name) : [],
      categories: techVal ? techVal.categories : {},
    },
    seo: {
      title: metaVal?.title ?? null,
      description: metaVal?.description ?? null,
      canonical: metaVal?.canonical ?? null,
      hasOpenGraph: hasOg,
      hasTwitterCard: hasTwitter,
      linkCount: metaVal?.linkCount ?? 0,
    },
    aiReadiness: {
      score: aiScore,
      grade: aiGrade,
      hasLlmsTxt,
      hasRobotsTxt,
      hasSitemap,
    },
    actionPlan,
    sourcesStatus,
  };
}
