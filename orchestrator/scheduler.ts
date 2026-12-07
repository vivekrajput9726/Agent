import cron, { type ScheduledTask } from "node-cron";
import type { SettingsRepository, CommandRepository } from "@/database/repositories/types";
import { childLogger } from "@/utils/logger";

const log = childLogger("scheduler");

/**
 * Turns the configurable schedule in Settings into queued commands. Reloads itself when the
 * settings change, so edits in the dashboard apply without restarting the worker.
 */
export class Scheduler {
  private tasks: ScheduledTask[] = [];
  private signature = "";

  constructor(private settings: SettingsRepository, private commands: CommandRepository) {}

  /** Call periodically; re-registers jobs only if the schedule changed. */
  sync(): void {
    const s = this.settings.get().schedule;
    const sig = JSON.stringify(s);
    if (sig === this.signature) return;
    this.stop();
    this.signature = sig;
    for (const expr of s.discoveryCrons) {
      if (!cron.validate(expr)) {
        log.warn({ expr }, "invalid discovery cron, skipped");
        continue;
      }
      this.tasks.push(cron.schedule(expr, () => {
        this.commands.enqueue("run_discovery", { trigger: `schedule:${expr}` });
      }, { timezone: s.timezone }));
    }
    if (cron.validate(s.dailySummaryCron)) {
      this.tasks.push(cron.schedule(s.dailySummaryCron, () => {
        this.commands.enqueue("daily_summary", {});
      }, { timezone: s.timezone }));
    }
    log.info({ discovery: s.discoveryCrons, summary: s.dailySummaryCron, tz: s.timezone }, "schedule loaded");
  }

  stop(): void {
    for (const t of this.tasks) t.stop();
    this.tasks = [];
  }
}
