import type { DiscoveredJob } from "@/types/domain";
import type { CandidateProfile } from "@/types/profile";
import { isIndiaLocation } from "@/utils/parsing";

/**
 * Cheap pre-filter applied before anything is stored or sent to Claude. It removes listings that are
 * clearly irrelevant (wrong role family, wrong country, far too senior). Borderline jobs pass through
 * so the matching agent can decide with full context.
 */

const ROLE_TERMS = [
  "react", "frontend", "front end", "front-end", "next.js", "nextjs", "javascript", "typescript", "ui engineer",
  "ui developer", "web developer", "software engineer", "software developer", "sde", "full stack", "fullstack",
  "full-stack", "mern", "product engineer", "application developer", "member of technical staff",
];
const EXCLUDE_TITLE = /\b(staff|principal|director|head of|vp|vice president|manager|architect|intern(ship)?|android|ios|swift|kotlin|\.net|c#|golang|go developer|java developer|data scientist|data engineer|ml engineer|machine learning|devops|sre|site reliability|qa|test engineer|sdet|salesforce|sap|embedded|firmware|php|wordpress|recruiter|sales|marketing|designer)\b/i;
const FOREIGN_ONLY = /\b(us|usa|united states|canada|uk|united kingdom|europe|emea|germany|france|netherlands|spain|poland|australia|brazil|latam|mexico|philippines|singapore|japan|americas|north america)\b(?!.*india)/i;

export interface FilterResult {
  keep: boolean;
  reason: string | null;
}

export function isRelevantTitle(title: string, extraKeywords: string[] = []): boolean {
  const t = title.toLowerCase();
  if (EXCLUDE_TITLE.test(t)) {
    // "Senior Software Engineer (Frontend)" is fine; "Engineering Manager" is not.
    return false;
  }
  return [...ROLE_TERMS, ...extraKeywords.map((k) => k.toLowerCase())].some((k) => t.includes(k));
}

export function isLocationAcceptable(job: Pick<DiscoveredJob, "location" | "workMode">): boolean {
  const loc = job.location ?? "";
  if (!loc) return true; // unknown: let matching decide
  if (isIndiaLocation(loc)) return true;
  if (job.workMode === "remote" || /remote|anywhere|worldwide|global/i.test(loc)) {
    return !FOREIGN_ONLY.test(loc) || /anywhere|worldwide|global|apac|asia/i.test(loc);
  }
  return false;
}

export function preFilter(job: DiscoveredJob, profile: CandidateProfile, maxExperienceGapYears: number): FilterResult {
  if (!isRelevantTitle(job.title, profile.preferences.searchKeywords)) return { keep: false, reason: "title not in target role family" };
  if (!isLocationAcceptable(job)) return { keep: false, reason: `location outside India/remote: ${job.location}` };
  const years = profile.totalExperienceYears;
  const min = job.requiredExperience?.minYears;
  if (years != null && min != null && min > years + maxExperienceGapYears) return { keep: false, reason: `requires ${min}+ years` };
  if (job.employmentType && /part[- ]time|contract|temporary|freelance/i.test(job.employmentType) && !profile.preferences.employmentTypes.some((e) => /contract|part/i.test(e))) {
    return { keep: false, reason: `employment type ${job.employmentType}` };
  }
  return { keep: true, reason: null };
}
