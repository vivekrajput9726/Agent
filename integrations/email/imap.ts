import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import type { MailboxReader, MailMessage } from "./types";

/**
 * Read-only IMAP access for job-alert and confirmation emails. Opens the mailbox read-only, so
 * nothing is marked as read, moved or deleted. Use an app password, never the account password.
 */
export class ImapMailboxReader implements MailboxReader {
  constructor(private cfg: { host: string; port: number; user: string; password: string; mailbox: string }) {}

  async fetchSince(since: Date, fromFilter: string[]): Promise<MailMessage[]> {
    const client = new ImapFlow({
      host: this.cfg.host,
      port: this.cfg.port,
      secure: true,
      auth: { user: this.cfg.user, pass: this.cfg.password },
      logger: false,
    });
    await client.connect();
    const out: MailMessage[] = [];
    try {
      const lock = await client.getMailboxLock(this.cfg.mailbox, { readOnly: true });
      try {
        const uids = new Set<number>();
        const queries = fromFilter.length ? fromFilter.map((from) => ({ since, from })) : [{ since }];
        for (const q of queries) {
          const found = await client.search(q, { uid: true });
          if (Array.isArray(found)) found.forEach((u) => uids.add(u));
        }
        if (uids.size === 0) return out;
        // Cap per run to keep memory bounded; older ones are picked up next run.
        const list = [...uids].sort((a, b) => b - a).slice(0, 300);
        for await (const msg of client.fetch(list, { uid: true, source: true }, { uid: true })) {
          if (!msg.source) continue;
          const parsed = await simpleParser(msg.source);
          out.push({
            messageId: parsed.messageId ?? `uid-${msg.uid}`,
            from: parsed.from?.text ?? "",
            subject: parsed.subject ?? "",
            date: (parsed.date ?? new Date()).toISOString(),
            html: typeof parsed.html === "string" ? parsed.html : null,
            text: parsed.text ?? null,
          });
        }
      } finally {
        lock.release();
      }
    } finally {
      await client.logout().catch(() => undefined);
    }
    return out;
  }
}
