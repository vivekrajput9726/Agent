/**
 * Background worker: schedule + command queue + agents. Run with `npm run worker`.
 * The dashboard never runs agents itself; it enqueues commands that this process executes.
 */
import { getEnv } from "@/config/env";
import { getDb } from "@/database/db";
import { getRepositories } from "@/database";
import { JobApplicationOrchestrator } from "@/orchestrator/orchestrator";
import { Scheduler } from "@/orchestrator/scheduler";
import { buildServices } from "@/orchestrator/services";
import { childLogger } from "@/utils/logger";
import { safeErrorMessage } from "@/utils/errors";
import { sleep } from "@/utils/retry";

const log = childLogger("worker");

async function main() {
  const env = getEnv();
  if (env.NODE_ENV === "production" && !env.SESSION_ENCRYPTION_KEY) throw new Error("SESSION_ENCRYPTION_KEY is required in production");
  const repos = getRepositories();
  const db = getDb();
  // Anything left "running" from a previous crash is marked failed, never resumed blindly.
  db.prepare("UPDATE agent_runs SET status = 'failed', error = 'worker restarted', finished_at = ? WHERE status = 'running'").run(new Date().toISOString());
  db.prepare("UPDATE commands SET status = 'failed', result = 'worker restarted', finished_at = ? WHERE status = 'running'").run(new Date().toISOString());
  db.prepare("UPDATE applications SET status = 'Action Required', action_reason = 'Worker restarted during application; please check' WHERE status = 'Applying'").run();

  const services = buildServices(repos);
  const orchestrator = new JobApplicationOrchestrator(repos, services);
  const scheduler = new Scheduler(repos.settings, repos.commands);
  scheduler.sync();
  log.info({ claude: services.llm.enabled, mailbox: !!services.email }, "worker started");

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    log.info("shutting down");
    scheduler.stop();
    await services.browser.closeAll();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  let lastSync = Date.now();
  while (!stopping) {
    if (Date.now() - lastSync > 60_000) { scheduler.sync(); lastSync = Date.now(); }
    const cmd = repos.commands.claimNext();
    if (!cmd) { await sleep(2000); continue; }
    log.info({ id: cmd.id, type: cmd.type }, "command");
    try {
      const result = await orchestrator.handle(cmd);
      repos.commands.finish(cmd.id, "done", result.slice(0, 4000));
    } catch (e) {
      const msg = safeErrorMessage(e);
      log.error({ id: cmd.id, err: msg }, "command failed");
      repos.commands.finish(cmd.id, "failed", msg);
    }
  }
}

main().catch((e) => {
  log.fatal({ err: safeErrorMessage(e) }, "worker crashed");
  process.exit(1);
});
