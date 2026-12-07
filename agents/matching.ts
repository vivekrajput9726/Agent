import { BaseAgent, type AgentContext } from "./base";
import { JOB_MATCHING_SYSTEM, JobMatchingOutputSchema, type JobMatchingOutput } from "@/prompts/jobMatching";
import { bandFor, decide, ruleBreakdown, weightedTotal, type Breakdown } from "@/services/matching/rules";
import type { ApplicationRecord, ApplicationStatus, MatchBand, MatchDecision } from "@/types/domain";
import type { CandidateProfile } from "@/types/profile";
import { AgentError, safeErrorMessage } from "@/utils/errors";
import { truncate } from "@/utils/text";

export interface MatchingInput {
  applicationIds: number[];
}
export interface MatchResult {
  applicationId: number;
  score: number;
  band: MatchBand;
  decision: MatchDecision;
  method: "claude" | "rules";
}
export interface MatchingOutput {
  results: MatchResult[];
  failed: Array<{ applicationId: number; error: string }>;
}

const R = ["applications", "profiles", "settings", "humanActions"] as const;
const S = ["llm"] as const;
type Ctx = AgentContext<(typeof R)[number], (typeof S)[number]>;

/** Profile text sent to Claude: skills, experience and preferences only; no contact details. */
export function profileForPrompt(p: CandidateProfile): string {
  return JSON.stringify({
    totalExperienceYears: p.totalExperienceYears,
    headline: p.headline,
    summary: p.summary,
    skills: [...p.skills.technical, ...p.skills.aiTools, ...p.skills.confirmedNotOnResume],
    experience: p.experience.map((e) => ({ title: e.title, company: e.company, start: e.startDate, end: e.endDate, highlights: e.highlights })),
    projects: p.projects.map((x) => ({ name: x.name, technologies: x.technologies, highlights: x.highlights })),
    targetRoles: p.preferences.targetRoles,
    education: p.education.map((e) => e.degree),
  });
}

export class JobMatchingAgent extends BaseAgent<MatchingInput, MatchingOutput, (typeof R)[number], (typeof S)[number]> {
  readonly name = "JobMatchingAgent";
  readonly description = "Scores each job 0-100 on a weighted rubric, explains the score and decides the next step.";
  readonly permissions = { repos: R, services: S };

  protected async execute(input: MatchingInput, ctx: Ctx): Promise<MatchingOutput> {
    const out: MatchingOutput = { results: [], failed: [] };
    const profile = ctx.repos.profiles.get();
    const settings = ctx.repos.settings.get();
    for (const id of input.applicationIds) {
      const app = ctx.repos.applications.get(id);
      if (!app) continue;
      if (!["Discovered", "Analyzing", "Action Required"].includes(app.status) && app.matchScore != null) continue;
      try {
        ctx.repos.applications.updateStatus(id, "Analyzing");
        const r = await this.evaluate(app, profile, settings.matching, ctx);
        out.results.push(r);
      } catch (e) {
        const msg = safeErrorMessage(e);
        ctx.repos.applications.updateStatus(id, "Discovered", { error: `matching failed: ${msg}` });
        out.failed.push({ applicationId: id, error: msg });
      }
    }
    return out;
  }

