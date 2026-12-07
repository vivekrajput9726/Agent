import type { ApplicationRecord, MatchBand, MatchDecision } from "@/types/domain";
import { salaryFloorFor, type CandidateProfile } from "@/types/profile";
import { isIndiaLocation } from "@/utils/parsing";
import { canonicalizeSkills, extractSkills } from "./skills";

export const WEIGHTS = { skills: 35, experience: 25, role: 20, location: 10, salary: 10 } as const;
export type Component = keyof typeof WEIGHTS;

export interface ComponentScore {
  score: number; // 0..100
  reason: string;
}
export type Breakdown = Record<Component, ComponentScore>;

export function weightedTotal(b: Breakdown): number {
  const total = (Object.keys(WEIGHTS) as Component[]).reduce((acc, k) => acc + (b[k].score * WEIGHTS[k]) / 100, 0);
  return Math.round(Math.max(0, Math.min(100, total)));
}

export function bandFor(score: number): MatchBand {
  if (score >= 90) return "Excellent";
  if (score >= 80) return "Strong";
  if (score >= 70) return "Good";
  if (score >= 60) return "Moderate";
  return "Low";
}

type Job = Pick<ApplicationRecord, "jobTitle" | "jobDescription" | "location" | "workMode" | "salary" | "requiredExperienceMinYears" | "requiredExperienceMaxYears" | "descriptionComplete">;

export function candidateSkillSet(p: CandidateProfile): Set<string> {
  return canonicalizeSkills([...p.skills.technical, ...p.skills.aiTools, ...p.skills.confirmedNotOnResume, ...p.experience.flatMap((e) => [...e.highlights, ...e.technologies]), ...p.projects.flatMap((x) => x.technologies)]);
}

export function scoreSkills(job: Job, p: CandidateProfile): ComponentScore & { matched: string[]; missing: string[] } {
  const required = extractSkills(`${job.jobTitle}\n${job.jobDescription ?? ""}`);
  const have = candidateSkillSet(p);
  if (required.length === 0) return { score: 60, reason: "No specific technologies listed", matched: [], missing: [] };
  const matched = required.filter((s) => have.has(s));
  const missing = required.filter((s) => !have.has(s));
  // Core frontend stack counts double.
  const core = new Set(["react", "typescript", "javascript", "next.js"]);
  const weight = (s: string) => (core.has(s) ? 2 : 1);
  const got = matched.reduce((a, s) => a + weight(s), 0);
  const all = required.reduce((a, s) => a + weight(s), 0);
  const score = Math.round((got / all) * 100);
  return { score, reason: `Matches ${matched.length}/${required.length} listed technologies${missing.length ? `; missing ${missing.slice(0, 6).join(", ")}` : ""}`, matched, missing };
}

export function scoreExperience(job: Job, p: CandidateProfile): ComponentScore {
  const years = p.totalExperienceYears;
  const min = job.requiredExperienceMinYears;
  const max = job.requiredExperienceMaxYears;
  if (years == null) return { score: 50, reason: "Candidate experience not set" };
  if (min == null && max == null) {
    if (/\bsenior\b|\bsr\.?\b|\blead\b/i.test(job.jobTitle)) return { score: 55, reason: "Senior title, experience not stated" };
    return { score: 75, reason: "Experience requirement not stated" };
  }
  if (min != null && years < min) {
    const gap = min - years;
    return { score: Math.max(0, Math.round(100 - gap * 35)), reason: `Requires ${min}+ years; you have ${years}` };
  }
  if (max != null && years > max + 2) return { score: 70, reason: `Range ${min ?? 0}-${max} years; you may be over-qualified` };
  return { score: 100, reason: `Requires ${min ?? 0}${max != null ? `-${max}` : "+"} years; you have ${years}` };
}

export function scoreRole(job: Job, p: CandidateProfile): ComponentScore {
  const t = job.jobTitle.toLowerCase();
  let score = 40;
  let reason = "Role is outside your target list";
  if (/react|front ?-?end|next\.?js|ui (engineer|developer)/.test(t)) { score = 100; reason = "Frontend / React role"; }
  else if (/full ?-?stack|mern/.test(t)) {
    const fe = /(react|next|frontend|front-end)/i.test(job.jobDescription ?? "");
    score = fe ? 85 : 65; reason = fe ? "Full-stack role with React/frontend focus" : "Full-stack role, frontend focus unclear";
  }
  else if (/software (engineer|developer)|sde|product engineer|web developer|application developer|member of technical staff/.test(t)) {
    const fe = /(react|next\.?js|frontend|front-end|typescript)/i.test(job.jobDescription ?? "");
    score = fe ? 90 : 65; reason = fe ? "Software engineer role using your frontend stack" : "Generic software role";
  }
  if (p.preferences.targetRoles.some((r) => r.toLowerCase().replace(/\(.*\)/, "").trim() === t.trim())) { score = Math.max(score, 100); reason = "Exact target role"; }
  if (/\b(senior|sr\.?|lead)\b/.test(t) && (p.totalExperienceYears ?? 0) < 5) { score -= 15; reason += "; title is senior for 3 years"; }
  return { score: Math.max(0, score), reason };
}

