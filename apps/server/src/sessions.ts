import crypto from 'node:crypto';
import type { VrAvatarFace, VrAvatarHat, VrAvatarStyle } from '@mahjongnow/engine';

export interface GuestSession {
  token: string;
  guestId: string;
  name: string;
  avatarStyle?: VrAvatarStyle;
  createdAt: number;
  lastSeenAt: number;
}

const VALID_HATS = new Set<VrAvatarHat>([
  'propeller',
  'straw',
  'cone',
  'dragon_tile',
  'crown',
  'frog',
  'pot',
]);
const VALID_FACES = new Set<VrAvatarFace>(['shades', 'stache', 'clown', 'googly']);
const DEFAULT_SHIRTS = ['#e04538', '#1a996e', '#7a4be0', '#d97706', '#2563eb', '#db2777'];

export function sanitizeAvatarStyle(raw: unknown): VrAvatarStyle | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const hat = typeof obj.hat === 'string' && VALID_HATS.has(obj.hat as VrAvatarHat)
    ? (obj.hat as VrAvatarHat)
    : 'propeller';
  const face = typeof obj.face === 'string' && VALID_FACES.has(obj.face as VrAvatarFace)
    ? (obj.face as VrAvatarFace)
    : 'googly';
  const shirtHex =
    typeof obj.shirtHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.shirtHex)
      ? obj.shirtHex
      : DEFAULT_SHIRTS[0]!;
  return { hat, face, shirtHex };
}

export function generateDefaultAvatarStyle(seedIdx = crypto.randomInt(6)): VrAvatarStyle {
  const hats: VrAvatarHat[] = ['propeller', 'straw', 'cone', 'dragon_tile', 'crown', 'frog'];
  const faces: VrAvatarFace[] = ['shades', 'stache', 'googly', 'clown'];
  return {
    hat: hats[Math.abs(seedIdx) % hats.length]!,
    face: faces[Math.abs(seedIdx) % faces.length]!,
    shirtHex: DEFAULT_SHIRTS[Math.abs(seedIdx) % DEFAULT_SHIRTS.length]!,
  };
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
    const session = this.byToken.get(token) ?? null;
    if (session) session.lastSeenAt = Date.now();
    return session;
  }

  getByGuestId(guestId: string): GuestSession | null {
    return this.byGuestId.get(guestId) ?? null;
  }

  create(preferredName?: string): GuestSession {
    const token = crypto.randomBytes(24).toString('base64url');
    const guestId = `g_${crypto.randomBytes(10).toString('hex')}`;
    const name = preferredName ? sanitizeGuestName(preferredName) : generateGuestName();
    const now = Date.now();
    const session: GuestSession = {
      token,
      guestId,
      name,
      avatarStyle: generateDefaultAvatarStyle(),
      createdAt: now,
      lastSeenAt: now,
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
    session.lastSeenAt = Date.now();
    return session;
  }

  updateAvatarStyle(token: string, rawStyle: unknown): GuestSession | null {
    const session = this.byToken.get(token);
    if (!session) return null;
    const sanitized = sanitizeAvatarStyle(rawStyle);
    if (sanitized) {
      session.avatarStyle = sanitized;
      session.lastSeenAt = Date.now();
    }
    return session;
  }

  pruneStale(maxIdleMs: number): number {
    const cutoff = Date.now() - maxIdleMs;
    let removed = 0;
    for (const [token, s] of this.byToken.entries()) {
      if (s.lastSeenAt < cutoff) {
        this.byToken.delete(token);
        this.byGuestId.delete(s.guestId);
        removed += 1;
      }
    }
    return removed;
  }
}
