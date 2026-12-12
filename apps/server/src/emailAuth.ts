import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export type CodeSender = (email: string, code: string) => Promise<void>;

function message(code: string) {
  return `Your MahjongNOW code is ${code}. It expires in 10 minutes. Never share this code. If you did not request it, ignore this email.`;
}

export function configuredSender(): CodeSender | undefined {
  const provider = process.env.MAHJONG_EMAIL_PROVIDER?.trim() || 'resend';
  if (provider === 'resend') return resendSender();
  if (provider !== 'brevo') return;
  const key = process.env.BREVO_API_KEY?.trim();
  const from = normalizeEmail(process.env.MAHJONG_EMAIL_FROM);
  if (!key || !from || from.endsWith('@resend.dev')) return;
  return async (email, code) => {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': key, 'Content-Type': 'application/json', accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        sender: { name: 'MahjongNOW', email: from },
        to: [{ email }],
        subject: 'Your MahjongNOW sign-in code',
        textContent: message(code),
      }),
    });
    if (!response.ok) throw new Error('Email delivery unavailable');
  };
}

export function resendSender(): CodeSender | undefined {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.MAHJONG_EMAIL_FROM?.trim();
  if (!key || !from) return;
  return async (email, code) => {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        from, to: [email], subject: 'Your MahjongNOW sign-in code',
        text: message(code),
      }),
    });
    if (!response.ok) throw new Error('Email delivery unavailable');
  };
}

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 254) return null;
  const email = value.trim().toLowerCase();
  const [local, domain, extra] = email.split('@');
  if (!local || !domain || extra !== undefined || local.length > 64 ||
      !/^[a-z0-9_+.%'-]+$/.test(local) || local.startsWith('.') || local.endsWith('.') ||
      email.includes('..') || !domain.includes('.') ||
      !domain.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  return email;
}

type Challenge = { email: string; digest: Buffer; expires: number; attempts: number };
export class EmailCodes {
  private readonly key = randomBytes(32);
  private readonly pending = new Map<string, Challenge>();
  private readonly sends = new Map<string, number[]>();

  constructor(private readonly send: CodeSender) {}

  private digest(token: string, email: string, code: string) {
    return createHmac('sha256', this.key).update(JSON.stringify([token, email, code])).digest();
  }

  async issue(token: string, email: string, ip: string) {
    const now = Date.now();
    for (const [id, c] of this.pending) if (c.expires <= now) this.pending.delete(id);
    for (const [key, times] of this.sends) {
      const recent = times.filter(t => t > now - 3600000);
      if (recent.length) this.sends.set(key, recent);
      else this.sends.delete(key);
    }
    const keys = ['address:' + email, 'ip:' + ip, 'guest:' + token, 'global'];
    const limits = [5, 30, 10, 500];
    const buckets = keys.map(k => this.sends.get(k) ?? []);
    if (buckets.some((times, i) => times.length >= limits[i]!) ||
        (buckets[0]!.at(-1) ?? -Infinity) > now - 60000) return false;
    keys.forEach((key, i) => this.sends.set(key, [...buckets[i]!, now]));
    const code = randomInt(1000000).toString().padStart(6, '0');
    const challenge = { email, digest: this.digest(token, email, code), attempts: 5, expires: now + 600000 };
    this.pending.set(token, challenge);
    try {
      await this.send(email, code);
      return true;
    } catch {
      if (this.pending.get(token) === challenge) this.pending.delete(token);
      throw new Error('Email delivery unavailable');
    }
  }

  consume(token: string, email: string, code: unknown) {
    const challenge = this.pending.get(token);
    if (!challenge || challenge.email !== email || typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
    const valid = challenge.expires > Date.now() &&
      timingSafeEqual(challenge.digest, this.digest(token, email, code));
    if (valid || --challenge.attempts === 0 || challenge.expires <= Date.now()) this.pending.delete(token);
    return valid;
  }
}
