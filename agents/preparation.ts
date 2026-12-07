import path from "node:path";
import { BaseAgent, type AgentContext } from "./base";
import { detectBlocker } from "@/automation/blockers";
import { fillField, readFormFields, readValidationErrors, type FormField } from "@/automation/forms";
import { isJobClosed, pageText, verifyIdentity } from "@/automation/pageChecks";
import { FLOWS } from "@/automation/platformFlows";
import { preparedSessions } from "@/automation/sessions";
import { decideField, type FieldDecision } from "@/services/answers";
import { HumanActionRequired } from "@/utils/errors";
import { NO_RETRY } from "@/utils/retry";

export interface PreparationInput { applicationId: number }
export interface FieldReport { label: string; required: boolean; kind: string; decision: FieldDecision["action"]; source?: string; reason?: string; filled?: boolean }
export interface PreparationOutput {
  outcome: "ready" | "kit_ready" | "needs_user" | "closed";
  fields: FieldReport[];
  handoffs: string[];
  screenshot: string | null;
}

const R = ["applications", "attempts", "profiles", "resumes", "humanActions", "settings"] as const;
const S = ["browser", "files"] as const;
type Ctx = AgentContext<(typeof R)[number], (typeof S)[number]>;

export class ApplicationPreparationAgent extends BaseAgent<PreparationInput, PreparationOutput, (typeof R)[number], (typeof S)[number]> {
  readonly name = "ApplicationPreparationAgent";
  readonly description = "Opens the listing, verifies it, reads the form, fills verified answers, uploads the tailored resume and validates.";
  readonly permissions = { repos: R, services: S };
  // Browser work is not blindly retried: a retry could double-fill or trigger rate limits.
  override readonly retryPolicy = NO_RETRY;

