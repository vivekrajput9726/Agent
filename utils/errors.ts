/** Errors carry a machine-readable code plus a message that is safe to show in the dashboard. */
export class AgentError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly options: { retryable?: boolean; cause?: unknown; details?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = "AgentError";
  }
  get retryable(): boolean {
    return this.options.retryable ?? false;
  }
}

/** Raised when the agent must stop and hand control back to the user. Never retried. */
export class HumanActionRequired extends AgentError {
  constructor(
    public readonly actionType: import("@/types/domain").HumanActionType,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(`human_action:${actionType}`, message, { retryable: false, details });
    this.name = "HumanActionRequired";
  }
}

/** Removes stack traces, tokens and long payloads before an error is stored or displayed. */
export function safeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw
    .replace(/(sk-ant-[a-z0-9-_]+)/gi, "[redacted-key]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/g, "$1[redacted]")
    .replace(/(password|token|secret)=([^&\s]+)/gi, "$1=[redacted]")
    // Absolute filesystem paths reveal usernames and layout; keep only the file name.
    .replace(/(?<![\w:/.])(?:[A-Za-z]:\\|\/)(?:[\w.@-]+[\\/])+([\w.@-]+)/g, "…/$1")
    .slice(0, 1000);
}
