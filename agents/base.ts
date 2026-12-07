import type { Repositories } from "@/database/repositories/types";
import type { LLMClient } from "@/integrations/claude/client";
import { AgentError, HumanActionRequired, safeErrorMessage } from "@/utils/errors";
import { childLogger } from "@/utils/logger";
import { DEFAULT_RETRY, withRetry, type RetryPolicy } from "@/utils/retry";

/**
 * Least-privilege permissions. Each agent declares the repositories and services it needs, and only
 * those are placed on its context. Anything not declared is simply not reachable from the agent.
 */
export type RepoName = keyof Repositories;
export type ServiceName = "llm" | "browser" | "files" | "email" | "notifier";

export interface AgentPermissions<R extends RepoName, S extends ServiceName> {
  repos: readonly R[];
  services: readonly S[];
}

export interface AgentServices {
  llm: LLMClient;
  browser: import("@/automation/browser").BrowserManager;
  files: import("@/services/files").FileStore;
  email: import("@/integrations/email/types").MailboxReader | null;
  notifier: import("@/services/notifier").Notifier;
}

export type AgentContext<R extends RepoName, S extends ServiceName> = {
  repos: Pick<Repositories, R | "agentLogs">;
  services: Pick<AgentServices, S>;
  runId: number;
  trigger: string;
  log: (level: "debug" | "info" | "warn" | "error", message: string, data?: unknown) => void;
};

export interface AgentRunResult<O> {
  ok: boolean;
  output?: O;
  error?: string;
  humanAction?: HumanActionRequired;
}

export abstract class BaseAgent<I, O, R extends RepoName, S extends ServiceName> {
  abstract readonly name: string;
  abstract readonly description: string;
  abstract readonly permissions: AgentPermissions<R, S>;
  readonly retryPolicy: RetryPolicy = DEFAULT_RETRY;

  protected abstract execute(input: I, ctx: AgentContext<R, S>): Promise<O>;

  /** Optional summary for the run record. */
  protected summarize(output: O): string | null {
    void output;
    return null;
  }

  /**
   * Runs the agent with logging, a run record, retries for transient errors, and conversion of
   * HumanActionRequired into a non-retried result.
   */
  async run(input: I, deps: { repos: Repositories; services: Partial<AgentServices>; trigger: string; applicationId?: number | null }): Promise<AgentRunResult<O>> {
    const plog = childLogger(this.name);
    const runId = deps.repos.agentLogs.startRun(this.name, deps.trigger, deps.applicationId ?? null);
    const ctx = this.buildContext(deps, runId, plog);
    try {
      const output = await withRetry(() => this.execute(input, ctx), this.retryPolicy, (err, attempt, delay) =>
        ctx.log("warn", `Attempt ${attempt} failed, retrying in ${Math.round(delay)}ms: ${safeErrorMessage(err)}`),
      );
      deps.repos.agentLogs.finishRun(runId, "succeeded", this.summarize(output));
      return { ok: true, output };
    } catch (err) {
      const msg = safeErrorMessage(err);
      if (err instanceof HumanActionRequired) {
        ctx.log("warn", `Paused for human action (${err.actionType}): ${msg}`);
        deps.repos.agentLogs.finishRun(runId, "succeeded", `Handed to user: ${err.actionType}`);
        return { ok: false, error: msg, humanAction: err };
      }
      ctx.log("error", msg, err instanceof AgentError ? { code: err.code } : undefined);
      deps.repos.agentLogs.finishRun(runId, "failed", null, msg);
      return { ok: false, error: msg };
    }
  }

  private buildContext(
    deps: { repos: Repositories; services: Partial<AgentServices>; trigger: string },
    runId: number,
    plog: ReturnType<typeof childLogger>,
  ): AgentContext<R, S> {
    const repos = { agentLogs: deps.repos.agentLogs } as Record<string, unknown>;
    for (const r of this.permissions.repos) repos[r] = deps.repos[r];
    const services = {} as Record<string, unknown>;
    for (const s of this.permissions.services) {
      if (deps.services[s] === undefined) throw new AgentError("missing_service", `${this.name} requires service "${s}"`);
      services[s] = deps.services[s];
    }
    return {
      repos: Object.freeze(repos) as AgentContext<R, S>["repos"],
      services: Object.freeze(services) as AgentContext<R, S>["services"],
      runId,
      trigger: deps.trigger,
      log: (level, message, data) => {
        plog[level]({ runId, ...(data && typeof data === "object" ? { data } : {}) }, message);
        deps.repos.agentLogs.log(runId, this.name, level, message, data);
      },
    };
  }
}
