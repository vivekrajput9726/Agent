import { BaseAgent, type AgentContext } from "./base";
import { detectBlocker } from "@/automation/blockers";
import { readFormFields } from "@/automation/forms";
import { FLOWS } from "@/automation/platformFlows";
import { preparedSessions } from "@/automation/sessions";
import { salaryFloorFor } from "@/types/profile";
import { HumanActionRequired } from "@/utils/errors";
import { NO_RETRY } from "@/utils/retry";

export interface SubmissionInput {
  applicationId: number;
  /** True when the user pressed "Submit" for this application in the dashboard. */
  approvedByUser?: boolean;
}
export interface SubmissionOutput {
  submitted: boolean;
  blockedBy: string[];
  attemptId: number | null;
}

const R = ["applications", "attempts", "settings", "humanActions", "profiles", "audit"] as const;
const S = ["browser"] as const;
type Ctx = AgentContext<(typeof R)[number], (typeof S)[number]>;

/** Start of "today" in India, as an ISO timestamp, for the daily limit. */
export function startOfTodayIST(now = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 3600_000);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - 5.5 * 3600_000).toISOString();
}

/**
 * The only code path that clicks a Submit button. Every gate below must pass; any failure leaves the
 * filled form open for the user and records why. Never retried automatically.
 */
export class ApplicationSubmissionAgent extends BaseAgent<SubmissionInput, SubmissionOutput, (typeof R)[number], (typeof S)[number]> {
  readonly name = "ApplicationSubmissionAgent";
  readonly description = "Applies the submission policy, duplicate and daily-limit checks, then clicks Submit where permitted.";
  readonly permissions = { repos: R, services: S };
  override readonly retryPolicy = NO_RETRY;

  /** Pure policy check, exported for tests and the dashboard ("why wasn't this submitted?"). */
  static gates(input: SubmissionInput, ctx: Pick<Ctx, "repos">): string[] {
    const app = ctx.repos.applications.get(input.applicationId);
    if (!app) return ["application not found"];
    const settings = ctx.repos.settings.get();
    const profile = ctx.repos.profiles.get();
    const flow = FLOWS[app.platform];
    const blocked: string[] = [];

    if (!profile.confirmedByCandidateAt) blocked.push("your profile is not confirmed yet; review it under Candidate Profile");
    if (flow.submitMode !== "auto_allowed") blocked.push(`${app.platform} does not permit automated submission; you submit it yourself`);
    if (!input.approvedByUser) {
      if (!settings.applications.autonomousSubmission) blocked.push("autonomous submission is turned off in Settings");
      const ps = settings.platforms[app.platform as keyof typeof settings.platforms];
      if (!ps?.autoSubmit) blocked.push(`auto-submit is off for ${app.platform}`);
      if (app.matchDecision !== "auto_apply") blocked.push(`match decision is "${app.matchDecision ?? "none"}", not auto-apply`);
      if ((app.matchScore ?? 0) < settings.matching.autoApplyMinScore) blocked.push(`score ${app.matchScore} is below ${settings.matching.autoApplyMinScore}`);
    }
    if (app.status !== "Ready to Apply") blocked.push(`status is "${app.status}", not Ready to Apply`);
    if (ctx.repos.humanActions.openForApplication(app.id).length) blocked.push("there are open items that need you");
    if (ctx.repos.attempts.hasSubmitClick(app.id)) blocked.push("Submit was already clicked for this application once; not clicking again");
    if (ctx.repos.applications.hasSubmittedSimilar(app.candidateId, app.companyName, app.jobTitle, app.id)) blocked.push("an application for the same company and title was already submitted");
    const floor = salaryFloorFor(profile, app.location, app.workMode);
    if (app.salary.disclosed && app.salary.maxLpa != null && floor.minLpa != null && app.salary.maxLpa < floor.minLpa) blocked.push("disclosed salary is below your minimum");
    const today = ctx.repos.applications.countSubmittedSince(startOfTodayIST());
    if (today >= settings.applications.dailyLimit) blocked.push(`daily limit of ${settings.applications.dailyLimit} reached`);
    if (!app.customizedResumePath) blocked.push("no tailored resume linked");
    return blocked;
  }

  protected async execute(input: SubmissionInput, ctx: Ctx): Promise<SubmissionOutput> {
    const app = ctx.repos.applications.get(input.applicationId);
    if (!app) throw new Error("application not found");
    const blocked = ApplicationSubmissionAgent.gates(input, ctx);
    const session = preparedSessions.get(app.id);
    if (!session) blocked.push("the prepared form is no longer open; prepare the application again");
    if (blocked.length) {
      ctx.log("info", `#${app.id} not submitted: ${blocked.join("; ")}`);
      if (FLOWS[app.platform].submitMode === "auto_allowed" && !input.approvedByUser && blocked.every((b) => /turned off|auto-submit is off|not auto-apply|below \d+$/.test(b))) {
        // Policy says "ask first": leave it ready for one-click approval.
        ctx.repos.applications.updateStatus(app.id, "Ready to Apply", { actionReason: "Waiting for your approval to submit" });
      }
      return { submitted: false, blockedBy: blocked, attemptId: null };
    }

    const { page, attemptId } = session!;
    // Re-validate the live form right before clicking.
    const fields = await readFormFields(page);
    const empty = fields.filter((f) => f.required && !f.value);
    if (empty.length) {
      ctx.repos.humanActions.open({ applicationId: app.id, type: "unknown_question", message: `Required fields are empty: ${empty.map((f) => f.label).join(", ")}` });
      ctx.repos.applications.updateStatus(app.id, "Action Required", { actionReason: "Required fields are empty" });
      throw new HumanActionRequired("unknown_question", "Required fields empty at submit time");
    }
    const blocker = await detectBlocker(page);
    if (blocker) {
      ctx.repos.humanActions.open({ applicationId: app.id, type: blocker.type, message: `${blocker.type.replace("_", " ")} appeared before submitting. Please complete it, then submit in the browser window.`, details: { url: page.url() } });
      ctx.repos.applications.updateStatus(app.id, "Action Required", { actionReason: `${blocker.type} before submit` });
      throw new HumanActionRequired(blocker.type, "Blocker before submit");
    }

    const submit = page.locator(FLOWS[app.platform].submitSelector ?? 'button[type="submit"]').first();
    if (!(await submit.isVisible().catch(() => false))) {
      ctx.repos.humanActions.open({ applicationId: app.id, type: "automation_unsupported", message: "Couldn't find the Submit button. The form is filled; please submit it yourself." });
      ctx.repos.applications.updateStatus(app.id, "Action Required", { actionReason: "Submit button not found" });
      throw new HumanActionRequired("automation_unsupported", "Submit button not found");
    }

    ctx.repos.applications.updateStatus(app.id, "Applying");
    // Record the click BEFORE clicking, so a crash right after can never lead to a second submission.
    ctx.repos.attempts.finish(attemptId, { outcome: "submitting", submitClicked: true });
    ctx.repos.audit.record(this.name, "application.submit_click", `application:${app.id}`, { approvedByUser: !!input.approvedByUser, url: page.url() });
    await Promise.all([
      page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined),
      submit.click(),
    ]);
    await page.waitForTimeout(1500);
    ctx.repos.attempts.finish(attemptId, { outcome: "submitted", submitClicked: true });
    ctx.log("info", `#${app.id} submit clicked; handing to verification`);
    return { submitted: true, blockedBy: [], attemptId };
  }
}
