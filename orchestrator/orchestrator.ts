import type { AgentServices } from "@/agents/base";
import { JobDiscoveryAgent } from "@/agents/discovery";
import { JobMatchingAgent } from "@/agents/matching";
import { ApplicationPreparationAgent } from "@/agents/preparation";
import { ResumeOptimizationAgent } from "@/agents/resumeOptimization";
import { ApplicationSubmissionAgent } from "@/agents/submission";
import { ApplicationTrackingAgent } from "@/agents/tracking";
import { ApplicationVerificationAgent } from "@/agents/verification";
import type { Command, Repositories } from "@/database/repositories/types";
import { preparedSessions } from "@/automation/sessions";
import { captureJobFromPage } from "@/automation/capture";
import { childLogger } from "@/utils/logger";
import { proposeProfileFromResume, ResumeService } from "@/services/resume/resumeService";
import { safeErrorMessage } from "@/utils/errors";

const log = childLogger("orchestrator");

export interface PipelineReport {
  discovered: number;
  scored: number;
  prepared: number;
  submitted: number;
  verified: number;
  handedOff: number;
  errors: string[];
}

/**
 * Coordinates the agents. Holds no business rules of its own beyond ordering: each agent enforces
 * its own policy, and the orchestrator only passes IDs along.
 */
export class JobApplicationOrchestrator {
  readonly discovery = new JobDiscoveryAgent();
  readonly matching = new JobMatchingAgent();
  readonly resume = new ResumeOptimizationAgent();
  readonly preparation = new ApplicationPreparationAgent();
  readonly submission = new ApplicationSubmissionAgent();
  readonly verification = new ApplicationVerificationAgent();
  readonly tracking = new ApplicationTrackingAgent();
  private busy = false;

  constructor(private repos: Repositories, private services: AgentServices) {}

  private deps(trigger: string, applicationId?: number) {
    return { repos: this.repos, services: this.services, trigger, applicationId };
  }

  /** Full run: discover → score → tailor → prepare → (gated) submit → verify. */
  async runPipeline(trigger: string, discoveryInput: import("@/agents/discovery").DiscoveryInput = {}): Promise<PipelineReport> {
    if (this.busy) throw new Error("A pipeline run is already in progress");
    this.busy = true;
    const report: PipelineReport = { discovered: 0, scored: 0, prepared: 0, submitted: 0, verified: 0, handedOff: 0, errors: [] };
    try {
      const d = await this.discovery.run(discoveryInput, this.deps(trigger));
      if (d.output) report.discovered = d.output.inserted.length;
      if (d.error) report.errors.push(d.error);

      const toScore = this.repos.applications.list({ statuses: ["Discovered", "Analyzing"], limit: 500 }).filter((a) => a.matchScore == null).map((a) => a.id);
      if (toScore.length) {
        const m = await this.matching.run({ applicationIds: toScore }, this.deps(trigger));
        report.scored = m.output?.results.length ?? 0;
        if (m.error) report.errors.push(m.error);
      }

      // Only "auto_apply" jobs flow on automatically; 70-79 wait for the user to approve.
      // Nothing is prepared or submitted on its own until the candidate has confirmed their profile.
      const confirmed = !!this.repos.profiles.get().confirmedByCandidateAt;
      if (!confirmed) log.info("profile not confirmed; skipping automatic applications");
      const queue = !confirmed ? [] : this.repos.applications.list({ statuses: ["Shortlisted", "Resume Prepared"], orderBy: "score", limit: 100 })
        .filter((a) => a.matchDecision === "auto_apply");
      for (const app of queue) {
        const r = await this.applyOne(app.id, trigger, false);
        report.prepared += r.prepared ? 1 : 0;
        report.submitted += r.submitted ? 1 : 0;
        report.verified += r.verified ? 1 : 0;
        report.handedOff += r.handedOff ? 1 : 0;
        if (r.error) report.errors.push(`#${app.id}: ${r.error}`);
        if (r.stop) break;
      }
      log.info(report, "pipeline finished");
      return report;
    } finally {
      this.busy = false;
    }
  }

  /** Take one application from tailoring through verification. */
  async applyOne(id: number, trigger: string, approvedByUser: boolean) {
    const out = { prepared: false, submitted: false, verified: false, handedOff: false, error: null as string | null, stop: false };
    const app = this.repos.applications.get(id);
    if (!app) return { ...out, error: "not found" };

    if (!app.customizedResumePath) {
      const r = await this.resume.run({ applicationId: id }, this.deps(trigger, id));
      if (!r.ok) {
        out.handedOff = !!r.humanAction;
        out.error = r.humanAction ? null : r.error ?? null;
        out.stop = r.humanAction?.actionType === "resume_missing";
        return out;
      }
    }

    if (!preparedSessions.get(id)) {
      const p = await this.preparation.run({ applicationId: id }, this.deps(trigger, id));
      if (!p.ok) { out.handedOff = !!p.humanAction; out.error = p.humanAction ? null : p.error ?? null; return out; }
      out.prepared = true;
      if (p.output!.outcome !== "ready") { out.handedOff = p.output!.outcome !== "closed"; return out; }
    }

    const s = await this.submission.run({ applicationId: id, approvedByUser }, this.deps(trigger, id));
    if (!s.ok || !s.output?.submitted) {
      out.error = s.error ?? null;
      out.handedOff = !!s.humanAction;
      // Daily limit hit: stop the whole queue.
      if (s.output?.blockedBy.some((b) => b.startsWith("daily limit"))) out.stop = true;
      // Not allowed to submit automatically: leave the form for the user, free the tab after 30 min.
      return out;
    }
    out.submitted = true;
    const v = await this.verification.run({ applicationId: id, mode: "page" }, this.deps(trigger, id));
    out.verified = v.output?.verified ?? false;
    return out;
  }

