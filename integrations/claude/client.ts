import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { getEnv } from "@/config/env";
import { AgentError } from "@/utils/errors";
import { childLogger } from "@/utils/logger";

const log = childLogger("claude");

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface StructuredRequest<S extends z.ZodType> {
  /** Stable instructions. Put per-request data in `input`, so the system prompt can be cached. */
  system: string;
  input: string;
  schema: S;
  effort?: Effort;
  maxTokens?: number;
  /** Optional PDF to include (base64), e.g. the original resume. */
  pdfBase64?: string;
  /** Free-text tag for logs/usage accounting. */
  purpose: string;
}

export interface StructuredResult<T> {
  data: T;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

/**
 * Narrow wrapper over the Anthropic SDK.
 *
 * - Structured output only: every call returns JSON validated against a Zod schema, so agents never
 *   act on free-form model text.
 * - No tools are exposed to the model here. Agents decide what to do with validated output; the model
 *   cannot reach the database, browser, or filesystem (least privilege).
 * - Refusals and unparseable output raise AgentError, which callers treat as "needs human review".
 */
export interface LLMClient {
  readonly enabled: boolean;
  readonly model: string;
  structured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<StructuredResult<z.infer<S>>>;
}

export class ClaudeClient implements LLMClient {
  private client: Anthropic;
  readonly model: string;
  readonly enabled = true;

  constructor(opts: { model?: string; client?: Anthropic } = {}) {
    // Credentials resolve from ANTHROPIC_API_KEY (or an `ant auth login` profile) on the server.
    this.client = opts.client ?? new Anthropic({ maxRetries: 3, timeout: 10 * 60 * 1000 });
    this.model = opts.model ?? getEnv().CLAUDE_MODEL;
  }

  async structured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<StructuredResult<z.infer<S>>> {
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (req.pdfBase64) {
      content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: req.pdfBase64 } });
    }
    content.push({ type: "text", text: req.input });

    try {
      const response = await this.client.beta.messages.parse({
        model: this.model,
        max_tokens: req.maxTokens ?? 16000,
        betas: ["server-side-fallback-2026-07-01"],
        // If the primary model declines, let the API retry on a default fallback model.
        fallbacks: "default",
        output_config: { effort: req.effort ?? "medium", format: betaZodOutputFormat(req.schema) },
        system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content }],
      });

      if (response.stop_reason === "refusal") {
        throw new AgentError("llm_refusal", `Claude declined the ${req.purpose} request.`, { retryable: false });
      }
      if (response.stop_reason === "max_tokens") {
        throw new AgentError("llm_truncated", `Claude output for ${req.purpose} was cut off.`, { retryable: true });
      }
      if (response.parsed_output == null) {
        throw new AgentError("llm_invalid_output", `Claude output for ${req.purpose} did not match the schema.`, { retryable: true });
      }
      // Re-validate: defence in depth against SDK/schema drift.
      const data = req.schema.parse(response.parsed_output);
      log.info({ purpose: req.purpose, model: response.model, in: response.usage.input_tokens, out: response.usage.output_tokens }, "claude call ok");
      return {
        data,
        model: response.model,
        usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
      };
    } catch (err) {
      if (err instanceof AgentError) throw err;
      if (err instanceof Anthropic.RateLimitError) throw new AgentError("llm_rate_limited", "Claude rate limit reached.", { retryable: true, cause: err });
      if (err instanceof Anthropic.AuthenticationError) throw new AgentError("llm_auth", "Claude API credentials are missing or invalid. Set ANTHROPIC_API_KEY.", { retryable: false, cause: err });
      if (err instanceof Anthropic.BadRequestError) throw new AgentError("llm_bad_request", `Claude rejected the ${req.purpose} request: ${err.message}`, { retryable: false, cause: err });
      if (err instanceof Anthropic.APIConnectionError) throw new AgentError("llm_connection", "Could not reach the Claude API.", { retryable: true, cause: err });
      if (err instanceof Anthropic.APIError) throw new AgentError("llm_api", `Claude API error (${err.status ?? "unknown"}).`, { retryable: (err.status ?? 500) >= 500, cause: err });
      throw err;
    }
  }
}

/** Used when CLAUDE_ENABLED=false or no credentials: agents fall back to deterministic logic. */
export class DisabledLLMClient implements LLMClient {
  readonly enabled = false;
  readonly model = "none";
  async structured<S extends z.ZodType>(): Promise<StructuredResult<z.infer<S>>> {
    throw new AgentError("llm_disabled", "Claude is disabled (CLAUDE_ENABLED=false).", { retryable: false });
  }
}

let shared: LLMClient | null = null;
export function getLLM(): LLMClient {
  if (!shared) shared = getEnv().CLAUDE_ENABLED === "true" ? new ClaudeClient() : new DisabledLLMClient();
  return shared;
}
export function setLLMForTests(c: LLMClient | null) {
  shared = c;
}