  private async evaluate(app: ApplicationRecord, profile: CandidateProfile, m: { autoApplyMinScore: number; shortlistMinScore: number; maxExperienceGapYears: number }, ctx: Ctx): Promise<MatchResult> {
    const rules = ruleBreakdown(app, profile);
    let breakdown: Breakdown = rules.breakdown;
    let method: "claude" | "rules" = "rules";
    let llm: JobMatchingOutput | null = null;

    const hasText = (app.jobDescription?.length ?? 0) > 150;
    if (ctx.services.llm.enabled && hasText) {
      try {
        const res = await ctx.services.llm.structured({
          purpose: "job_matching",
          system: JOB_MATCHING_SYSTEM,
          input: `<candidate_profile>\n${profileForPrompt(profile)}\n</candidate_profile>\n\n<job>\nTitle: ${app.jobTitle}\nCompany: ${app.companyName}\nLocation: ${app.location ?? "not stated"} (${app.workMode})\nSalary: ${app.salary.raw ?? "not disclosed"}\n\n${truncate(app.jobDescription ?? "", 30000)}\n</job>`,
          schema: JobMatchingOutputSchema,
          effort: "low",
          maxTokens: 4000,
        });
        llm = res.data;
        // Claude judges the qualitative components; location and salary stay rule-based (facts).
        breakdown = { ...rules.breakdown, skills: llm.skills, experience: llm.experience, role: llm.role };
        method = "claude";
      } catch (e) {
        ctx.log("warn", `Claude scoring failed for #${app.id}, using rules: ${safeErrorMessage(e)}`);
        if (e instanceof AgentError && e.code === "llm_auth") throw e;
      }
    }

    const score = weightedTotal(breakdown);
    const band = bandFor(score);
    const years = profile.totalExperienceYears;
    const reqMin = llm?.requiredYearsMin ?? app.requiredExperienceMinYears;
    const experienceTooHigh = years != null && reqMin != null && reqMin > years + m.maxExperienceGapYears;
    const irrelevant = llm ? !llm.isRelevantRole : breakdown.role.score < 45;
    const { decision, reason } = decide({
      score, breakdown, belowSalaryFloor: rules.belowSalaryFloor, experienceTooHigh, irrelevant,
      descriptionComplete: app.descriptionComplete, autoApplyMinScore: m.autoApplyMinScore, shortlistMinScore: m.shortlistMinScore,
    });

    const lines = [
      `${score}/100 (${band} match) → ${decisionLabel(decision)}: ${reason}.`,
      llm?.summary,
      `• Skills ${breakdown.skills.score} × 35%: ${breakdown.skills.reason}`,
      `• Experience ${breakdown.experience.score} × 25%: ${breakdown.experience.reason}`,
      `• Role ${breakdown.role.score} × 20%: ${breakdown.role.reason}`,
      `• Location ${breakdown.location.score} × 10%: ${breakdown.location.reason}`,
      `• Salary ${breakdown.salary.score} × 10%: ${breakdown.salary.reason}`,
      llm?.mustHaveGaps.length ? `Gaps: ${llm.mustHaveGaps.join(", ")}` : rules.missingSkills.length ? `Not on your profile: ${rules.missingSkills.join(", ")}` : null,
      method === "rules" ? "(Scored with rules only; Claude was not used.)" : null,
    ].filter(Boolean);
    const explanation = lines.join("\n");

    ctx.repos.applications.saveMatch(app.id, { score, band, decision, explanation, breakdown: { ...breakdown, llm }, method, model: method === "claude" ? ctx.services.llm.model : null });
    if (llm && app.requiredExperienceMinYears == null && llm.requiredYearsMin != null) {
      ctx.repos.applications.updateJobDetails(app.id, { requiredExperience: { minYears: llm.requiredYearsMin, maxYears: llm.requiredYearsMax, raw: "from description" } });
    }

    const next: Record<MatchDecision, ApplicationStatus> = {
      auto_apply: "Shortlisted", shortlist: "Shortlisted", low_priority: "Discovered", reject: "Rejected", needs_details: "Action Required",
    };
    ctx.repos.applications.updateStatus(app.id, next[decision], { actionReason: decision === "needs_details" ? "Open this job in the agent's browser so the full description can be captured." : decision === "shortlist" ? "Score 70-79: review and approve to apply." : null });
    if (decision === "needs_details") {
      ctx.repos.humanActions.open({ applicationId: app.id, type: "capture_job_details", message: `Open "${app.jobTitle}" at ${app.companyName} so the agent can read the full job description.`, details: { url: app.jobUrl } });
    }
    ctx.log("info", `#${app.id} ${app.jobTitle} @ ${app.companyName}: ${score} ${band} → ${decision} (${method})`);
    return { applicationId: app.id, score, band, decision, method };
  }

  protected override summarize(o: MatchingOutput): string {
    const by = (d: MatchDecision) => o.results.filter((r) => r.decision === d).length;
    return `${o.results.length} scored: ${by("auto_apply")} apply, ${by("shortlist")} review, ${by("reject")} rejected, ${by("needs_details")} need details; ${o.failed.length} failed`;
  }
}

export function decisionLabel(d: MatchDecision): string {
  return { auto_apply: "Apply", shortlist: "Shortlist for review", reject: "Reject", low_priority: "Low priority", needs_details: "Needs full description" }[d];
}