  /** Executes one dashboard command. */
  async handle(cmd: Command): Promise<string> {
    const id = typeof cmd.payload.applicationId === "number" ? cmd.payload.applicationId : null;
    const trigger = `command:${cmd.type}`;
    switch (cmd.type) {
      case "run_discovery":
        return JSON.stringify(await this.runPipeline(String(cmd.payload.trigger ?? trigger)));
      case "run_matching": {
        const ids = id ? [id] : this.repos.applications.list({ statuses: ["Discovered", "Action Required"], limit: 500 }).map((a) => a.id);
        const r = await this.matching.run({ applicationIds: ids }, this.deps(trigger));
        return r.ok ? `${r.output!.results.length} scored` : r.error ?? "failed";
      }
      case "prepare_application":
      case "submit_application": {
        if (!id) throw new Error("applicationId required");
        const r = await this.applyOne(id, trigger, cmd.type === "submit_application" && cmd.payload.approvedByUser === true);
        return JSON.stringify(r);
      }
      case "verify_application": {
        if (!id) throw new Error("applicationId required");
        const r = await this.verification.run({ applicationId: id, mode: "email" }, this.deps(trigger, id));
        return JSON.stringify(r.output ?? r.error);
      }
      case "check_email": {
        const r = await this.tracking.run({ mode: "emails" }, this.deps(trigger));
        for (const a of this.repos.applications.list({ statuses: ["Submission Unverified"], limit: 100 })) {
          await this.verification.run({ applicationId: a.id, mode: "email" }, this.deps(trigger, a.id));
        }
        return `${r.output?.changes.length ?? 0} status change(s)`;
      }
      case "daily_summary": {
        await this.handle({ ...cmd, type: "check_email" }).catch((e) => log.warn({ err: safeErrorMessage(e) }, "email check before summary failed"));
        const r = await this.tracking.run({ mode: "daily_summary" }, this.deps(trigger));
        return JSON.stringify(r.output?.summary ?? r.error);
      }
      case "capture_job": {
        // Reads the job page the user has open in the agent's "assist" browser window.
        const platform = String(cmd.payload.profile ?? "assist");
        const ctx = await this.services.browser.context(platform);
        const pages = ctx.pages();
        const page = pages[pages.length - 1];
        if (!page) throw new Error("No page is open in the assist browser");
        const job = await captureJobFromPage(page);
        if (!job) return "No job posting recognised on the open page";
        if (["linkedin", "naukri", "indeed"].includes(job.platform)) {
          return `Capture is disabled for ${job.platform}; paste the job description on the job's page in the dashboard instead.`;
        }
        const r = JobDiscoveryAgent.ingestManual(this.repos, job);
        if (r.inserted) await this.matching.run({ applicationIds: [r.id] }, this.deps(trigger));
        return r.inserted ? `Captured as #${r.id}` : `Already tracked as #${r.id}`;
      }
      case "open_login_session": {
        const profile = String(cmd.payload.profile ?? "assist");
        const url = String(cmd.payload.url ?? "about:blank");
        const page = await this.services.browser.newPage(profile);
        await page.goto(url).catch(() => undefined);
        return `Opened ${profile} browser. Log in or open the job page by hand.`;
      }
      case "parse_resume": {
        const versionId = Number(cmd.payload.versionId);
        const svc = new ResumeService(this.repos, this.services.files);
        const { content, issues } = await svc.structureOriginal(versionId, this.services.llm);
        const proposal = proposeProfileFromResume(this.repos.profiles.get(), content);
        this.repos.profiles.save(proposal);
        this.repos.humanActions.open({ applicationId: null, type: "uncertain_profile_data", message: "Review the profile built from your resume and confirm it on the Profile page.", details: { droppedItems: issues.length } });
        return `Profile proposal saved; ${issues.length} ungrounded item(s) dropped`;
      }
      case "clear_browser_session": {
        const profile = String(cmd.payload.profile ?? "");
        await this.services.browser.clearSession(profile);
        this.repos.audit.record("user", "browser.clear_session", profile);
        return `Cleared ${profile}`;
      }
      default:
        throw new Error(`Unknown command ${cmd.type}`);
    }
  }
}
