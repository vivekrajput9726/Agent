import { AgentError } from "@/utils/errors";
import { rateLimiter } from "@/utils/rateLimiter";
import { withRetry } from "@/utils/retry";

const UA = "JobApplicationAgent/1.0 (personal job search; respects robots and rate limits)";

/** JSON GET with per-host rate limiting and retries on 429/5xx. */
export async function getJson<T>(url: string, opts: { fetchImpl?: typeof fetch; minIntervalMs?: number } = {}): Promise<T> {
  const f = opts.fetchImpl ?? fetch;
  const host = new URL(url).host;
  return withRetry(async () => {
    await rateLimiter.wait(host, opts.minIntervalMs ?? 1500);
    const res = await f(url, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(30_000) });
    if (res.status === 404) throw new AgentError("not_found", `Not found: ${url}`, { retryable: false });
    if (res.status === 429 || res.status >= 500) throw new AgentError("http_retryable", `HTTP ${res.status} from ${host}`, { retryable: true });
    if (!res.ok) throw new AgentError("http_error", `HTTP ${res.status} from ${host}`, { retryable: false });
    return (await res.json()) as T;
  });
}
