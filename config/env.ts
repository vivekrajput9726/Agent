import path from "node:path";
import { z } from "zod";

/**
 * Server-only environment configuration. Never import this from a client component.
 * Secrets are read from the process environment (.env.local in development).
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  /** Root folder for the SQLite DB, resumes, browser profiles and screenshots. */
  DATA_DIR: z.string().default("./data"),

  /** Claude model used for reasoning. */
  CLAUDE_MODEL: z.string().default("claude-opus-5-5"),
  /** Set to "false" to run without Claude (rule-based scoring only, no resume tailoring). */
  CLAUDE_ENABLED: z.enum(["true", "false"]).default("true"),

  /** 32-byte key, base64 or hex, used to encrypt browser session state at rest. */
  SESSION_ENCRYPTION_KEY: z.string().optional(),

  /** Protects the dashboard. Required in production. */
  DASHBOARD_PASSWORD: z.string().min(12).optional(),

  /** Path to a Chrome/Chromium binary. Leave unset to use Playwright's bundled Chromium. */
  BROWSER_EXECUTABLE_PATH: z.string().optional(),

  /** Job-alert mailbox (read-only IMAP). Use an app password, never your main password. */
  IMAP_HOST: z.string().optional(),
  IMAP_PORT: z.coerce.number().int().default(993),
  IMAP_USER: z.string().optional(),
  IMAP_PASSWORD: z.string().optional(),
  IMAP_MAILBOX: z.string().default("INBOX"),

  /** Optional outgoing mail for the daily summary. */
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().optional(),
});

export type Env = z.infer<typeof EnvSchema> & {
  dataDir: string;
  dbPath: string;
  resumesDir: string;
  browserProfilesDir: string;
  screenshotsDir: string;
};

let cached: Env | null = null;

export function getEnv(): Env {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    // Report variable names only, never values.
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const dataDir = path.resolve(parsed.data.DATA_DIR);
  cached = {
    ...parsed.data,
    dataDir,
    dbPath: path.join(dataDir, "job-agent.sqlite"),
    resumesDir: path.join(dataDir, "resumes"),
    browserProfilesDir: path.join(dataDir, "browser-profiles"),
    screenshotsDir: path.join(dataDir, "screenshots"),
  };
  return cached;
}

/** For tests. */
export function resetEnvCache(): void {
  cached = null;
}
