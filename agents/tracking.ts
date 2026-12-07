import { BaseAgent, type AgentContext } from "./base";
import type { MailMessage } from "@/integrations/email/types";
import type { ApplicationRecord, ApplicationStatus } from "@/types/domain";
import { normalizeText } from "@/utils/text";
import { startOfTodayIST } from "./submission";

export interface TrackingInput { mode: "emails" | "daily_summary"; lookbackHours?: number }
export interface StatusChange { applicationId: number; from: ApplicationStatus; to: ApplicationStatus; evidence: string }
export interface DailySummary {
  date: string;
  discovered: number;
  matched: number;
  submitted: number;
  verified: number;
  needsAssistance: number;
  failed: number;
  newInterviews: number;
  offers: number;
  topMatches: Array<{ id: number; title: string; company: string; score: number | null; status: string }>;
}
export interface TrackingOutput { changes: StatusChange[]; summary?: DailySummary }

const R = ["applications", "humanActions", "notifications", "agentLogs"] as const;
const S = ["email", "notifier"] as const;
type Ctx = AgentContext<(typeof R)[number], (typeof S)[number]>;

const SIGNALS: Array<{ to: ApplicationStatus; re: RegExp }> = [
  { to: "Offer Received", re: /\b(offer letter|pleased to (extend|offer)|job offer|offer of employment)\b/i },
  { to: "Interview Scheduled", re: /\b(interview|schedule (a|an|your) (call|chat|conversation)|technical round|coding (round|assessment)|take-?home (assignment|test)|share your availability|next round)\b/i },
  { to: "Rejected", re: /\b(unfortunately|not (to )?(be )?moving forward|decided to (proceed|move forward) with other|regret to inform|position has been filled|not selected)\b/i },
];

const ACTIVE: ApplicationStatus[] = ["Applied", "Submission Unverified", "Interview Scheduled"];

export function classifyEmail(m: MailMessage, apps: ApplicationRecord[]): { app: ApplicationRecord; to: ApplicationStatus } | null {
  const body = `${m.subject}\n${(m.text ?? m.html?.replace(/<[^>]+>/g, " ") ?? "").slice(0, 8000)}`;
  const norm = normalizeText(`${m.from} ${body}`);
  const candidates = apps.filter((a) => {
    const c = normalizeText(a.companyName);
    return c.length > 1 && (norm.includes(c) || c.split(" ").filter((w) => w.length > 3).every((w) => norm.includes(w)));
  });
  if (candidates.length !== 1) return null; // ambiguous or unrelated: never guess
  for (const s of SIGNALS) if (s.re.test(body)) return { app: candidates[0], to: s.to };
  return null;
}

export class ApplicationTrackingAgent extends BaseAgent<TrackingInput, TrackingOutput, (typeof R)[number], (typeof S)[number]> {
  readonly name = "ApplicationTrackingAgent";
  readonly description = "Reads recruiter emails to update application status (interview, offer, rejection) and produces the daily summary.";
  readonly permissions = { repos: R, services: S };

  protected async execute(input: TrackingInput, ctx: Ctx): Promise<TrackingOutput> {
    if (input.mode === "daily_summary") {
      const summary = this.buildSummary(ctx);
      await ctx.services.notifier.notify("daily_summary", `Job search summary for ${summary.date}`, formatSummary(summary), { email: true });
      return { changes: [], summary };
    }
    const changes: StatusChange[] = [];
    const mailbox = ctx.services.email;
    if (!mailbox) return { changes };
    const apps = ctx.repos.applications.list({ statuses: ACTIVE, limit: 1000 });
    if (!apps.length) return { changes };
    const msgs = await mailbox.fetchSince(new Date(Date.now() - (input.lookbackHours ?? 72) * 3600_000), []);
    for (const m of msgs.sort((a, b) => a.date.localeCompare(b.date))) {
      const hit = classifyEmail(m, apps);
      if (!hit || hit.app.status === hit.to) continue;
      // Only move forward (or to Rejected); never downgrade an offer to an interview.
      const order: ApplicationStatus[] = ["Submission Unverified", "Applied", "Interview Scheduled", "Offer Received"];
      if (hit.to !== "Rejected" && order.indexOf(hit.to) <= order.indexOf(hit.app.status)) continue;
      ctx.repos.applications.updateStatus(hit.app.id, hit.to, { actionReason: `From email: "${m.subject}"` });
      changes.push({ applicationId: hit.app.id, from: hit.app.status, to: hit.to, evidence: m.subject });
      hit.app.status = hit.to;
      await ctx.services.notifier.notify("status_change", `${hit.app.companyName}: ${hit.to}`, `${hit.app.jobTitle} at ${hit.app.companyName} moved to ${hit.to} based on the email "${m.subject}".`, { email: hit.to !== "Rejected" });
    }
    return { changes };
  }

  private buildSummary(ctx: Ctx): DailySummary {
    const since = startOfTodayIST();
    const a = ctx.repos.applications;
    const todays = a.list({ discoveredSince: since, limit: 2000 });
    const submittedToday = a.list({ statuses: ["Applied", "Submission Unverified"], limit: 2000 }).filter((x) => (x.applicationDate ?? "") >= since);
    const changedToday = (s: ApplicationStatus) => a.list({ statuses: [s], limit: 2000 }).filter((x) => x.lastUpdated >= since).length;
    const failedRuns = ctx.repos.agentLogs.recentRuns(500).filter((r) => r.startedAt >= since && r.status === "failed").length;
    return {
      date: new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }),
      discovered: todays.length,
      matched: todays.filter((x) => (x.matchScore ?? 0) >= 70).length,
      submitted: submittedToday.length,
      verified: submittedToday.filter((x) => x.status === "Applied").length,
      needsAssistance: ctx.repos.humanActions.list("open").length,
      failed: failedRuns + submittedToday.filter((x) => x.status === "Submission Unverified").length,
      newInterviews: changedToday("Interview Scheduled"),
      offers: changedToday("Offer Received"),
      topMatches: todays.filter((x) => x.matchScore != null).sort((x, y) => (y.matchScore ?? 0) - (x.matchScore ?? 0)).slice(0, 5)
        .map((x) => ({ id: x.id, title: x.jobTitle, company: x.companyName, score: x.matchScore, status: x.status })),
    };
  }
}

export function formatSummary(s: DailySummary): string {
  return [
    `Jobs discovered: ${s.discovered}`,
    `Matching your profile (70+): ${s.matched}`,
    `Applications submitted: ${s.submitted} (${s.verified} verified)`,
    `Need your help: ${s.needsAssistance}`,
    `Failed or unverified: ${s.failed}`,
    `New interviews: ${s.newInterviews}`,
    s.offers ? `Offers: ${s.offers}` : null,
    s.topMatches.length ? `\nTop matches today:\n${s.topMatches.map((t) => `• ${t.score} - ${t.title} at ${t.company} (${t.status})`).join("\n")}` : null,
  ].filter(Boolean).join("\n");
}
