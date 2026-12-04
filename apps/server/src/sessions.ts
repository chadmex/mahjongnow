import crypto from 'node:crypto';

export interface GuestSession {
  token: string;
  guestId: string;
  name: string;
  createdAt: number;
}

const ADJECTIVES = [
  'Jade',
  'Bamboo',
  'Ivory',
  'Crimson',
  'Lucky',
  'Golden',
  'Swift',
  'Amber',
  'Velvet',
  'Azure',
  'Quiet',
  'Silver',
  'Cedar',
  'Breezy',
];

const NOUNS = [
  'Dragon',
  'Sparrow',
  'Wind',
  'Lotus',
  'Tile',
  'Crane',
  'River',
  'Lantern',
  'Pebble',
  'Phoenix',
  'Orchid',
  'Plum',
  'Tiger',
  'Koi',
];

export function generateGuestName(): string {
  const adj = ADJECTIVES[crypto.randomInt(ADJECTIVES.length)]!;
  const noun = NOUNS[crypto.randomInt(NOUNS.length)]!;
  const num = crypto.randomInt(10, 99);
  return `${adj}${noun}${num}`;
}

export function sanitizeGuestName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 24);
  return cleaned.length > 0 ? cleaned : generateGuestName();
}

export class SessionStore {
  private readonly byToken = new Map<string, GuestSession>();
  private readonly byGuestId = new Map<string, GuestSession>();

  getByToken(token: string | undefined): GuestSession | null {
    if (!token) return null;
    return this.byToken.get(token) ?? null;
  }

  getByGuestId(guestId: string): GuestSession | null {
    return this.byGuestId.get(guestId) ?? null;
  }

  create(preferredName?: string): GuestSession {
    const token = crypto.randomBytes(24).toString('base64url');
    const guestId = `g_${crypto.randomBytes(10).toString('hex')}`;
    const name = preferredName ? sanitizeGuestName(preferredName) : generateGuestName();
    const session: GuestSession = {
      token,
      guestId,
      name,
      createdAt: Date.now(),
    };
    this.byToken.set(token, session);
    this.byGuestId.set(guestId, session);
    return session;
  }

  getOrCreate(token: string | undefined): { session: GuestSession; isNew: boolean } {
    const existing = this.getByToken(token);
    if (existing) {
      return { session: existing, isNew: false };
    }
    return { session: this.create(), isNew: true };
  }

  updateName(token: string, rawName: string): GuestSession | null {
    const session = this.byToken.get(token);
    if (!session) return null;
    session.name = sanitizeGuestName(rawName);
    return session;
  }
}
