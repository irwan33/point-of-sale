export type EmailMessage = { to: string; subject: string; text: string };

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

export class EmailUnavailableError extends Error {
  constructor() {
    super('Penyedia email belum dipasang.');
  }
}

const OUTBOX_LIMIT = 50;
const outbox: EmailMessage[] = [];

/** Pengirim palsu dev/tes: pesan disimpan di memori proses dan dibaca lewat rute dev atau tes. */
class FakeEmailSender implements EmailSender {
  async send(message: EmailMessage): Promise<void> {
    outbox.push(message);
    if (outbox.length > OUTBOX_LIMIT) outbox.shift();
  }
}

export function fakeOutbox(): readonly EmailMessage[] {
  return outbox;
}

/**
 * shortcut: belum ada penyedia email sungguhan (butuh keputusan dan kredensial pemilik); di produksi atau tanpa
 * FAKE_EMAIL_SENDER fitur email (lupa password, verifikasi email) menolak dengan 503 sampai penyedia dipasang.
 */
export function createEmailSender(env: { NODE_ENV: string; FAKE_EMAIL_SENDER: boolean }): EmailSender {
  if (env.FAKE_EMAIL_SENDER && env.NODE_ENV !== 'production') return new FakeEmailSender();
  throw new EmailUnavailableError();
}
