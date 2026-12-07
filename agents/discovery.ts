import { BaseAgent, type AgentContext } from "./base";
import { ashbySource } from "@/integrations/platforms/ashby";
import { greenhouseSource } from "@/integrations/platforms/greenhouse";
import { leverSource } from "@/integrations/platforms/lever";
import { indeedEmailSource, linkedinEmailSource, naukriEmailSource } from "@/integrations/platforms/emailAlerts";
import type { ApiDiscoverySource, EmailAlertSource } from "@/integrations/platforms/types";
import { preFilter } from "@/services/discovery/filters";
import type { DiscoveredJob } from "@/types/domain";
import { DiscoveredJobSchema } from "@/types/domain";
import { NO_RETRY } from "@/utils/retry";
import { safeErrorMessage } from "@/utils/errors";

export interface DiscoveryInput {
  /** Look back this many hours in the mailbox. */
  emailLookbackHours?: number;
  /** Inject sources for tests. */
  apiSources?: ApiDiscoverySource[];
  emailSources?: EmailAlertSource[];
  fetchImpl?: typeof fetch;
}

export interface DiscoveryOutput {
  fetched: number;
  inserted: number[];
  duplicates: number;
  filteredOut: Array<{ title: string; company: string; reason: string }>;
  errors: string[];
}

const R = ["applications", "settings", "profiles", "emails"] as const;
const S = ["email"] as const;

export class JobDiscoveryAgent extends BaseAgent<DiscoveryInput, DiscoveryOutput, (typeof R)[number], (typeof S)[number]> {
  readonly name = "JobDiscoveryAgent";
  readonly description = "Collects new jobs from enabled sources, filters, de-duplicates and stores them.";
  readonly permissions = { repos: R, services: S };
  // Each source already retries its own HTTP calls; don't re-run the whole sweep.
  override readonly retryPolicy = NO_RETRY;

  protected async execute(input: DiscoveryInput, ctx: AgentContext<(typeof R)[number], (typeof S)[number]>): Promise<DiscoveryOutput> {
    const settings = ctx.repos.settings.get();
    const profile = ctx.repos.profiles.get();
    const out: DiscoveryOutput = { fetched: 0, inserted: [], duplicates: 0, filteredOut: [], errors: [] };

    const collected: DiscoveredJob[] = [];

    // 1. Public ATS APIs
    const apiSources = input.apiSources ?? [greenhouseSource, leverSource, ashbySource];
    for (const src of apiSources) {
      const p = src.info.platform as "greenhouse" | "lever" | "ashby";
      if (!settings.platforms[p]?.enabled) continue;
      const boards = settings.atsBoards[p] ?? [];
      if (!boards.length) continue;
      ctx.log("info", `Fetching ${boards.length} ${src.info.label} board(s)`);
      const res = await src.discover(boards, input.fetchImpl);
      collected.push(...res.jobs);
      out.errors.push(...res.errors);
    }

    // 2. Job-alert emails (LinkedIn, Naukri, Indeed)
    const emailSources = (input.emailSources ?? [linkedinEmailSource, naukriEmailSource, indeedEmailSource])
      .filter((s) => settings.platforms[s.info.platform as "linkedin" | "naukri" | "indeed"]?.enabled);
    if (emailSources.length) {
      const mailbox = ctx.services.email;
      if (!mailbox) {
        ctx.log("info", "No mailbox configured; skipping LinkedIn/Naukri/Indeed alert emails.");
      } else {
        const since = new Date(Date.now() - (input.emailLookbackHours ?? 72) * 3600_000);
        try {
          const messages = await mailbox.fetchSince(since, emailSources.flatMap((s) => s.senderDomains));
          for (const m of messages) {
            if (ctx.repos.emails.isProcessed(m.messageId)) continue;
            const src = emailSources.find((s) => s.senderDomains.some((d) => m.from.toLowerCase().includes(d)));
            if (!src) continue;
            const jobs = src.parse(m);
            collected.push(...jobs);
            ctx.repos.emails.markProcessed(m.messageId, src.info.platform);
            ctx.log("debug", `Parsed ${jobs.length} job(s) from ${src.info.label} email "${m.subject}"`);
          }
        } catch (e) {
          out.errors.push(`email: ${safeErrorMessage(e)}`);
        }
      }
    }

    out.fetched = collected.length;
    for (const raw of collected) {
      const parsed = DiscoveredJobSchema.safeParse(raw);
      if (!parsed.success) {
        out.errors.push(`invalid job from ${raw.source}: ${parsed.error.issues[0]?.message}`);
        continue;
      }
      const job = parsed.data;
      const f = preFilter(job, profile, settings.matching.maxExperienceGapYears);
      if (!f.keep) {
        out.filteredOut.push({ title: job.title, company: job.companyName, reason: f.reason! });
        continue;
      }
      const r = ctx.repos.applications.insertDiscovered(profile.id, job);
      if (r.inserted) out.inserted.push(r.id);
      else out.duplicates++;
    }
    for (const e of out.errors) ctx.log("warn", e);
    ctx.log("info", `Discovery: ${out.fetched} fetched, ${out.inserted.length} new, ${out.duplicates} duplicates, ${out.filteredOut.length} filtered out`);
    return out;
  }

  protected override summarize(o: DiscoveryOutput): string {
    return `${o.inserted.length} new jobs (${o.fetched} fetched, ${o.duplicates} duplicates, ${o.filteredOut.length} filtered, ${o.errors.length} errors)`;
  }

  /** Store a job the user captured or pasted. Bypasses the title pre-filter: the user chose it. */
  static ingestManual(repos: Pick<import("@/database").Repositories, "applications" | "profiles">, job: DiscoveredJob) {
    const parsed = DiscoveredJobSchema.parse(job);
    return repos.applications.insertDiscovered(repos.profiles.get().id, parsed);
  }
}
