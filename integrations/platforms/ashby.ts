import type { DiscoveredJob, WorkMode } from "@/types/domain";
import { detectWorkMode, emptySalary, parseExperience, salaryFromAnnualRange } from "@/utils/parsing";
import { safeErrorMessage } from "@/utils/errors";
import { getJson } from "./http";
import type { ApiDiscoverySource } from "./types";

/** https://developers.ashbyhq.com/docs/public-job-posting-api */
export interface AshbyJob {
  id?: string;
  title: string;
  location: string;
  secondaryLocations?: Array<{ location: string }>;
  department?: string;
  team?: string;
  isRemote?: boolean;
  workplaceType?: "OnSite" | "Remote" | "Hybrid" | null;
  descriptionPlain?: string;
  publishedAt?: string;
  employmentType?: string;
  jobUrl: string;
  applyUrl: string;
  isListed?: boolean;
  compensation?: {
    compensationTierSummary?: string | null;
    summaryComponents?: Array<{ compensationType: string; interval: string; currencyCode: string; minValue: number | null; maxValue: number | null }>;
  };
}

export function mapAshbyJob(board: string, j: AshbyJob): DiscoveredJob {
  const location = [j.location, ...(j.secondaryLocations ?? []).map((s) => s.location)].filter(Boolean).join("; ") || null;
  const salaryComp = j.compensation?.summaryComponents?.find((c) => c.compensationType === "Salary" && /year/i.test(c.interval));
  const salary = salaryComp
    ? salaryFromAnnualRange(salaryComp.minValue, salaryComp.maxValue, salaryComp.currencyCode, j.compensation?.compensationTierSummary ?? null)
    : emptySalary(j.compensation?.compensationTierSummary ?? null);
  const wmMap: Record<string, WorkMode> = { OnSite: "onsite", Remote: "remote", Hybrid: "hybrid" };
  const description = j.descriptionPlain ?? "";
  const idFromUrl = j.id ?? j.jobUrl.split("/").filter(Boolean).pop() ?? j.jobUrl;
  return {
    platform: "ashby",
    externalJobId: `${board}:${idFromUrl}`,
    url: j.jobUrl,
    applyUrl: j.applyUrl,
    companyName: board,
    companyInfo: [j.department, j.team].filter(Boolean).join(" / ") || null,
    title: j.title,
    description: description || null,
    descriptionComplete: description.length > 200,
    location,
    workMode: (j.workplaceType && wmMap[j.workplaceType]) || (j.isRemote ? "remote" : detectWorkMode(location, description.slice(0, 1500))),
    salary,
    requiredExperience: parseExperience(description),
    employmentType: j.employmentType ?? null,
    postedAt: j.publishedAt ?? null,
    source: `ashby:${board}`,
  };
}

export const ashbySource: ApiDiscoverySource = {
  info: {
    platform: "ashby",
    label: "Ashby career sites",
    accessMode: "api",
    submitMode: "auto_allowed",
    notes: "Public Job Posting API for listings. Applications go through the hosted Ashby form; auto-submit only if you enable it and no CAPTCHA is shown.",
  },
  async discover(boards, fetchImpl) {
    const jobs: DiscoveredJob[] = [];
    const errors: string[] = [];
    for (const board of boards) {
      try {
        const data = await getJson<{ jobs: AshbyJob[] }>(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`, { fetchImpl });
        jobs.push(...data.jobs.filter((j) => j.isListed !== false).map((j) => mapAshbyJob(board, j)));
      } catch (e) {
        errors.push(`ashby:${board}: ${safeErrorMessage(e)}`);
      }
    }
    return { jobs, errors };
  },
};
