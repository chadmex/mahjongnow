import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  AD_COOLDOWN_MS,
  AD_REPLENISH_CHIPS,
  AD_WATCH_DURATION_SEC,
  DAILY_PUZZLE_REWARD_CHIPS,
  DAILY_PUZZLE_RUNNERUP_CHIPS,
  DAILY_PUZZLE_STREAK_DAY7_BONUS,
  MIN_LOW_CHIPS_THRESHOLD,
  PARLOR_STAMPS,
  STARTING_CHIP_BALANCE,
  STARTING_RANK_POINTS,
  applyCompetitiveRpTransition,
  formatRivalWhisper,
  getRankTierForRp,
  getShopPackById,
} from '@mahjongnow/engine';
import type {
  LeaderboardEntry,
  MatchIntegrityMode,
  RivalRecord,
  SeatWalletBadge,
  ShopChipPack,
  StakeTierId,
  VrAvatarFace,
  VrAvatarHat,
  VrAvatarStyle,
  WalletSettlement,
  WalletSummary,
} from '@mahjongnow/engine';

export interface PendingAdSession {
  id: string;
  startedAt: number;
}

export interface GuestSession {
  token: string;
  guestId: string;
  name: string;
  avatarStyle?: VrAvatarStyle;
  createdAt: number;
  lastSeenAt: number;
  // Persistent Bankroll & Kowloon Seal Rank
  balance: number;
  rankPoints: number;
  rankShieldActive: boolean;
  handsPlayed: number;
  handsWon: number;
  winStreak: number;
  bestStreak: number;
  lifetimeEarned: number;
  lastAdReplenishAt: number | null;
  adReplenishCount: number;
  pendingAdSession: PendingAdSession | null;
  dailyPuzzleClaimedDate: string | null;
  dailyPuzzleStreak: number;
  earnedStamps: string[];
  pinnedStamp: string | null;
  unlockedCosmetics: string[];
  fulfilledCheckouts: string[];
  rivals: Record<string, RivalRecord>;
}

export interface SessionStoreOptions {
  /** Absolute file path for atomic JSON persistence; omit or pass null for pure in-memory (tests). */
  storePath?: string | null;
  /** Minimum elapsed ms between ad/start and ad/claim (default 10_500ms; override in tests). */
  minAdWatchMs?: number;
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
const DEFAULT_SHIRTS = ['#b8322a', '#1d6e52', '#5b4b8a', '#b67926', '#264b7a', '#8c3450'];
const VALID_STAMP_IDS = new Set(PARLOR_STAMPS.map((s) => s.id));

const KOWLOON_LEGENDS: ReadonlyArray<{
  guestId: string;
  name: string;
  balance: number;
  rankPoints: number;
  handsWon: number;
  handsPlayed: number;
  bestStreak: number;
  pinnedStamp: string;
}> = [
  {
    guestId: 'npc_wong_wing',
    name: 'Wong Wing-Chiu',
    balance: 68400,
    rankPoints: 4120,
    handsWon: 318,
    handsPlayed: 940,
    bestStreak: 9,
    pinnedStamp: 'thirteen_orphans',
  },
  {
    guestId: 'npc_madame_fong',
    name: 'Madame Fong',
    balance: 44900,
    rankPoints: 3080,
    handsWon: 245,
    handsPlayed: 780,
    bestStreak: 7,
    pinnedStamp: 'full_flush',
  },
  {
    guestId: 'npc_sifu_chan',
    name: 'Sifu Chan',
    balance: 29200,
    rankPoints: 2180,
    handsWon: 179,
    handsPlayed: 602,
    bestStreak: 6,
    pinnedStamp: 'iron_wall',
  },
  {
    guestId: 'npc_ho_kwok',
    name: 'Ho Kwok-Keung',
    balance: 17600,
    rankPoints: 1460,
    handsWon: 121,
    handsPlayed: 430,
    bestStreak: 5,
    pinnedStamp: 'limit_hand',
  },
  {
    guestId: 'npc_lin_siu',
    name: 'Lin Siu-Ling',
    balance: 8900,
    rankPoints: 840,
    handsWon: 74,
    handsPlayed: 280,
    bestStreak: 4,
    pinnedStamp: 'self_draw_ace',
  },
  {
    guestId: 'npc_boss_ah_fatt',
    name: 'Boss Ah Fatt',
    balance: 5400,
    rankPoints: 390,
    handsWon: 41,
    handsPlayed: 162,
    bestStreak: 3,
    pinnedStamp: 'hot_streak',
  },
];

export function sanitizeAvatarStyle(raw: unknown): VrAvatarStyle | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const hat =
    typeof obj.hat === 'string' && VALID_HATS.has(obj.hat as VrAvatarHat)
      ? (obj.hat as VrAvatarHat)
      : 'straw';
  const face =
    typeof obj.face === 'string' && VALID_FACES.has(obj.face as VrAvatarFace)
      ? (obj.face as VrAvatarFace)
      : 'shades';
  const shirtHex =
    typeof obj.shirtHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.shirtHex)
      ? obj.shirtHex
      : DEFAULT_SHIRTS[0]!;
  return { hat, face, shirtHex };
}

