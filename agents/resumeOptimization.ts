import path from "node:path";
import { BaseAgent, type AgentContext } from "./base";
import { RESUME_TAILORING_SYSTEM, TailoringPlanSchema, type TailoringPlan } from "@/prompts/resumeTailoring";
import { safeFileName } from "@/services/files";
import { renderResumePdf } from "@/services/resume/render";
import { applyPlan, ruleBasedPlan } from "@/services/resume/tailor";
import { ResumeContentSchema } from "@/types/resume";
import { HumanActionRequired, safeErrorMessage } from "@/utils/errors";
import { sha256 } from "@/utils/crypto";
import { truncate } from "@/utils/text";

export interface ResumeOptimizationInput { applicationId: number }
export interface ResumeOptimizationOutput { resumeVersionId: number; filePath: string; method: "claude" | "rules"; reverted: string[]; keywords: string[] }

const R = ["applications", "resumes", "profiles", "humanActions"] as const;
const S = ["llm", "files"] as const;

export class ResumeOptimizationAgent extends BaseAgent<ResumeOptimizationInput, ResumeOptimizationOutput, (typeof R)[number], (typeof S)[number]> {
  readonly name = "ResumeOptimizationAgent";
  readonly description = "Tailors the original resume to one job using only verified facts, renders an ATS-friendly PDF and versions it.";
  readonly permissions = { repos: R, services: S };

  protected async execute(input: ResumeOptimizationInput, ctx: AgentContext<(typeof R)[number], (typeof S)[number]>): Promise<ResumeOptimizationOutput> {
    const app = ctx.repos.applications.get(input.applicationId);
    if (!app) throw new Error(`Application ${input.applicationId} not found`);
    const profile = ctx.repos.profiles.get();
    const original = ctx.repos.resumes.getActiveOriginal(profile.id);
    if (!original?.contentJson || !original.extractedText) {
      ctx.repos.humanActions.open({ applicationId: null, type: "resume_missing", message: "Upload your resume (and review the extracted profile) before the agent can tailor resumes." });
      throw new HumanActionRequired("resume_missing", "No structured original resume available.");
    }
    if (!app.jobDescription || !app.descriptionComplete) throw new HumanActionRequired("capture_job_details", "The full job description is needed before tailoring the resume.");

    const originalContent = ResumeContentSchema.parse(JSON.parse(original.contentJson));
    const extraSkills = profile.skills.confirmedNotOnResume;
    const jobText = `${app.jobTitle}\n${app.jobDescription}`;

    let plan: TailoringPlan = ruleBasedPlan(originalContent, jobText);
    let method: "claude" | "rules" = "rules";
    if (ctx.services.llm.enabled) {
      try {
        const res = await ctx.services.llm.structured({
          purpose: "resume_tailoring",
          system: RESUME_TAILORING_SYSTEM,
          input: [
            `<original_resume>\n${JSON.stringify(originalContent)}\n</original_resume>`,
            `<allowed_extra_skills>\n${JSON.stringify(extraSkills)}\n</allowed_extra_skills>`,
            `<job>\nTitle: ${app.jobTitle}\nCompany: ${app.companyName}\n\n${truncate(app.jobDescription, 25000)}\n</job>`,
          ].join("\n\n"),
          schema: TailoringPlanSchema,
          effort: "medium",
          maxTokens: 8000,
        });
        plan = res.data;
        method = "claude";
      } catch (e) {
        ctx.log("warn", `Claude tailoring failed; using rule-based reordering: ${safeErrorMessage(e)}`);
      }
    }

    const { content, reverted } = applyPlan(originalContent, original.extractedText, plan, extraSkills);
    if (reverted.length) ctx.log("info", `Fact-check reverted ${reverted.length} change(s)`, reverted);

    const pdf = await renderResumePdf(content);
    const fileName = `${new Date().toISOString().slice(0, 10)}_${safeFileName(app.companyName)}_${safeFileName(app.jobTitle)}_${app.id}.pdf`;
    const stored = ctx.services.files.write(path.join("resumes", "customized", fileName), pdf);
    const version = ctx.repos.resumes.create({
      candidateId: profile.id, kind: "customized", parentId: original.id, applicationId: app.id,
      label: `${app.jobTitle} @ ${app.companyName}`, filePath: stored.path, mimeType: "application/pdf", sha256: sha256(pdf.toString("base64")),
      extractedText: null, contentJson: JSON.stringify(content), keywords: plan.jobKeywords,
      changeNotes: [...plan.changeNotes, ...(reverted.length ? [`Fact-check reverted: ${reverted.join("; ")}`] : [])].join("\n"),
      isActive: false,
    });
    ctx.repos.applications.linkResume(app.id, version.id, stored.path);
    if (["Shortlisted", "Discovered", "Analyzing"].includes(app.status)) ctx.repos.applications.updateStatus(app.id, "Resume Prepared");
    return { resumeVersionId: version.id, filePath: stored.path, method, reverted, keywords: plan.jobKeywords };
  }

  protected override summarize(o: ResumeOptimizationOutput): string {
    return `Resume v${o.resumeVersionId} (${o.method}), ${o.reverted.length} change(s) reverted by fact-check`;
  }
}
