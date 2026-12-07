import type { DiscoveredJob } from "@/types/domain";
import { detectWorkMode, emptySalary, parseExperience, salaryFromAnnualRange } from "@/utils/parsing";
import { htmlToText } from "@/utils/text";
import { safeErrorMessage } from "@/utils/errors";
import { getJson } from "./http";
import type { ApiDiscoverySource } from "./types";

/** https://developers.greenhouse.io/job-board.html (public, unauthenticated GET endpoints) */
export interface GreenhouseJob {
  id: number;
  title: string;
  updated_at: string;
  first_published?: string;
  absolute_url: string;
  company_name?: string;
  location: { name: string } | null;
  content?: string;
  departments?: Array<{ name: string }>;
  offices?: Array<{ name: string; location?: string | null }>;
  metadata?: Array<{ name: string; value: unknown }> | null;
  pay_input_ranges?: Array<{ min_cents: number; max_cents: number; currency_type: string }>;
}

export function mapGreenhouseJob(board: string, j: GreenhouseJob, boardName?: string): DiscoveredJob {
  // Greenhouse returns HTML-escaped HTML in `content`.
  const description = htmlToText(htmlToText(j.content ?? ""));
  const location = [j.location?.name, ...(j.offices ?? []).map((o) => o.location ?? o.name)].filter(Boolean).join("; ") || null;
  const pay = j.pay_input_ranges?.[0];
  const salary = pay ? salaryFromAnnualRange(pay.min_cents / 100, pay.max_cents / 100, pay.currency_type, `${pay.currency_type} ${pay.min_cents / 100}-${pay.max_cents / 100}`) : emptySalary();
  return {
    platform: "greenhouse",
    externalJobId: `${board}:${j.id}`,
    url: j.absolute_url,
    applyUrl: j.absolute_url,
    companyName: j.company_name ?? boardName ?? board,
    companyInfo: j.departments?.map((d) => d.name).join(", ") || null,
    title: j.title,
    description: description || null,
    descriptionComplete: description.length > 200,
    location,
    workMode: detectWorkMode(location, j.title, description.slice(0, 1500)),
    salary,
    requiredExperience: parseExperience(description),
    employmentType: null,
    postedAt: j.first_published ?? j.updated_at ?? null,
    source: `greenhouse:${board}`,
  };
}

export const greenhouseSource: ApiDiscoverySource = {
  info: {
    platform: "greenhouse",
    label: "Greenhouse career sites",
    accessMode: "api",
    submitMode: "auto_allowed",
    notes: "Public Job Board API for listings. Applications go through the company's hosted form; auto-submit only if you enable it and no CAPTCHA is shown.",
  },
  async discover(boards, fetchImpl) {
    const jobs: DiscoveredJob[] = [];
    const errors: string[] = [];
    for (const board of boards) {
      try {
        const base = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}`;
        // Board endpoint gives the company's display name; the list endpoint does not.
        const meta = await getJson<{ name?: string }>(base, { fetchImpl }).catch(() => ({ name: undefined }));
        const data = await getJson<{ jobs: GreenhouseJob[] }>(`${base}/jobs?content=true`, { fetchImpl });
        jobs.push(...data.jobs.map((j) => mapGreenhouseJob(board, j, meta.name)));
      } catch (e) {
        errors.push(`greenhouse:${board}: ${safeErrorMessage(e)}`);
      }
    }
    return { jobs, errors };
  },
};