export function generateDefaultAvatarStyle(seedIdx = crypto.randomInt(6)): VrAvatarStyle {
  const hats: VrAvatarHat[] = ['straw', 'dragon_tile', 'crown', 'propeller', 'frog', 'cone'];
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
  'Brass',
  'Golden',
  'Swift',
  'Amber',
  'Velvet',
  'Kowloon',
  'Quiet',
  'Silver',
  'Cedar',
  'Oolong',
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
  'Phoenix',
  'Orchid',
  'Plum',
  'Tiger',
  'Koi',
  'Seal',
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

function getTodayUtcDateKey(now = Date.now()): string {
  const d = new Date(now);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function getYesterdayUtcDateKey(now = Date.now()): string {
  return getTodayUtcDateKey(now - 86_400_000);
}

function hydrateSession(raw: Partial<GuestSession>): GuestSession | null {
  if (!raw.token || !raw.guestId || !raw.name) return null;
  const now = Date.now();
  return {
    token: String(raw.token),
    guestId: String(raw.guestId),
    name: sanitizeGuestName(String(raw.name)),
    avatarStyle: sanitizeAvatarStyle(raw.avatarStyle) ?? generateDefaultAvatarStyle(),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
    lastSeenAt: typeof raw.lastSeenAt === 'number' ? raw.lastSeenAt : now,
    balance:
      typeof raw.balance === 'number' && Number.isFinite(raw.balance)
        ? Math.max(0, Math.floor(raw.balance))
        : STARTING_CHIP_BALANCE,
    rankPoints:
      typeof raw.rankPoints === 'number' && Number.isFinite(raw.rankPoints)
        ? Math.max(0, Math.floor(raw.rankPoints))
        : STARTING_RANK_POINTS,
    rankShieldActive: Boolean(raw.rankShieldActive),
    handsPlayed: typeof raw.handsPlayed === 'number' ? Math.max(0, Math.floor(raw.handsPlayed)) : 0,
    handsWon: typeof raw.handsWon === 'number' ? Math.max(0, Math.floor(raw.handsWon)) : 0,
    winStreak: typeof raw.winStreak === 'number' ? Math.max(0, Math.floor(raw.winStreak)) : 0,
    bestStreak: typeof raw.bestStreak === 'number' ? Math.max(0, Math.floor(raw.bestStreak)) : 0,
    lifetimeEarned:
      typeof raw.lifetimeEarned === 'number' ? Math.max(0, Math.floor(raw.lifetimeEarned)) : 0,
    lastAdReplenishAt: typeof raw.lastAdReplenishAt === 'number' ? raw.lastAdReplenishAt : null,
    adReplenishCount:
      typeof raw.adReplenishCount === 'number' ? Math.max(0, Math.floor(raw.adReplenishCount)) : 0,
    pendingAdSession: null,
    dailyPuzzleClaimedDate:
      typeof raw.dailyPuzzleClaimedDate === 'string' ? raw.dailyPuzzleClaimedDate : null,
    dailyPuzzleStreak:
      typeof raw.dailyPuzzleStreak === 'number' ? Math.max(0, Math.floor(raw.dailyPuzzleStreak)) : 0,
    earnedStamps: Array.isArray(raw.earnedStamps)
      ? raw.earnedStamps.filter((s): s is string => typeof s === 'string' && VALID_STAMP_IDS.has(s))
      : [],
    pinnedStamp:
      typeof raw.pinnedStamp === 'string' && VALID_STAMP_IDS.has(raw.pinnedStamp)
        ? raw.pinnedStamp
        : null,
    unlockedCosmetics: Array.isArray(raw.unlockedCosmetics)
      ? raw.unlockedCosmetics.filter((s): s is string => typeof s === 'string')
      : [],
    fulfilledCheckouts: Array.isArray(raw.fulfilledCheckouts)
      ? raw.fulfilledCheckouts.filter((s): s is string => typeof s === 'string').slice(-50)
      : [],
    rivals:
      raw.rivals && typeof raw.rivals === 'object' ? (raw.rivals as Record<string, RivalRecord>) : {},
  };
}

export class SessionStore {
  private readonly accounts = new Map<string, string>();
  private readonly emails = new Map<string, string>();
  private readonly byToken = new Map<string, GuestSession>();
  private readonly byGuestId = new Map<string, GuestSession>();
  private readonly storePath: string | null;
  private readonly minAdWatchMs: number;
  private savedRooms: unknown[] = [];
  private snapshotRooms?: () => unknown[];

  bindRooms(snapshot: () => unknown[]): unknown[] {
    this.snapshotRooms = snapshot;
    const saved = this.savedRooms;
    this.savedRooms = [];
    return saved;
  }

  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: SessionStoreOptions = {}) {
    this.storePath = options.storePath ?? null;
    this.minAdWatchMs = options.minAdWatchMs ?? 10_500;
    if (this.storePath) {
      this.loadFromDisk();
    }
  }

  private loadFromDisk(): void {
    if (!this.storePath) return;
    try {
      if (!fs.existsSync(this.storePath)) return;
      const raw = fs.readFileSync(this.storePath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      const data = parsed as { version?: number; rooms?: unknown };
      if (data?.version === 3 && Array.isArray(data.rooms)) this.savedRooms = data.rooms;
      const accounts = (parsed as { accounts?: unknown })?.accounts;
      if (Array.isArray(accounts)) {
        for (const pair of accounts) {
          if (!Array.isArray(pair) || typeof pair[0] !== 'string' || typeof pair[1] !== 'string') continue;
          this.accounts.set(pair[0], pair[1]);
          this.emails.set(pair[1], pair[0]);
        }
      }
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { sessions?: unknown }).sessions)
          ? (parsed as { sessions: unknown[] }).sessions
          : [];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const hydrated = hydrateSession(item as Partial<GuestSession>);
        if (hydrated) {
          this.byToken.set(hydrated.token, hydrated);
          this.byGuestId.set(hydrated.guestId, hydrated);
        }
      }
    } catch {
      // Corrupt or unreadable profile store starts cleanly without crashing boot
    }
  }

  private asyncSaveInFlight = false;
  private asyncSaveQueued = false;

  scheduleSave(): void {
    if (!this.storePath) return;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.flushToDiskAsync();
    }, 2500);
    this.saveTimer.unref?.();
  }

  private buildSerializedSnapshot(): string {
    return JSON.stringify({
      version: 3,
      accounts: [...this.accounts],
      rooms: this.snapshotRooms?.() ?? this.savedRooms,
      savedAt: Date.now(),
      sessions: Array.from(this.byToken.values()).map((s) => ({
        ...s,
        pendingAdSession: null,
      })),
    });
  }

  private async flushToDiskAsync(): Promise<void> {
    if (!this.storePath) return;
    if (this.asyncSaveInFlight) {
      this.asyncSaveQueued = true;
      return;
    }
    this.asyncSaveInFlight = true;
    try {
      const dir = path.dirname(this.storePath);
      await fs.promises.mkdir(dir, { recursive: true });
      const serialized = this.buildSerializedSnapshot();
      const tmpPath = `${this.storePath}.tmp`;
      await fs.promises.writeFile(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
      await fs.promises.rename(tmpPath, this.storePath);
    } catch {
      console.warn('Could not save MahjongNOW profiles and games. Check storage access.');
    } finally {
      this.asyncSaveInFlight = false;
      if (this.asyncSaveQueued) {
        this.asyncSaveQueued = false;
        this.scheduleSave();
      }
    }
  }

  flushToDisk(): boolean {
    if (!this.storePath) return true;
    try {
      const dir = path.dirname(this.storePath);
      fs.mkdirSync(dir, { recursive: true });
      const serialized = this.buildSerializedSnapshot();
      const tmpPath = `${this.storePath}.tmp`;
      fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, this.storePath);
      return true;
    } catch {
      console.warn('Could not save MahjongNOW profiles and games. Check storage access.');
      return false;
    }
  }

  dispose(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.flushToDisk();
  }

  emailFor(guestId: string) {
    return this.emails.get(guestId) ?? null;
  }

  // Issue a new credential on every identity change, including sign-out.
  private rotate(session: GuestSession, token = crypto.randomBytes(24).toString('base64url')) {
    this.byToken.delete(session.token);
    session.token = token;
    session.lastSeenAt = Date.now();
    this.byToken.set(session.token, session);
  }

  signInVerified(guest: GuestSession, email: string) {
    if (this.emailFor(guest.guestId)) throw new Error('Already signed in');
    const id = this.accounts.get(email);
    const account = id ? this.byGuestId.get(id) : guest;
    if (!account) throw new Error('Account unavailable');
    if (!id) {
      this.accounts.set(email, guest.guestId);
      this.emails.set(guest.guestId, email);
    }
    const oldToken = account.token;
    this.rotate(account);
    if (!this.flushToDisk()) {
      this.rotate(account, oldToken);
      if (!id) {
        this.accounts.delete(email);
        this.emails.delete(guest.guestId);
      }
      return null;
    }
    return account;
  }

  signOut(account: GuestSession) {
    const oldToken = account.token;
    this.rotate(account);
    const guest = this.create();
    if (!this.flushToDisk()) {
      this.rotate(account, oldToken);
      this.byToken.delete(guest.token);
      this.byGuestId.delete(guest.guestId);
      return null;
    }
    return guest;
  }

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
      balance: STARTING_CHIP_BALANCE,
      rankPoints: STARTING_RANK_POINTS,
      rankShieldActive: false,
      handsPlayed: 0,
      handsWon: 0,
      winStreak: 0,
      bestStreak: 0,
      lifetimeEarned: 0,
      lastAdReplenishAt: null,
      adReplenishCount: 0,
      pendingAdSession: null,
      dailyPuzzleClaimedDate: null,
      dailyPuzzleStreak: 0,
      earnedStamps: [],
      pinnedStamp: null,
      unlockedCosmetics: [],
      fulfilledCheckouts: [],
      rivals: {},
    };
    this.byToken.set(token, session);
    this.byGuestId.set(guestId, session);
    this.scheduleSave();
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
    this.scheduleSave();
    return session;
  }

  updateAvatarStyle(token: string, rawStyle: unknown): GuestSession | null {
    const session = this.byToken.get(token);
    if (!session) return null;
    const sanitized = sanitizeAvatarStyle(rawStyle);
    if (sanitized) {
      session.avatarStyle = sanitized;
      session.lastSeenAt = Date.now();
      this.scheduleSave();
    }
    return session;
  }

  getWalletSummary(guestId: string, now = Date.now()): WalletSummary | null {
    const s = this.byGuestId.get(guestId);
    if (!s) return null;
    const { tier, nextTier, progressPct, isPromotionMatch } = getRankTierForRp(s.rankPoints);
    const nextAdAt =
      s.lastAdReplenishAt !== null && s.lastAdReplenishAt + AD_COOLDOWN_MS > now
        ? s.lastAdReplenishAt + AD_COOLDOWN_MS
        : null;
    const todayKey = getTodayUtcDateKey(now);
    const rivalsList = Object.values(s.rivals)
      .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
      .slice(0, 12);

    return {
      guestId: s.guestId,
      name: s.name,
      balance: s.balance,
      rankPoints: s.rankPoints,
      tier,
      nextTier,
      progressPct,
      isPromotionMatch,
      rankShieldActive: s.rankShieldActive,
      handsPlayed: s.handsPlayed,
      handsWon: s.handsWon,
      winStreak: s.winStreak,
      bestStreak: s.bestStreak,
      lifetimeEarned: s.lifetimeEarned,
      canClaimAdReplenish: nextAdAt === null,
      nextAdReplenishAt: nextAdAt,
      adReplenishChips: AD_REPLENISH_CHIPS,
      adReplenishCount: s.adReplenishCount,
      dailyPuzzleClaimedToday: s.dailyPuzzleClaimedDate === todayKey,
      dailyPuzzleStreak: s.dailyPuzzleStreak,
      isLowChips: s.balance < MIN_LOW_CHIPS_THRESHOLD,
      isBroke: s.balance <= 0,
      earnedStamps: [...s.earnedStamps],
      pinnedStamp: s.pinnedStamp,
      unlockedCosmetics: [...s.unlockedCosmetics],
      rivals: rivalsList,
    };
  }

  getSeatWalletBadge(targetGuestId: string, viewerGuestId?: string): SeatWalletBadge | null {
    const s = this.byGuestId.get(targetGuestId);
    if (!s) return null;
    const { tier, isPromotionMatch } = getRankTierForRp(s.rankPoints);
    let rivalWhisper: string | null = null;
    if (viewerGuestId && viewerGuestId !== targetGuestId) {
      const viewer = this.byGuestId.get(viewerGuestId);
      rivalWhisper = formatRivalWhisper(viewer?.rivals[targetGuestId]);
    }
    return {
      balance: s.balance,
      rankPoints: s.rankPoints,
      tierId: tier.id,
      tierLabel: tier.label,
      tierChinese: tier.chinese,
      sealChar: tier.sealChar,
      tierColorHex: tier.colorHex,
      isPromotionMatch,
      rankShieldActive: s.rankShieldActive,
      pinnedStamp: s.pinnedStamp,
      rivalWhisper,
    };
  }

  private awardStamp(session: GuestSession, stampId: string, newlyEarned: string[]): void {
    if (!VALID_STAMP_IDS.has(stampId)) return;
    if (!session.earnedStamps.includes(stampId)) {
      session.earnedStamps.push(stampId);
      newlyEarned.push(stampId);
      if (!session.pinnedStamp) {
        session.pinnedStamp = stampId;
      }
    }
  }

  settleHandForPlayer(
    guestId: string,
    input: {
      handNumber: number;
      chipDelta: number;
      stakeTier: StakeTierId;
      integrityMode: MatchIntegrityMode;
      humanCount: number;
      outcome: 'win' | 'draw';
      isWinner: boolean;
      winMethod?: 'tsumo' | 'ron' | 'robbing_kong' | 'draw';
      dealtIn: boolean;
      isTenpaiOnDraw: boolean;
      cappedFan?: number;
      fanNames?: string[];
      wallRemaining?: number;
      isMatchEnd?: boolean;
      matchPlacement?: 1 | 2 | 3 | 4;
      cleanDefenseMatch?: boolean;
      opponents?: Array<{
        id: string;
        name: string;
        wasWinner: boolean;
        fedViewerRon: boolean;
        viewerFedTheirRon: boolean;
      }>;
    },
  ): WalletSettlement | null {
    const s = this.byGuestId.get(guestId);
    if (!s) return null;

    const balanceBefore = s.balance;
    const rpBefore = s.rankPoints;
    const tierBefore = getRankTierForRp(rpBefore).tier;

    // 1. Apply normalized chip delta (clamped >= 0)
    const balanceAfter = Math.max(0, balanceBefore + input.chipDelta);
    const actualChipDelta = balanceAfter - balanceBefore;
    s.balance = balanceAfter;
    if (actualChipDelta > 0) {
      s.lifetimeEarned += actualChipDelta;
    }

    // 2. Career counters & streaks
    s.handsPlayed += 1;
    if (input.isWinner) {
      s.handsWon += 1;
      s.winStreak += 1;
      if (s.winStreak > s.bestStreak) s.bestStreak = s.winStreak;
    } else if (input.outcome === 'win') {
      s.winStreak = 0;
    }

    // 3. Competitive RP transition (with Chaos firewall, Solo cap, Rank Floors & Rank Shield)
    const rpRes = applyCompetitiveRpTransition({
      currentRp: rpBefore,
      rankShieldActive: s.rankShieldActive,
      integrityMode: input.integrityMode,
      stakeTier: input.stakeTier,
      humanCount: input.humanCount,
      outcome: input.outcome,
      isWinner: input.isWinner,
      dealtIn: input.dealtIn,
      isTenpaiOnDraw: input.isTenpaiOnDraw,
      winStreak: s.winStreak,
      isMatchEnd: input.isMatchEnd,
      matchPlacement: input.matchPlacement,
      cleanDefenseMatch: input.cleanDefenseMatch,
    });
    s.rankPoints = rpRes.rpAfter;
    s.rankShieldActive = rpRes.rankShieldActiveAfter;

    const tierAfter = getRankTierForRp(s.rankPoints).tier;
    const promoted = tierAfter.minRp > tierBefore.minRp;
    const demoted = tierAfter.minRp < tierBefore.minRp;

    // 4. Award permanent Parlor Stamps (牌譜印章)
    const newlyEarnedStamps: string[] = [];
    if (input.isWinner) {
      this.awardStamp(s, 'first_blood', newlyEarnedStamps);
      if (input.winMethod === 'tsumo') {
        this.awardStamp(s, 'self_draw_ace', newlyEarnedStamps);
      }
      if ((input.cappedFan ?? 0) >= 8) {
        this.awardStamp(s, 'limit_hand', newlyEarnedStamps);
      }
      const lowerFans = (input.fanNames ?? []).map((f) => f.toLowerCase());
      if (lowerFans.some((f) => f.includes('full flush') || f.includes('清一色') || f.includes('chinitsu'))) {
        this.awardStamp(s, 'full_flush', newlyEarnedStamps);
      }
      if (lowerFans.some((f) => f.includes('thirteen orphans') || f.includes('國士') || f.includes('kokushi'))) {
        this.awardStamp(s, 'thirteen_orphans', newlyEarnedStamps);
      }
      if ((input.wallRemaining ?? 99) === 0) {
        this.awardStamp(s, 'last_tile', newlyEarnedStamps);
      }
      if (s.winStreak >= 3) {
        this.awardStamp(s, 'hot_streak', newlyEarnedStamps);
      }
      if (input.stakeTier === 'tst_vip' || input.stakeTier === 'dragon') {
        this.awardStamp(s, 'dragon_slayer', newlyEarnedStamps);
      }
    }
    if (input.isMatchEnd && input.cleanDefenseMatch) {
      this.awardStamp(s, 'iron_wall', newlyEarnedStamps);
    }

    // 5. Update persistent Head-to-Head Nemesis Ledger (冤家帳簿)
    const now = Date.now();
    if (input.opponents && input.outcome === 'win') {
      for (const opp of input.opponents) {
        if (!opp.id || opp.id === guestId) continue;
        if (!input.isWinner && !opp.wasWinner) continue;
        const rec: RivalRecord = s.rivals[opp.id] ?? {
          opponentId: opp.id,
          opponentName: opp.name,
          handsWonAgainst: 0,
          handsLostAgainst: 0,
          fedRonCount: 0,
          takenRonCount: 0,
          netChips: 0,
          lastPlayedAt: now,
        };
        rec.opponentName = opp.name;
        rec.lastPlayedAt = now;
        if (input.isWinner) {
          rec.handsWonAgainst += 1;
          if (opp.fedViewerRon) {
            rec.takenRonCount += 1;
            rec.netChips += Math.max(0, actualChipDelta);
          } else {
            rec.netChips += Math.round(Math.max(0, actualChipDelta) / 3);
          }
        } else if (opp.wasWinner) {
          rec.handsLostAgainst += 1;
          if (opp.viewerFedTheirRon) {
            rec.fedRonCount += 1;
            rec.netChips += Math.min(0, actualChipDelta);
          } else {
            rec.netChips += Math.min(0, actualChipDelta);
          }
        }
        s.rivals[opp.id] = rec;
      }
    }

    s.lastSeenAt = now;
    this.scheduleSave();

    return {
      handNumber: input.handNumber,
      chipDelta: actualChipDelta,
      balanceBefore,
      balanceAfter,
      rpDelta: rpRes.rpDelta,
      rpBefore,
      rpAfter: s.rankPoints,
      tierBefore,
      tierAfter,
      promoted,
      demoted,
      shieldSaved: rpRes.shieldSaved,
      shieldBroken: rpRes.shieldBroken,
      winStreak: s.winStreak,
      multiplayerBoost: input.humanCount >= 2,
      isMatchEnd: input.isMatchEnd,
      stakeTier: input.stakeTier,
      integrityMode: input.integrityMode,
      newlyEarnedStamps: newlyEarnedStamps.length > 0 ? newlyEarnedStamps : undefined,
    };
  }

  startAdReplenish(
    token: string,
    now = Date.now(),
  ):
    | { ok: true; adSessionId: string; durationSec: number; rewardChips: number }
    | { ok: false; error: string; nextAdReplenishAt?: number } {
    const s = this.byToken.get(token);
    if (!s) return { ok: false, error: 'Session not found.' };
    if (s.lastAdReplenishAt !== null && s.lastAdReplenishAt + AD_COOLDOWN_MS > now) {
      return {
        ok: false,
        error: 'Your 24-hour Tea Break refill is on cooldown.',
        nextAdReplenishAt: s.lastAdReplenishAt + AD_COOLDOWN_MS,
      };
    }
    const adSessionId = `ad_${crypto.randomBytes(10).toString('hex')}`;
    s.pendingAdSession = { id: adSessionId, startedAt: now };
    s.lastSeenAt = now;
    return {
      ok: true,
      adSessionId,
      durationSec: AD_WATCH_DURATION_SEC,
      rewardChips: AD_REPLENISH_CHIPS,
    };
  }

  claimAdReplenish(
    token: string,
    adSessionId: string,
    now = Date.now(),
  ):
    | { ok: true; wallet: WalletSummary; addedChips: number }
    | { ok: false; error: string; nextAdReplenishAt?: number } {
    const s = this.byToken.get(token);
    if (!s) return { ok: false, error: 'Session not found.' };
    if (s.lastAdReplenishAt !== null && s.lastAdReplenishAt + AD_COOLDOWN_MS > now) {
      return {
        ok: false,
        error: 'Your 24-hour Tea Break refill is already claimed today.',
        nextAdReplenishAt: s.lastAdReplenishAt + AD_COOLDOWN_MS,
      };
    }
    if (!s.pendingAdSession || s.pendingAdSession.id !== adSessionId) {
      return { ok: false, error: 'Invalid or expired sponsor session. Please restart the intermission.' };
    }
    const elapsed = now - s.pendingAdSession.startedAt;
    if (elapsed < this.minAdWatchMs) {
      const remainSec = Math.ceil((this.minAdWatchMs - elapsed) / 1000);
      return {
        ok: false,
        error: `Sponsor intermission still playing (${remainSec}s remaining).`,
      };
    }

    s.pendingAdSession = null;
    s.balance += AD_REPLENISH_CHIPS;
    s.lifetimeEarned += AD_REPLENISH_CHIPS;
    s.lastAdReplenishAt = now;
    s.adReplenishCount += 1;
    s.lastSeenAt = now;
    this.scheduleSave();

    return {
      ok: true,
      wallet: this.getWalletSummary(s.guestId, now)!,
      addedChips: AD_REPLENISH_CHIPS,
    };
  }

  grantPurchasedPack(
    token: string,
    packId: string,
    checkoutId?: string,
    now = Date.now(),
  ):
    | { ok: true; wallet: WalletSummary; pack: ShopChipPack; alreadyFulfilled?: boolean }
    | { ok: false; error: string } {
    const s = this.byToken.get(token);
    if (!s) return { ok: false, error: 'Session not found.' };
    const pack = getShopPackById(packId);
    if (!pack) return { ok: false, error: 'Unknown chip rack.' };

    if (checkoutId && s.fulfilledCheckouts.includes(checkoutId)) {
      return {
        ok: true,
        wallet: this.getWalletSummary(s.guestId, now)!,
        pack,
        alreadyFulfilled: true,
      };
    }

    s.balance += pack.chips;
    if (pack.unlockCosmetic && !s.unlockedCosmetics.includes(pack.unlockCosmetic.id)) {
      s.unlockedCosmetics.push(pack.unlockCosmetic.id);
    }
    if (checkoutId) {
      s.fulfilledCheckouts.push(checkoutId);
      if (s.fulfilledCheckouts.length > 50) {
        s.fulfilledCheckouts = s.fulfilledCheckouts.slice(-50);
      }
    }
    s.lastSeenAt = now;
    this.scheduleSave();

    return {
      ok: true,
      wallet: this.getWalletSummary(s.guestId, now)!,
      pack,
    };
  }

  claimDailyPuzzleReward(
    token: string,
    grade: 'optimal' | 'runner_up' = 'optimal',
    now = Date.now(),
  ):
    | { ok: true; wallet: WalletSummary; chips: number; streak: number; alreadyClaimed?: boolean }
    | { ok: false; error: string } {
    const s = this.byToken.get(token);
    if (!s) return { ok: false, error: 'Session not found.' };

    const todayKey = getTodayUtcDateKey(now);
    if (s.dailyPuzzleClaimedDate === todayKey) {
      return {
        ok: true,
        wallet: this.getWalletSummary(s.guestId, now)!,
        chips: 0,
        streak: s.dailyPuzzleStreak,
        alreadyClaimed: true,
      };
    }

    const yesterdayKey = getYesterdayUtcDateKey(now);
    const nextStreak = s.dailyPuzzleClaimedDate === yesterdayKey ? s.dailyPuzzleStreak + 1 : 1;
    s.dailyPuzzleClaimedDate = todayKey;
    s.dailyPuzzleStreak = nextStreak;

    const baseChips =
      grade === 'optimal' ? DAILY_PUZZLE_REWARD_CHIPS : DAILY_PUZZLE_RUNNERUP_CHIPS;
    const streakBonus = nextStreak > 0 && nextStreak % 7 === 0 ? DAILY_PUZZLE_STREAK_DAY7_BONUS : 0;
    const totalChips = baseChips + streakBonus;

    s.balance += totalChips;
    s.lifetimeEarned += totalChips;

    const newlyEarned: string[] = [];
    if (nextStreak >= 3) {
      this.awardStamp(s, 'daily_scholar', newlyEarned);
    }
    s.lastSeenAt = now;
    this.scheduleSave();

    return {
      ok: true,
      wallet: this.getWalletSummary(s.guestId, now)!,
      chips: totalChips,
      streak: nextStreak,
    };
  }

  setPinnedStamp(token: string, stampId: string | null): WalletSummary | null {
    const s = this.byToken.get(token);
    if (!s) return null;
    if (stampId === null) {
      s.pinnedStamp = null;
    } else if (s.earnedStamps.includes(stampId)) {
      s.pinnedStamp = stampId;
    }
    s.lastSeenAt = Date.now();
    this.scheduleSave();
    return this.getWalletSummary(s.guestId);
  }

  getLeaderboard(viewerGuestId?: string): LeaderboardEntry[] {
    const pool: Array<Omit<LeaderboardEntry, 'rank'>> = KOWLOON_LEGENDS.map((npc) => ({
      guestId: npc.guestId,
      name: npc.name,
      balance: npc.balance,
      rankPoints: npc.rankPoints,
      tier: getRankTierForRp(npc.rankPoints).tier,
      handsWon: npc.handsWon,
      handsPlayed: npc.handsPlayed,
      bestStreak: npc.bestStreak,
      pinnedStamp: npc.pinnedStamp,
      isNpc: true,
      isViewer: false,
    }));

    for (const s of this.byGuestId.values()) {
      const isViewer = Boolean(viewerGuestId && s.guestId === viewerGuestId);
      // Include players who played at least 1 hand, bought/claimed chips, or are the current viewer
      if (isViewer || s.handsPlayed > 0 || s.rankPoints > 0 || s.balance !== STARTING_CHIP_BALANCE) {
        pool.push({
          guestId: s.guestId,
          name: s.name,
          balance: s.balance,
          rankPoints: s.rankPoints,
          tier: getRankTierForRp(s.rankPoints).tier,
          handsWon: s.handsWon,
          handsPlayed: s.handsPlayed,
          bestStreak: s.bestStreak,
          pinnedStamp: s.pinnedStamp,
          isNpc: false,
          isViewer,
        });
      }
    }

    pool.sort((a, b) => {
      if (b.rankPoints !== a.rankPoints) return b.rankPoints - a.rankPoints;
      if (b.balance !== a.balance) return b.balance - a.balance;
      return b.handsWon - a.handsWon;
    });

    return pool.slice(0, 25).map((entry, idx) => ({
      ...entry,
      rank: idx + 1,
    }));
  }

  pruneStale(maxIdleMs: number): number {
    const cutoff = Date.now() - maxIdleMs;
    let removed = 0;
    for (const [token, s] of [...this.byToken.entries()]) {
      if (s.lastSeenAt < cutoff) {
        if (this.emails.has(s.guestId)) {
          this.rotate(s);
          this.scheduleSave();
          continue;
        }
        this.byToken.delete(token);
        this.byGuestId.delete(s.guestId);
        removed += 1;
      }
    }
    if (removed > 0) this.scheduleSave();
    return removed;
  }
}