  protected async execute(input: PreparationInput, ctx: Ctx): Promise<PreparationOutput> {
    const app = ctx.repos.applications.get(input.applicationId);
    if (!app) throw new Error(`Application ${input.applicationId} not found`);
    const profile = ctx.repos.profiles.get();
    const flow = FLOWS[app.platform];
    const resumePath = app.customizedResumePath;
    if (!resumePath || !ctx.services.files.exists(resumePath)) {
      throw new HumanActionRequired("resume_missing", "Tailored resume not found for this application; run resume preparation first.");
    }

    const handoffNoPage = (message: string, details: Record<string, unknown>) => {
      ctx.repos.humanActions.open({ applicationId: app.id, type: "user_submit_required", message, details });
      ctx.repos.applications.updateStatus(app.id, "Action Required", { actionReason: message });
    };

    // LinkedIn, Naukri, Indeed: their terms forbid automated applying, so the agent does not open,
    // type into, or click through these sites. It prepares a kit and you apply in your own browser.
    if (flow.mode === "kit") {
      const answers = kitAnswers(profile, app);
      const attempt = ctx.repos.attempts.start(app.id);
      ctx.repos.attempts.finish(attempt, { outcome: "handed_off", formSnapshot: { kit: answers } });
      handoffNoPage(`Ready for you to apply on ${cap(app.platform)}. Open the job, attach the tailored resume and use the prepared answers.`, { url: app.jobUrl, resume: resumePath, answers });
      return { outcome: "kit_ready", fields: answers.map((f) => ({ label: f.label, required: false, kind: "text", decision: "fill" as const, source: f.source })), handoffs: [], screenshot: null };
    }

    ctx.repos.applications.updateStatus(app.id, "Applying");
    const attemptId = ctx.repos.attempts.start(app.id);
    const page = await ctx.services.browser.newPage(app.platform);
    const shot = async (tag: string) => {
      const rel = path.join("screenshots", `app-${app.id}-${attemptId}-${tag}.png`);
      const full = ctx.services.files.resolve(rel);
      await page.screenshot({ path: full, fullPage: true }).catch(() => undefined);
      return full;
    };
    const handoff = (type: Parameters<typeof ctx.repos.humanActions.open>[0]["type"], message: string, details?: Record<string, unknown>) => {
      ctx.repos.humanActions.open({ applicationId: app.id, type, message, details });
      ctx.repos.applications.updateStatus(app.id, "Action Required", { actionReason: message });
    };

    try {
      // 1-2. Open the listing and check it is still open.
      const resp = await page.goto(app.jobUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
      const blocker = await detectBlocker(page);
      if (blocker) {
        const s = await shot("blocked");
        ctx.repos.attempts.finish(attemptId, { outcome: "aborted", screenshotPath: s, error: `${blocker.type}: ${blocker.evidence}` });
        handoff(blocker.type, `${blocker.type === "captcha" ? "A CAPTCHA" : blocker.type === "mfa_required" ? "Two-factor verification" : "A login"} is shown on ${app.platform}. Please complete it in the agent's browser window, then retry.`, { url: page.url() });
        throw new HumanActionRequired(blocker.type, `Blocked by ${blocker.type}`);
      }
      const text = await pageText(page);
      if (isJobClosed(text, resp?.status() ?? null)) {
        ctx.repos.attempts.finish(attemptId, { outcome: "aborted", error: "job closed" });
        ctx.repos.applications.updateStatus(app.id, "Rejected", { actionReason: "Job is no longer accepting applications", error: "listing closed" });
        preparedSessions.delete(app.id);
        await page.close();
        return { outcome: "closed", fields: [], handoffs: [], screenshot: null };
      }

      // 3. Same company and title as what we scored?
      const id = verifyIdentity(text, app.jobTitle, app.companyName);
      if (!id.ok) {
        const s = await shot("mismatch");
        ctx.repos.attempts.finish(attemptId, { outcome: "aborted", screenshotPath: s, error: `identity mismatch: title ${id.titleFound}, company ${id.companyFound}` });
        handoff("automation_unsupported", `The page doesn't clearly show "${app.jobTitle}" at ${app.companyName}. Please check the listing.`, { url: page.url(), ...id });
        throw new HumanActionRequired("automation_unsupported", "Job page identity could not be verified");
      }

      // 4. Open the application form.
      await flow.openForm?.(page, app.applyUrl);
      await page.waitForLoadState("domcontentloaded");
      const blocker2 = await detectBlocker(page);
      if (blocker2) {
        const s = await shot("blocked");
        ctx.repos.attempts.finish(attemptId, { outcome: "aborted", screenshotPath: s, error: blocker2.type });
        handoff(blocker2.type, `The application form shows ${blocker2.type.replace("_", " ")}. Please complete it in the browser window.`, { url: page.url() });
        throw new HumanActionRequired(blocker2.type, "Blocked on form");
      }

      // 5. Read all fields.
      const fields = await readFormFields(page);
      if (!fields.some((f) => f.kind === "file") && fields.length < 3) {
        const s = await shot("noform");
        ctx.repos.attempts.finish(attemptId, { outcome: "aborted", screenshotPath: s, error: "application form not found" });
        handoff("automation_unsupported", "Couldn't find the application form on this page. Please apply manually; the tailored resume is ready.", { url: page.url(), resume: resumePath });
        throw new HumanActionRequired("automation_unsupported", "No form found");
      }

      // 6-8. Decide and fill.
      const reports: FieldReport[] = [];
      const handoffs: string[] = [];
      let legal = false;
      for (const f of fields) {
        const d = decideField(f, profile, app);
        const rep: FieldReport = { label: f.label, required: f.required, kind: f.kind, decision: d.action };
        if (d.action === "fill") {
          rep.source = d.source;
          rep.filled = await fillField(page, f, d.value).catch(() => false);
          if (!rep.filled && f.required) handoffs.push(`Could not set "${f.label}"`);
        } else if (d.action === "upload") {
          rep.source = d.source;
          rep.filled = await fillField(page, f, "", resumePath).catch(() => false);
          if (!rep.filled) handoffs.push(`Could not upload resume to "${f.label}"`);
        } else if (d.action === "handoff") {
          rep.reason = d.reason;
          handoffs.push(d.reason);
          if (d.type === "legal_declaration") legal = true;
        } else rep.reason = d.reason;
        reports.push(rep);
      }

      // 9. Validate: re-read, all required present, no visible errors.
      const after = await readFormFields(page);
      const missing = after.filter((f) => f.required && !f.value && !reports.find((r) => r.label === f.label && r.decision === "handoff")).map((f) => `Required field still empty: "${f.label}"`);
      const errors = await readValidationErrors(page);
      handoffs.push(...missing, ...errors.map((e) => `Form shows error: ${e}`));
      const screenshot = await shot("prepared");
      const snapshot = { fields: reports, errors };

      if (handoffs.length) {
        ctx.repos.attempts.finish(attemptId, { outcome: "prepared", formSnapshot: snapshot, screenshotPath: screenshot });
        handoff(legal ? "legal_declaration" : "unknown_question", `${handoffs.length} item(s) need you before this can be submitted. The form is filled as far as possible in the browser window.`, { items: handoffs, url: page.url() });
        preparedSessions.put({ applicationId: app.id, attemptId, page, fields: after, preparedAt: Date.now() });
        return { outcome: "needs_user", fields: reports, handoffs, screenshot };
      }

      ctx.repos.attempts.finish(attemptId, { outcome: "prepared", formSnapshot: snapshot, screenshotPath: screenshot });
      ctx.repos.applications.updateStatus(app.id, "Ready to Apply");
      preparedSessions.put({ applicationId: app.id, attemptId, page, fields: after, preparedAt: Date.now() });
      ctx.log("info", `#${app.id} prepared: ${reports.filter((r) => r.filled).length} fields filled`);
      return { outcome: "ready", fields: reports, handoffs: [], screenshot };
    } catch (e) {
      if (!(e instanceof HumanActionRequired)) {
        const s = await shot("error");
        ctx.repos.attempts.finish(attemptId, { outcome: "failed", screenshotPath: s, error: e instanceof Error ? e.message : String(e) });
        ctx.repos.applications.updateStatus(app.id, "Action Required", { actionReason: "Automation error while preparing the application", error: e instanceof Error ? e.message : String(e) });
        ctx.repos.humanActions.open({ applicationId: app.id, type: "automation_unsupported", message: "The agent hit an error while preparing this application. You can retry or apply manually." });
        await page.close().catch(() => undefined);
      }
      throw e;
    }
  }
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Verified answers to the questions these platforms commonly ask, for the user to copy. */
function kitAnswers(p: import("@/types/profile").CandidateProfile, app: import("@/types/domain").ApplicationRecord) {
  const pseudo = (label: string): FormField => ({ selector: "", kind: "text", name: null, label, required: false, options: [], value: null, visible: true });
  return ["Full name", "Email", "Phone", "Current city", "Total experience (years)", "Notice period", "Current CTC", "Willing to relocate", "LinkedIn profile", "GitHub", "Portfolio"]
    .map((label) => ({ label, d: decideField(pseudo(label), p, app) }))
    .filter((x): x is { label: string; d: Extract<FieldDecision, { action: "fill" }> } => x.d.action === "fill")
    .map((x) => ({ label: x.label, value: x.d.value, source: x.d.source }));
}
