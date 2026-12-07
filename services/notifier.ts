import type { NotificationRepository } from "@/database/repositories/types";
import { childLogger } from "@/utils/logger";

const log = childLogger("notifier");

export interface EmailSender {
  send(to: string, subject: string, text: string): Promise<void>;
}

/** Dashboard notifications always; email only when enabled and SMTP is configured. */
export class Notifier {
  constructor(
    private notifications: NotificationRepository,
    private email: EmailSender | null,
    private emailTo: () => string | null,
  ) {}

  async notify(kind: string, title: string, body: string, opts: { email?: boolean } = {}): Promise<void> {
    this.notifications.create(kind, title, body);
    const to = this.emailTo();
    if (opts.email && this.email && to) {
      try {
        await this.email.send(to, title, body);
      } catch (err) {
        log.warn({ err: err instanceof Error ? err.message : String(err) }, "email notification failed");
      }
    }
  }
}
