export interface MailMessage {
  messageId: string;
  from: string;
  subject: string;
  date: string;
  html: string | null;
  text: string | null;
}

/** Read-only mailbox access. The agent never sends or deletes mail through this interface. */
export interface MailboxReader {
  /** Messages since a date. An empty `fromFilter` means all senders. */
  fetchSince(since: Date, fromFilter: string[]): Promise<MailMessage[]>;
}
