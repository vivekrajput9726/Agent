import type { Page } from "playwright";
import { BaseAgent, type AgentContext } from "./base";
import { readValidationErrors } from "@/automation/forms";
import { pageText } from "@/automation/pageChecks";
import { preparedSessions } from "@/automation/sessions";
import { FLOWS } from "@/automation/platformFlows";
import type { MailMessage } from "@/integrations/email/types";
import { normalizeText } from "@/utils/text";
import { NO_RETRY } from "@/utils/retry";

export interface VerificationInput {
  applicationId: number;
  /** "page": right after submit, using the open tab. "email": later, from confirmation emails. */
  mode: "page" | "email";
}
export interface VerificationOutput {
  verified: boolean;
  method: string | null;
  referenceId: string | null;
  evidence: string | null;
  status: "Applied" | "Submission Unverified" | "Action Required" | "unchanged";
}

const R = ["applications", "attempts", "humanActions"] as const;
const S = ["email"] as const;
type Ctx = AgentContext<(typeof R)[number], (typeof S)[number]>;

const CONFIRM_TEXT = /thank(s| you) for (applying|your application|your interest)|application (has been |was )?(submitted|received|sent)|we('|’)?ve received your application|your application (is|has been) (submitted|on its way|received)|successfully (applied|submitted)/i;
const CONFIRM_URL = /\/(confirmation|thank[-_]?you|thanks|success|submitted)(\/|$|\?)|[?&](submitted|success)=/i;
const REF = /(?:application|reference|confirmation|candidate)\s*(?:id|no\.?|number|#|ref(?:erence)?)\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]{3,30})/i;

export function analyzeConfirmationPage(url: string, text: string, errors: string[], submitStillVisible: boolean) {
  const t = text.slice(0, 20000);
  const textMatch = t.match(CONFIRM_TEXT)?.[0] ?? null;
  const urlMatch = CONFIRM_URL.test(url);
  const ref = t.match(REF)?.[1] ?? null;
  if (errors.length && submitStillVisible) return { verified: false, failed: true, method: null, ref: null, evidence: `Form errors: ${errors.slice(0, 3).join("; ")}` };
  if (textMatch || urlMatch || ref) {
    const methods = [textMatch && "confirmation_message", urlMatch && "confirmation_page", ref && "reference_number"].filter(Boolean).join("+");
    return { verified: true, failed: false, method: methods, ref, evidence: textMatch ?? url };
  }
  return { verified: false, failed: false, method: null, ref: null, evidence: submitStillVisible ? "Submit button still visible, no confirmation" : "No confirmation text or page" };
}

export function matchConfirmationEmail(msgs: MailMessage[], company: string, title: string, since: string): MailMessage | null {
  const c = normalizeText(company);
  const words = c.split(" ").filter((w) => w.length > 2);
  return msgs.find((m) => {
    if (m.date < since) return false;
    const body = normalizeText(`${m.from} ${m.subject} ${(m.text ?? m.html ?? "").slice(0, 5000)}`);
    const companyHit = body.includes(c) || (words.length > 0 && words.every((w) => body.includes(w)));
    const confirm = CONFIRM_TEXT.test(`${m.subject} ${m.text ?? m.html ?? ""}`);
    const titleHit = normalizeText(title).split(" ").filter((w) => w.length > 3).some((w) => body.includes(w));
    return companyHit && confirm && titleHit;
  }) ?? null;
}

/**
 * Never treats a click as success. On failure it marks "Submission Unverified" and does not retry:
 * a blind retry could create a duplicate application.
 */
export class ApplicationVerificationAgent extends BaseAgent<VerificationInput, VerificationOutput, (typeof R)[number], (typeof S)[number]> {
  readonly name = "ApplicationVerificationAgent";
  readonly description = "Confirms a submission from the confirmation page, reference number or confirmation email.";
  readonly permissions = { repos: R, services: S };
  override readonly retryPolicy = NO_RETRY;

  protected async execute(input: VerificationInput, ctx: Ctx): Promise<VerificationOutput> {
    const app = ctx.repos.applications.get(input.applicationId);
    if (!app) throw new Error("application not found");

    if (input.mode === "page") {
      const session = preparedSessions.get(app.id);
      if (!session) {
        ctx.repos.applications.markSubmitted(app.id, { confirmation: null, referenceId: null, method: null, verified: false });
        ctx.repos.applications.appendError(app.id, "Verification: browser tab was gone after submit");
        return { verified: false, method: null, referenceId: null, evidence: null, status: "Submission Unverified" };
      }
      const page: Page = session.page;
      await page.waitForLoadState("domcontentloaded").catch(() => undefined);
      const text = await pageText(page);
      const errors = await readValidationErrors(page).catch(() => []);
      const sel = FLOWS[app.platform].submitSelector ?? 'button[type="submit"]';
      const submitVisible = await page.locator(sel).first().isVisible().catch(() => false);
      const r = analyzeConfirmationPage(page.url(), text, errors, submitVisible);
      const shot = session.page.url();
      preparedSessions.delete(app.id);

      if (r.verified) {
        ctx.repos.applications.markSubmitted(app.id, { confirmation: r.evidence, referenceId: r.ref, method: r.method, verified: true });
        ctx.repos.attempts.finish(session.attemptId, { outcome: "verified", submitClicked: true });
        await page.close().catch(() => undefined);
        return { verified: true, method: r.method, referenceId: r.ref, evidence: r.evidence, status: "Applied" };
      }
      if (r.failed) {
        // Form rejected the submission (validation errors). Nothing was sent; the user fixes it.
        ctx.repos.attempts.finish(session.attemptId, { outcome: "failed", submitClicked: true, error: r.evidence });
        ctx.repos.applications.updateStatus(app.id, "Action Required", { actionReason: "The form showed errors after Submit", error: r.evidence ?? undefined });
        ctx.repos.humanActions.open({ applicationId: app.id, type: "verification_failed", message: `The form showed errors after Submit: ${r.evidence}. Please fix and submit in the browser window. The agent won't click Submit again.`, details: { url: shot } });
        return { verified: false, method: null, referenceId: null, evidence: r.evidence, status: "Action Required" };
      }
      ctx.repos.applications.markSubmitted(app.id, { confirmation: null, referenceId: null, method: null, verified: false });
      ctx.repos.applications.appendError(app.id, `Verification: ${r.evidence}`);
      ctx.repos.humanActions.open({ applicationId: app.id, type: "verification_failed", message: `Submitted, but no confirmation was shown (${r.evidence}). The agent will look for a confirmation email; please check the browser window.`, details: { url: shot } });
      ctx.repos.attempts.finish(session.attemptId, { outcome: "unverified", submitClicked: true });
      return { verified: false, method: null, referenceId: null, evidence: r.evidence, status: "Submission Unverified" };
    }

    // Email mode: upgrade "Submission Unverified" (or confirm "Applied") from a confirmation email.
    const mailbox = ctx.services.email;
    if (!mailbox) return { verified: false, method: null, referenceId: null, evidence: "no mailbox configured", status: "unchanged" };
    const since = app.applicationDate ?? app.lastUpdated;
    const msgs = await mailbox.fetchSince(new Date(new Date(since).getTime() - 3600_000), []);
    const hit = matchConfirmationEmail(msgs, app.companyName, app.jobTitle, since);
    if (!hit) return { verified: false, method: null, referenceId: null, evidence: null, status: "unchanged" };
    const ref = `${hit.subject} ${hit.text ?? ""}`.match(REF)?.[1] ?? app.applicationReferenceId;
    ctx.repos.applications.markSubmitted(app.id, { confirmation: `Email: "${hit.subject}" (${hit.date})`, referenceId: ref ?? null, method: "confirmation_email", verified: true });
    for (const a of ctx.repos.humanActions.openForApplication(app.id)) if (a.type === "verification_failed") ctx.repos.humanActions.resolve(a.id);
    return { verified: true, method: "confirmation_email", referenceId: ref ?? null, evidence: hit.subject, status: "Applied" };
  }
}
