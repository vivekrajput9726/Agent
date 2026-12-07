import type { z } from "zod";
import type { LLMClient, StructuredRequest, StructuredResult } from "@/integrations/claude/client";
import { AgentError } from "@/utils/errors";

/** Fake LLM: responds per purpose with canned data, validated through the real schema. */
export class FakeLLM implements LLMClient {
  readonly enabled = true;
  readonly model = "fake-model";
  calls: Array<{ purpose: string; input: string }> = [];
  constructor(private responses: Record<string, unknown | ((input: string) => unknown) | Error>) {}
  async structured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<StructuredResult<z.infer<S>>> {
    this.calls.push({ purpose: req.purpose, input: req.input });
    const r = this.responses[req.purpose];
    if (r instanceof Error) throw r;
    if (r === undefined) throw new AgentError("llm_disabled", `no fake response for ${req.purpose}`);
    const data = typeof r === "function" ? (r as (i: string) => unknown)(req.input) : r;
    return { data: req.schema.parse(data), model: this.model, usage: { inputTokens: 1, outputTokens: 1 } };
  }
}