export function scoreLocation(job: Job, p: CandidateProfile): ComponentScore {
  const loc = job.location ?? "";
  const preferred = p.preferences.preferredLocations.map((l) => l.toLowerCase()).filter((l) => !["india", "remote"].includes(l));
  const inPreferred = preferred.some((l) => loc.toLowerCase().includes(l));
  if (job.workMode === "remote") {
    if (!loc || isIndiaLocation(loc) || /anywhere|worldwide|global|apac|asia/i.test(loc)) return { score: 100, reason: "Remote, open to India" };
    return { score: 30, reason: `Remote, but location says ${loc}` };
  }
  if (!loc) return { score: 60, reason: "Location not stated" };
  if (!isIndiaLocation(loc)) return { score: 0, reason: `Outside India: ${loc}` };
  if (inPreferred) return { score: 100, reason: `${job.workMode === "hybrid" ? "Hybrid" : "On-site"} in a preferred location (${loc})` };
  if (job.workMode === "hybrid") return { score: p.sensitive.willingToRelocate === false ? 40 : 80, reason: `Hybrid in ${loc}${p.sensitive.willingToRelocate ? " (you're open to relocating)" : ""}` };
  return { score: p.sensitive.willingToRelocate === false ? 20 : 65, reason: `On-site in ${loc}` };
}

export function scoreSalary(job: Job, p: CandidateProfile): ComponentScore & { belowFloor: boolean } {
  const floor = salaryFloorFor(p, job.location, job.workMode);
  const { minLpa: prefMin, maxLpa: prefMax } = { minLpa: p.preferences.expectedSalaryMinLpa, maxLpa: p.preferences.expectedSalaryMaxLpa };
  if (!job.salary.disclosed || job.salary.maxLpa == null) return { score: 60, reason: "Salary not disclosed", belowFloor: false };
  const top = job.salary.maxLpa;
  const range = `${job.salary.minLpa}-${job.salary.maxLpa} LPA`;
  if (floor.minLpa != null && top < floor.minLpa) return { score: 0, reason: `${range} is below your ${floor.minLpa} LPA minimum for ${floor.label}`, belowFloor: true };
  if (prefMin != null && top >= prefMin && (prefMax == null || (job.salary.minLpa ?? top) <= prefMax + 6)) return { score: 100, reason: `${range} overlaps your ${prefMin}-${prefMax} LPA preference`, belowFloor: false };
  if (prefMin != null && top >= prefMin) return { score: 100, reason: `${range}, above your preference`, belowFloor: false };
  return { score: 55, reason: `${range} is above your minimum but below your ${prefMin}-${prefMax} LPA preference`, belowFloor: false };
}

export function ruleBreakdown(job: Job, p: CandidateProfile) {
  const skills = scoreSkills(job, p);
  const salary = scoreSalary(job, p);
  return {
    breakdown: {
      skills: { score: skills.score, reason: skills.reason },
      experience: scoreExperience(job, p),
      role: scoreRole(job, p),
      location: scoreLocation(job, p),
      salary: { score: salary.score, reason: salary.reason },
    } satisfies Breakdown,
    matchedSkills: skills.matched,
    missingSkills: skills.missing,
    belowSalaryFloor: salary.belowFloor,
  };
}

export interface DecisionInput {
  score: number;
  breakdown: Breakdown;
  belowSalaryFloor: boolean;
  experienceTooHigh: boolean;
  irrelevant: boolean;
  descriptionComplete: boolean;
  autoApplyMinScore: number;
  shortlistMinScore: number;
}

/** Final decision, applied in code. The model never decides on its own whether to apply. */
export function decide(d: DecisionInput): { decision: MatchDecision; reason: string } {
  if (d.irrelevant) return { decision: "reject", reason: "Not a relevant role" };
  if (d.experienceTooHigh) return { decision: "reject", reason: "Requires substantially more experience" };
  if (d.belowSalaryFloor) return { decision: "reject", reason: "Disclosed salary is below your minimum" };
  if (!d.descriptionComplete) {
    return d.score >= 60
      ? { decision: "needs_details", reason: "Promising, but the full job description is needed before applying" }
      : { decision: "low_priority", reason: "Low provisional score from the alert teaser" };
  }
  if (d.score >= d.autoApplyMinScore) return { decision: "auto_apply", reason: `Score ${d.score} ≥ ${d.autoApplyMinScore}` };
  if (d.score >= d.shortlistMinScore) return { decision: "shortlist", reason: `Score ${d.score} is in the review band` };
  return { decision: "low_priority", reason: `Score ${d.score} below ${d.shortlistMinScore}` };
}
