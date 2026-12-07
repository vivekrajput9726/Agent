import type { DiscoveredJob } from "@/types/domain";
import { detectWorkMode, emptySalary, parseExperience, salaryFromAnnualRange } from "@/utils/parsing";
import { safeErrorMessage } from "@/utils/errors";
import { getJson } from "./http";
import type { ApiDiscoverySource } from "./types";

/** https://github.com/lever/postings-api (public postings endpoint) */
export interface LeverPosting {
  id: string;
  text: string;
  hostedUrl: string;
  applyUrl: string;
  createdAt?: number;
  workplaceType?: "onsite" | "remote" | "hybrid" | "unspecified";
  country?: string;
  categories: { team?: string; department?: string; location?: string; allLocations?: string[]; commitment?: string };
  descriptionPlain?: string;
  additionalPlain?: string;
  lists?: Array<{ text: string; content: string }>;
  salaryRange?: { min: number; max: number; currency: string; interval: string };
}

export function mapLeverPosting(site: string, p: LeverPosting): DiscoveredJob {
  const lists = (p.lists ?? []).map((l) => `${l.text}\n${l.content.replace(/<li>/g, "• ").replace(/<[^>]+>/g, "\n")}`).join("\n\n");
  const description = [p.descriptionPlain, lists, p.additionalPlain].filter(Boolean).join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
  const location = [p.categories.location, ...(p.categories.allLocations ?? [])].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join("; ") || null;
  const sr = p.salaryRange;
  const salary = sr && /year|annual/i.test(sr.interval) ? salaryFromAnnualRange(sr.min, sr.max, sr.currency, `${sr.currency} ${sr.min}-${sr.max} ${sr.interval}`) : emptySalary();
  const wm = p.workplaceType && p.workplaceType !== "unspecified" ? p.workplaceType : detectWorkMode(location, description.slice(0, 1500));
  return {
    platform: "lever",
    externalJobId: `${site}:${p.id}`,
    url: p.hostedUrl,
    applyUrl: p.applyUrl,
    companyName: site,
    companyInfo: [p.categories.department, p.categories.team].filter(Boolean).join(" / ") || null,
    title: p.text,
    description: description || null,
    descriptionComplete: description.length > 200,
    location,
    workMode: wm,
    salary,
    requiredExperience: parseExperience(description),
    employmentType: p.categories.commitment ?? null,
    postedAt: p.createdAt ? new Date(p.createdAt).toISOString() : null,
    source: `lever:${site}`,
  };
}

export const leverSource: ApiDiscoverySource = {
  info: {
    platform: "lever",
    label: "Lever career sites",
    accessMode: "api",
    submitMode: "auto_allowed",
    notes: "Public Postings API for listings. Applications go through the hosted Lever form; auto-submit only if you enable it and no CAPTCHA is shown.",
  },
  async discover(sites, fetchImpl) {
    const jobs: DiscoveredJob[] = [];
    const errors: string[] = [];
    for (const site of sites) {
      try {
        const data = await getJson<LeverPosting[]>(`https://api.lever.co/v0/postings/${encodeURIComponent(site)}?mode=json`, { fetchImpl });
        jobs.push(...data.map((p) => mapLeverPosting(site, p)));
      } catch (e) {
        errors.push(`lever:${site}: ${safeErrorMessage(e)}`);
      }
    }
    return { jobs, errors };
  },
};
