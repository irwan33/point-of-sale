import nodemailer from 'nodemailer';

export type EmailMessage = { to: string; subject: string; text: string };

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

type EmailEnv = {
  NODE_ENV: string;
  FAKE_EMAIL_SENDER: boolean;
  SMTP_HOST: string;
  SMTP_PORT: number;
  SMTP_SECURE: boolean;
  SMTP_USER: string;
  SMTP_PASS: string;
  SMTP_FROM: string;
};

const OUTBOX_LIMIT = 50;
const outbox: EmailMessage[] = [];

/** Kotak keluar palsu dev/tes: pesan disimpan di memori proses dan dibaca tes atau rute dev. */
class FakeEmailSender implements EmailSender {
  async send(message: EmailMessage): Promise<void> {
    outbox.push(message);
    if (outbox.length > OUTBOX_LIMIT) outbox.shift();
  }
}

export class SmtpEmailSender implements EmailSender {
  private readonly transport;

  constructor(private readonly env: EmailEnv) {
    this.transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      requireTLS: !env.SMTP_SECURE && env.NODE_ENV === 'production',
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }

  async send(message: EmailMessage): Promise<void> {
    await this.transport.sendMail({ from: this.env.SMTP_FROM, to: message.to, subject: message.subject, text: message.text });
  }
}

export function fakeOutbox(): readonly EmailMessage[] {
  return outbox;
}

/** Kotak keluar palsu hanya di luar produksi: bila diminta lewat flag atau SMTP belum diisi. */
export function usesFakeEmail(env: EmailEnv): boolean {
  return env.NODE_ENV !== 'production' && (env.FAKE_EMAIL_SENDER || !env.SMTP_HOST);
}

export function createEmailSender(env: EmailEnv): EmailSender {
  return usesFakeEmail(env) ? new FakeEmailSender() : new SmtpEmailSender(env);
}
