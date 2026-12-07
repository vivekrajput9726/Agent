import pino from "pino";

/**
 * Structured logger. Personal data and secrets are redacted by key name so that profile objects or
 * HTTP errors can be logged without leaking contact details or credentials.
 */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "test" ? "silent" : "info"),
  redact: {
    paths: [
      "*.password", "*.apiKey", "*.api_key", "*.authorization", "*.cookie", "*.cookies",
      "*.email", "*.phone", "*.IMAP_PASSWORD", "*.SMTP_PASSWORD", "*.SESSION_ENCRYPTION_KEY",
      "contact", "*.contact", "headers.authorization", "headers.cookie",
    ],
    censor: "[redacted]",
  },
  base: undefined,
});

export type Logger = typeof logger;

export function childLogger(component: string): Logger {
  return logger.child({ component });
}
