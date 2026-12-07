import type { Page } from "playwright";
import type { DiscoveredJob } from "@/types/domain";
import { detectPlatformFromUrl, externalIdFromUrl } from "@/integrations/platforms/emailAlerts";
import { detectWorkMode, emptySalary, parseExperience, parseSalary, salaryFromAnnualRange } from "@/utils/parsing";
import { htmlToText } from "@/utils/text";

/**
 * Reads ONE job page that the user opened in the agent's browser window.
 * Prefers schema.org JobPosting JSON-LD (published by most job sites for search engines), then
 * falls back to visible text. Performs no navigation, clicking, or pagination.
 */
export interface JsonLdJobPosting {
  "@type"?: string | string[];
  title?: string;
  description?: string;
  datePosted?: string;
  employmentType?: string | string[];
  hiringOrganization?: { name?: string; sameAs?: string; description?: string } | string;
  jobLocation?: Array<{ address?: { addressLocality?: string; addressRegion?: string; addressCountry?: string | { name?: string } } }> | { address?: { addressLocality?: string; addressRegion?: string; addressCountry?: string | { name?: string } } };
  jobLocationType?: string;
  baseSalary?: { currency?: string; value?: { minValue?: number; maxValue?: number; value?: number; unitText?: string } };
  experienceRequirements?: string | { monthsOfExperience?: number };
  identifier?: { value?: string } | string;
}

export function jobFromJsonLd(url: string, ld: JsonLdJobPosting): DiscoveredJob | null {
  if (!ld.title) return null;
  const org = typeof ld.hiringOrganization === "string" ? { name: ld.hiringOrganization } : ld.hiringOrganization ?? {};
  if (!org.name) return null;
  const locs = (Array.isArray(ld.jobLocation) ? ld.jobLocation : ld.jobLocation ? [ld.jobLocation] : [])
    .map((l) => {
      const a = l.address ?? {};
      const country = typeof a.addressCountry === "string" ? a.addressCountry : a.addressCountry?.name;
      return [a.addressLocality, a.addressRegion, country].filter(Boolean).join(", ");
    })
    .filter(Boolean);
  const location = locs.join("; ") || (ld.jobLocationType === "TELECOMMUTE" ? "Remote" : null);
  const description = htmlToText(ld.description ?? "");
  const v = ld.baseSalary?.value;
  let salary = emptySalary();
  if (v && (v.minValue || v.maxValue || v.value)) {
    const mult = /month/i.test(v.unitText ?? "") ? 12 : /hour/i.test(v.unitText ?? "") ? 2080 : 1;
    const min = (v.minValue ?? v.value ?? null);
    const max = (v.maxValue ?? v.value ?? null);
    salary = salaryFromAnnualRange(min != null ? min * mult : null, max != null ? max * mult : null, ld.baseSalary?.currency ?? "INR", JSON.stringify(ld.baseSalary));
  }
  const exp = typeof ld.experienceRequirements === "object" && ld.experienceRequirements?.monthsOfExperience
    ? { minYears: Math.round(ld.experienceRequirements.monthsOfExperience / 12), maxYears: null, raw: `${ld.experienceRequirements.monthsOfExperience} months` }
    : parseExperience(typeof ld.experienceRequirements === "string" ? ld.experienceRequirements : description);
  const platform = detectPlatformFromUrl(url);
  return {
    platform,
    externalJobId: externalIdFromUrl(url),
    url,
    applyUrl: url,
    companyName: org.name,
    companyInfo: org.description ? htmlToText(org.description).slice(0, 1000) : null,
    title: ld.title,
    description: description || null,
    descriptionComplete: description.length > 200,
    location,
    workMode: ld.jobLocationType === "TELECOMMUTE" ? "remote" : detectWorkMode(location, ld.title, description.slice(0, 1500)),
    salary,
    requiredExperience: exp,
    employmentType: Array.isArray(ld.employmentType) ? ld.employmentType.join(", ") : ld.employmentType ?? null,
    postedAt: ld.datePosted ?? null,
    source: "assisted_capture",
  };
}

function findJobPosting(node: unknown): JsonLdJobPosting | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) { const f = findJobPosting(n); if (f) return f; }
    return null;
  }
  const obj = node as Record<string, unknown>;
  const t = obj["@type"];
  if (t === "JobPosting" || (Array.isArray(t) && t.includes("JobPosting"))) return obj as JsonLdJobPosting;
  if (obj["@graph"]) return findJobPosting(obj["@graph"]);
  return null;
}

export function jobFromHtml(url: string, html: string): DiscoveredJob | null {
  const scripts = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  for (const s of scripts) {
    try {
      const posting = findJobPosting(JSON.parse(s.trim()));
      if (posting) return jobFromJsonLd(url, posting);
    } catch {
      /* malformed JSON-LD: try the next block */
    }
  }
  return null;
}

/** Capture the job shown on the page. Returns null if the page has no recognisable job posting. */
export async function captureJobFromPage(page: Page): Promise<DiscoveredJob | null> {
  const url = page.url();
  const html = await page.content();
  const fromLd = jobFromHtml(url, html);
  if (fromLd) return fromLd;
  // Fallback: visible heading and body text. Company is left for the user to confirm.
  const { title, text } = await page.evaluate(() => ({
    title: document.querySelector("h1")?.textContent?.trim() ?? document.title,
    text: document.body?.innerText?.slice(0, 30000) ?? "",
  }));
  if (!title || text.length < 300) return null;
  return {
    platform: detectPlatformFromUrl(url),
    externalJobId: externalIdFromUrl(url),
    url, applyUrl: url,
    companyName: "Unknown (confirm)",
    companyInfo: null, title, description: text, descriptionComplete: true,
    location: null, workMode: detectWorkMode(text.slice(0, 3000)),
    salary: parseSalary(text.match(/[^\n]*(?:lpa|lakh|₹|ctc|salary)[^\n]*/i)?.[0] ?? null),
    requiredExperience: parseExperience(text), employmentType: null, postedAt: null, source: "assisted_capture_text",
  };
}
