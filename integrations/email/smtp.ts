import nodemailer from "nodemailer";
import type { EmailSender } from "@/services/notifier";

export class SmtpSender implements EmailSender {
  private transport;
  constructor(private cfg: { host: string; port: number; user: string; password: string; from: string }) {
    this.transport = nodemailer.createTransport({ host: cfg.host, port: cfg.port, secure: cfg.port === 465, auth: { user: cfg.user, pass: cfg.password } });
  }
  async send(to: string, subject: string, text: string): Promise<void> {
    await this.transport.sendMail({ from: this.cfg.from, to, subject, text });
  }
}
