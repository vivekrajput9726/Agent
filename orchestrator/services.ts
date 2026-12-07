import type { AgentServices } from "@/agents/base";
import { BrowserManager } from "@/automation/browser";
import { getEnv } from "@/config/env";
import type { Repositories } from "@/database/repositories/types";
import { getLLM } from "@/integrations/claude/client";
import { ImapMailboxReader } from "@/integrations/email/imap";
import { SmtpSender } from "@/integrations/email/smtp";
import { FileStore } from "@/services/files";
import { Notifier } from "@/services/notifier";

/** Builds the service set for the worker from environment configuration. */
export function buildServices(repos: Repositories): AgentServices {
  const env = getEnv();
  const email = env.IMAP_HOST && env.IMAP_USER && env.IMAP_PASSWORD
    ? new ImapMailboxReader({ host: env.IMAP_HOST, port: env.IMAP_PORT, user: env.IMAP_USER, password: env.IMAP_PASSWORD, mailbox: env.IMAP_MAILBOX })
    : null;
  const smtp = env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD && env.SMTP_FROM
    ? new SmtpSender({ host: env.SMTP_HOST, port: env.SMTP_PORT, user: env.SMTP_USER, password: env.SMTP_PASSWORD, from: env.SMTP_FROM })
    : null;
  return {
    llm: getLLM(),
    files: new FileStore(env.dataDir),
    browser: new BrowserManager({
      profilesDir: env.browserProfilesDir,
      executablePath: env.BROWSER_EXECUTABLE_PATH,
      headed: () => repos.settings.get().applications.headedBrowser,
      encryptionKey: env.SESSION_ENCRYPTION_KEY,
    }),
    email,
    notifier: new Notifier(repos.notifications, smtp, () => {
      const n = repos.settings.get().notifications;
      return n.email ? n.emailTo : null;
    }),
  };
}
