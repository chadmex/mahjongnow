import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  ALL_TILE_KINDS,
  BOT_PERSONAS,
  CAGE_MATCH_PERSONAS,
  DEFAULT_BOT_PERSONA_ORDER,
  SEAT_WINDS,
  STARTING_CHIP_BALANCE,
  TURN_TIMER_PRESETS,
  WINDS,
  applyAction,
  canEnterStakeTier,
  chooseBotAction,
  computeDiceWallBreakSeat,
  computeHandChipSettlements,
  createInitialHand,
  expirePendingClaim,
  getRulesetMeta,
  getStakeTier,
  getTimeoutDiscardAction,
  getWaitingTiles,
  isValidRulesetId,
  isValidStakeTierId,
  isValidTurnTimerPreset,
  projectClientHandState,
} from '@mahjongnow/engine';
import type {
  AmbientPresetId,
  BotPersonaId,
  BotSpeedMode,
  ChaosSeatStats,
  ChatMessage,
  ClientRoomState,
  DiceMaterialId,
  DiceRollEvent,
  DiceThrowStyle,
  HandLedgerEntry,
  HandState,
  LoanSharkOffer,
  MatchIntegrityMode,
  MusicSource,
  OramaSkillLevel,
  ParlorRaidState,
  ParlorRouletteState,
  PartyModifiers,
  PlayerAction,
  PublicRoomSeatPreview,
  PublicRoomSummary,
  RematchState,
  RoomMode,
  RoomMusicState,
  RoomStatus,
  RoomWatchState,
  RulesetId,
  SeatActivityKind,
  TurnTimerPreset,
  SeatIndex,
  SeatParticipant,
  SeatPresence,
  SeatWalletBadge,
  StakeTierId,
  TableJokerId,
  TableJokerState,
  TileKind,
  VoiceParticipant,
  VrAvatarStyle,
  WalletSettlement,
  WalletSummary,
  WhiteboardStroke,
  WindCode,
} from '@mahjongnow/engine';
import { generateDefaultAvatarStyle } from './sessions.js';
import type { GuestSession } from './sessions.js';

const VALID_TILE_KINDS = new Set<TileKind>(ALL_TILE_KINDS);

function pickRandom<T>(arr: readonly T[]): T {
  return arr[crypto.randomInt(arr.length)]!;
}

interface SeatSlot {
  seat: SeatIndex;
  kind: 'human' | 'bot' | 'empty';
  guestId: string | null;
  name: string;
  isHost: boolean;
  score: number;
  avatarStyle?: VrAvatarStyle;
  personaId?: BotPersonaId;
  grudgeLevel?: number;
  hasMetalPot?: boolean;
}

const AMBIENT_TITLES: Record<AmbientPresetId, string> = {
  'hk-lofi': 'Late Night Hong Kong Lo-Fi',
  'teahouse-rain': 'Rainy Tea House Guqin',
  'midnight-jazz': 'Midnight Parlor Jazz',
};

const SOUNDCLOUD_HOSTS = new Set([
  'soundcloud.com',
  'www.soundcloud.com',
  'm.soundcloud.com',
  'on.soundcloud.com',
]);

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

const SPOTIFY_HOSTS = new Set(['open.spotify.com', 'play.spotify.com', 'spotify.link']);

const DEFAULT_SOUNDCLOUD_URL =
  'https://soundcloud.com/user-659932746/lbi-jumping-machine-tiao-lou?in=mhh-476601951/sets/top-chinese-songs-2026-best';
const DEFAULT_SOUNDCLOUD_TITLE = 'LBI — 跳樓機 Jumping Machine (Top Chinese 2026)';

function createEmptyMusicState(): RoomMusicState {
  return {
    source: 'none',
    url: '',
    title: '',
    isPlaying: false,
    positionSec: 0,
    startedAt: 0,
    updatedBy: '',
    version: 1,
  };
}

function createDefaultRoomMusicState(now: number): RoomMusicState {
  return {
    source: 'soundcloud',
    url: DEFAULT_SOUNDCLOUD_URL,
    title: DEFAULT_SOUNDCLOUD_TITLE,
    isPlaying: false,
    positionSec: 0,
    startedAt: now,
    updatedBy: 'Table Playlist',
    version: 1,
  };
}

function createEmptyWatchState(): RoomWatchState {
  return {
    source: 'none',
    url: '',
    title: '',
    isPlaying: false,
    positionSec: 0,
    startedAt: 0,
    updatedBy: '',
    version: 1,
  };
}

function parseWatchYouTubeUrl(rawUrl: string): { url: string; fallbackTitle: string } | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;

  let videoId: string | null = null;
  if (host === 'youtu.be') {
    videoId = parsed.pathname.slice(1).split('/')[0] || null;
  } else {
    videoId = parsed.searchParams.get('v');
    if (!videoId) {
      const m = /\/(embed|shorts|live)\/([^/?]+)/.exec(parsed.pathname);
      videoId = m?.[2] ?? null;
    }
  }
  if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    return null;
  }
  return {
    url: parsed.toString(),
    fallbackTitle: 'YouTube Watch Party',
  };
}

function parseMusicUrl(rawUrl: string): { source: MusicSource; url: string; fallbackTitle: string } | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();

  if (SPOTIFY_HOSTS.has(host)) {
    const path = parsed.pathname.toLowerCase();
    if (host === 'spotify.link' || path.startsWith('/jam') || path.includes('/jam/')) {
      return {
        source: 'spotify_jam',
        url: parsed.toString(),
        fallbackTitle: 'Spotify Jam Session',
      };
    }
    const kindMatch = /^\/(?:intl-[a-z-]+\/)?(track|playlist|album|episode)\/([a-zA-Z0-9]+)/.exec(
      parsed.pathname,
    );
    if (kindMatch) {
      const kind = kindMatch[1]!;
      const label = kind.charAt(0).toUpperCase() + kind.slice(1);
      return {
        source: 'spotify',
        url: `https://open.spotify.com/${kind}/${kindMatch[2]!}`,
        fallbackTitle: `Spotify ${label}`,
      };
    }
    return {
      source: 'spotify_jam',
      url: parsed.toString(),
      fallbackTitle: 'Spotify Link',
    };
  }

  if (SOUNDCLOUD_HOSTS.has(host)) {
    const parts = parsed.pathname.split('/').filter(Boolean);
    const titlePart = parts
      .slice(0, 2)
      .map((seg) => {
        let decoded = seg;
        try {
          decoded = decodeURIComponent(seg);
        } catch {
          // ignore malformed percent-encoding
        }
        return decoded
          .replace(/[-_]+/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());
      })
      .join(' — ');
    return {
      source: 'soundcloud',
      url: parsed.toString(),
      fallbackTitle: titlePart || 'SoundCloud Track',
    };
  }

  if (YOUTUBE_HOSTS.has(host)) {
    const validYt = parseWatchYouTubeUrl(trimmed);
    if (!validYt) return null;
    return {
      source: 'youtube',
      url: validYt.url,
      fallbackTitle: 'YouTube Audio',
    };
  }

  return null;
}

interface VoicePeerSlot {
  guestId: string;
  name: string;
  muted: boolean;
}

interface ChaosTracker {
  hitsDealt: number;
  hitsTaken: number;
  parries: number;
  tableFlips: number;
  maxCombo: number;
}

interface RoomRecord {
  code: string;
  mode: RoomMode;
  isPublic: boolean;
  rulesetId: RulesetId;
  status: RoomStatus;
  hostGuestId: string;
  seats: Record<SeatIndex, SeatSlot>;
  hand: HandState | null;
  handCount: number;
  dealerRotations: number;
  prevalentWindIndex: number;
  carryoverRiichiSticks: number;
  honbaCount: number;
  matchComplete: boolean;
  handLedger: HandLedgerEntry[];
  chaosStatsByKey: Map<string, ChaosTracker>;
  music: RoomMusicState;
  watch: RoomWatchState;
  voicePeers: Map<string, VoicePeerSlot>;
  chatMessages: ChatMessage[];
  nextChatId: number;
  whiteboardStrokes: WhiteboardStroke[];
  lastBotBanterAt: Partial<Record<SeatIndex, number>>;
  lastBotBanterText: Partial<Record<SeatIndex, string>>;
  /** Applied action IDs to guarantee idempotent retries (no double discard or claim) */
  appliedActionIds: Set<string>;
  /** Connected websockets keyed by socket, storing viewer guestId */
  sockets: Map<WebSocket, string>;
  /** Guests who have loaded or connected to this room (keeps HTTP chat/react/whiteboard fallback working across brief WS drops) */
  knownSpectators: Set<string>;
  /** Active timers for bot pacing, claim expiration, turn shot clock, and host disconnect grace periods */
  botTimer: ReturnType<typeof setTimeout> | null;
  claimTimer: ReturnType<typeof setTimeout> | null;
  turnTimer: ReturnType<typeof setTimeout> | null;
  turnDeadlineAt: number | null;
  turnDurationMs: number | null;
  turnTimerPreset: TurnTimerPreset;
  oramaLevel: OramaSkillLevel;
  lastDiceRoll: DiceRollEvent | null;
  raidTimer: ReturnType<typeof setTimeout> | null;
  raidBombBotTimer: ReturnType<typeof setTimeout> | null;
  rouletteTimer: ReturnType<typeof setTimeout> | null;
  awayTimers: Map<string, ReturnType<typeof setTimeout> | null>;
  awayTurn: { hand: HandState; timer: ReturnType<typeof setTimeout> } | null;
  disconnectGraceTimers: Map<string, ReturnType<typeof setTimeout>>;
  botSpeed: BotSpeedMode;
  partyModifiers: PartyModifiers;
  activeRaid: ParlorRaidState | null;
  roulette: ParlorRouletteState | null;
  rouletteLiveIndex: number;
  rouletteSeq: number;
  tableJoker: TableJokerState | null;
  bluffCalledSeats: SeatIndex[];
  lastItemChipBonusAt: Map<string, number>;
  chaosCooldownByKey: Map<string, number>;
  chaosRecentByGuest: Map<string, number[]>;
  lastReactionByGuest: Map<string, number>;
  lastRaidAt: number;
  loanSharkOffer: LoanSharkOffer | null;
  stakeTier: StakeTierId;
  integrityMode: MatchIntegrityMode;
  stakeMultiplier: 1 | 2;
  matchDealInsByGuest: Map<string, number>;
  lastHandSettlementByGuest: Map<string, WalletSettlement>;
  rematchReadyGuests: Set<string>;
  rematchDoubleGuests: Set<string>;
  initialSeed?: string;
  createdAt: number;
  updatedAt: number;
}

export interface RoomActionResult {
  ok: boolean;
  duplicate?: boolean;
  error?: string;
  state?: ClientRoomState;
}

export interface RoomManagerOptions {
  onRoomChange?: () => void;
  botDelayMs?: number;
  claimTimeoutMs?: number;
  turnTimeoutMs?: number;
  voiceGraceMs?: number;
  lookupGuestName?: (guestId: string) => string | null;
  lookupPlayerWallet?: (guestId: string) => WalletSummary | null;
  lookupSeatWalletBadge?: (targetGuestId: string, viewerGuestId?: string) => SeatWalletBadge | null;
  settlePlayerHand?: (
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
  ) => WalletSettlement | null;
}

export type ServerChaosKind =
  | 'slap'
  | 'tile_bonk'
  | 'slipper'
  | 'pie'
  | 'tomato'
  | 'coffee'
  | 'boba'
  | 'duck'
  | 'plunger'
  | 'cash'
  | 'chicken'
  | 'firecracker'
  | 'incense'
  | 'ricochet_duck'
  | 'chair_spin'
  | 'peek_caught'
  | 'dice_roll'
  | 'light_switch'
  | 'fan_crank'
  | 'parry'
  | 'table_slam'
  | 'table_flip'
  | 'stinger'
  | 'pop_gun'
  | 'scold_rant'
  | 'chair_throw'
  | 'bottle_smash'
  | 'rude_finger'
  | 'blue_shell'
  | 'lightning_shrink'
  | 'blooper_ink'
  | 'rainbow_star'
  | 'banana_slip'
  | 'golden_cat'
  | 'hot_bomb_toss'
  | 'hot_bomb_boom'
  | 'roulette_click'
  | 'roulette_boom'
  | 'bluff_call'
  | 'throw_out_window';

interface JokerDef {
  id: TableJokerId;
  emoji: string;
  title: string;
  desc: string;
  baseBonus: number;
}

const TABLE_JOKER_POOL: readonly JokerDef[] = [
  { id: 'red_dragon', emoji: '🐉', title: 'Red Dragon Fever', desc: 'Win holding a Red Dragon (中)', baseBonus: 150 },
  { id: 'speed_demon', emoji: '⚡', title: 'Speed Demon', desc: 'Win fast with 40+ tiles left in wall', baseBonus: 150 },
  { id: 'chaotic_menace', emoji: '😈', title: 'Chaotic Menace', desc: 'Win after landing 2+ VR Chaos hits', baseBonus: 200 },
  { id: 'underdog_miracle', emoji: '🪑', title: 'Underdog Miracle', desc: 'Win while sitting in 4th place', baseBonus: 250 },
  { id: 'silent_assassin', emoji: '🥷', title: 'Silent Assassin', desc: 'Win with a fully concealed hand (0 exposed melds)', baseBonus: 180 },
  { id: 'final_lap_clutch', emoji: '🏁', title: 'Final Lap Clutch', desc: 'Win during Final Lap (≤ 16 wall tiles left)', baseBonus: 250 },
  { id: 'leader_tax', emoji: '👑', title: 'Crown Flex', desc: 'Win while holding 1st place', baseBonus: 120 },
  { id: 'self_draw_magic', emoji: '🎲', title: 'Self-Draw Wizard', desc: 'Win by Self-Draw (Tsumo)', baseBonus: 150 },
];

function pickHandTableJoker(rulesetId: RulesetId, handNumber: number): TableJokerState {
  const mult = rulesetId === 'riichi' ? 10 : 1;
  const pick = TABLE_JOKER_POOL[(handNumber + crypto.randomInt(TABLE_JOKER_POOL.length)) % TABLE_JOKER_POOL.length]!;
  return {
    id: pick.id,
    emoji: pick.emoji,
    title: pick.title,
    desc: pick.desc,
    bonusPoints: pick.baseBonus * mult,
    awardedToSeat: null,
    awardedName: null,
  };
}

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += alphabet[crypto.randomInt(alphabet.length)]!;
  }
  return code;
}

export class RoomManager {
  private readonly paused = new Set<string>();
  private readonly onRoomChange?: () => void;
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly botDelayMs: number | undefined;
  private readonly claimTimeoutMs: number | undefined;
  private readonly turnTimeoutMs: number | undefined;
  private readonly voiceGraceMs: number;
  private readonly lookupGuestName: ((guestId: string) => string | null) | undefined;
  private readonly lookupPlayerWallet: ((guestId: string) => WalletSummary | null) | undefined;
  private readonly lookupSeatWalletBadge:
    | ((targetGuestId: string, viewerGuestId?: string) => SeatWalletBadge | null)
    | undefined;
  private readonly settlePlayerHand: RoomManagerOptions['settlePlayerHand'];
  private readonly gcTimer: ReturnType<typeof setInterval>;

  constructor(options: RoomManagerOptions = {}) {
    this.onRoomChange = options.onRoomChange;
    this.botDelayMs = options.botDelayMs;
    this.claimTimeoutMs = options.claimTimeoutMs;
    this.turnTimeoutMs = options.turnTimeoutMs;
    this.voiceGraceMs = options.voiceGraceMs ?? 5000;
    this.lookupGuestName = options.lookupGuestName;
    this.lookupPlayerWallet = options.lookupPlayerWallet;
    this.lookupSeatWalletBadge = options.lookupSeatWalletBadge;
    this.settlePlayerHand = options.settlePlayerHand;
    // Periodically evict idle rooms (2h TTL) so Render memory stays bounded!
    this.gcTimer = setInterval(() => {
      this.pruneIdleRooms(2 * 60 * 60 * 1000);
      if ([...this.rooms.values()].some(r => r.sockets.size && r.mode !== 'cage')) this.onRoomChange?.();
    }, 10 * 60 * 1000);
    this.gcTimer.unref?.();
  }

  // Save game state alongside the wallets it affects. Never persist streams, chat,
  // whiteboards, observer permissions, timers or open network connections.
  snapshotRooms() {
    return Array.from(this.rooms.values()).filter(r => r.mode !== 'cage').map(r => ({
      code: r.code, mode: r.mode, isPublic: r.isPublic, rulesetId: r.rulesetId,
      status: r.status, hostGuestId: r.hostGuestId, seats: r.seats, hand: r.hand,
      handCount: r.handCount, dealerRotations: r.dealerRotations,
      prevalentWindIndex: r.prevalentWindIndex, carryoverRiichiSticks: r.carryoverRiichiSticks,
      honbaCount: r.honbaCount, matchComplete: r.matchComplete, handLedger: r.handLedger,
      turnTimerPreset: r.turnTimerPreset, oramaLevel: r.oramaLevel, lastDiceRoll: r.lastDiceRoll,
      botSpeed: r.botSpeed, partyModifiers: r.partyModifiers, tableJoker: r.tableJoker,
      bluffCalledSeats: r.bluffCalledSeats, stakeTier: r.stakeTier, integrityMode: r.integrityMode,
      stakeMultiplier: r.stakeMultiplier, initialSeed: r.initialSeed, createdAt: r.createdAt,
      updatedAt: r.sockets.size ? Date.now() : r.updatedAt,
      appliedActionIds: [...r.appliedActionIds], matchDealInsByGuest: [...r.matchDealInsByGuest],
      lastHandSettlementByGuest: [...r.lastHandSettlementByGuest],
      chaosStatsByKey: [...r.chaosStatsByKey], lastItemChipBonusAt: [...r.lastItemChipBonusAt],
    }));
  }

  restoreRooms(snapshots: unknown[]): void {
    const now = Date.now();
    for (const raw of snapshots) {
      try {
        const saved = raw as ReturnType<RoomManager['snapshotRooms']>[number];
        if (!saved || !/^[A-Z2-9]{6}$/.test(saved.code) || this.rooms.has(saved.code) ||
            !Number.isFinite(saved.updatedAt) || saved.updatedAt < now - 7200000 ||
            !['private', 'solo'].includes(saved.mode) || !isValidRulesetId(saved.rulesetId) ||
            !isValidTurnTimerPreset(saved.turnTimerPreset) || !Array.isArray(saved.handLedger) ||
            ![0, 1, 2, 3].every(i => saved.seats[i as SeatIndex]?.seat === i) ||
            !Object.values(saved.seats).some(s => s.isHost && s.guestId === saved.hostGuestId) ||
            (this.lookupGuestName && !this.lookupGuestName(saved.hostGuestId))) continue;
        const h = saved.hand;
        if (saved.status === 'lobby' ? h !== null :
            !h || h.rulesetId !== saved.rulesetId || !Array.isArray(h.wall) ||
            !['discard', 'claim', 'finished'].includes(h.phase) ||
            (h.phase === 'claim' && !h.pendingClaim) || !h.players[h.activeSeat]) continue;

        const room: RoomRecord = {
          ...saved,
          appliedActionIds: new Set(saved.appliedActionIds),
          matchDealInsByGuest: new Map(saved.matchDealInsByGuest),
          lastHandSettlementByGuest: new Map(saved.lastHandSettlementByGuest),
          // Consent to another paid hand must be renewed after a restart.
          rematchReadyGuests: new Set(), rematchDoubleGuests: new Set(),
          chaosStatsByKey: new Map(saved.chaosStatsByKey),
          lastItemChipBonusAt: new Map(saved.lastItemChipBonusAt),
          sockets: new Map(), knownSpectators: new Set(), voicePeers: new Map(),
          music: createDefaultRoomMusicState(now), watch: createEmptyWatchState(),
          chatMessages: [], nextChatId: 1, whiteboardStrokes: [],
          lastBotBanterAt: {}, lastBotBanterText: {},
          botTimer: null, claimTimer: null, turnTimer: null, turnDeadlineAt: null, turnDurationMs: null,
          raidTimer: null, raidBombBotTimer: null, rouletteTimer: null, awayTimers: new Map(),
          awayTurn: null, disconnectGraceTimers: new Map(), activeRaid: null, roulette: null,
          rouletteLiveIndex: 0, rouletteSeq: 0, lastRaidAt: 0, loanSharkOffer: null,
          chaosCooldownByKey: new Map(), chaosRecentByGuest: new Map(), lastReactionByGuest: new Map(),
        };
        // Exercise the projection before exposing a restored record to any client.
        this.projectRoomForGuest(room, { guestId: room.hostGuestId, name: 'Host' });
        this.rooms.set(room.code, room);
        this.paused.add(room.code);
      } catch {
        console.warn('Skipped an unreadable MahjongNOW table snapshot.');
      }
    }
  }

  private getEffectiveBotDelayMs(room: RoomRecord): number {
    if (this.botDelayMs !== undefined) return this.botDelayMs;
    if (room.botSpeed === 'turbo') return 150 + crypto.randomInt(120);
    if (room.botSpeed === 'chill') return 680 + crypto.randomInt(640);
    // 'snappy' default: humanized 420-840ms cadence that feels alive without sluggishness!
    return 420 + crypto.randomInt(420);
  }

  private clearTimers(room: RoomRecord): void {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    if (room.claimTimer) {
      clearTimeout(room.claimTimer);
      room.claimTimer = null;
    }
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    room.turnDeadlineAt = null;
    room.turnDurationMs = null;
  }

  private getSeatScores(room: RoomRecord): Record<SeatIndex, number> {
    return {
      0: room.seats[0].score,
      1: room.seats[1].score,
      2: room.seats[2].score,
      3: room.seats[3].score,
    };
  }

  private getEffectiveClaimWindowMs(room: RoomRecord): number {
    if (this.claimTimeoutMs !== undefined) return this.claimTimeoutMs;
    const base = TURN_TIMER_PRESETS[room.turnTimerPreset]?.claimMs ?? 12_000;
    return room.partyModifiers.blitzClock ? Math.min(5500, base) : base;
  }

  private clearRaidTimer(room: RoomRecord): void {
    if (room.raidTimer) {
      clearTimeout(room.raidTimer);
      room.raidTimer = null;
    }
    if (room.raidBombBotTimer) {
      clearTimeout(room.raidBombBotTimer);
      room.raidBombBotTimer = null;
    }
    if (room.rouletteTimer) {
      clearTimeout(room.rouletteTimer);
      room.rouletteTimer = null;
    }
  }

  pruneIdleRooms(maxIdleMs: number): number {
    const cutoff = Date.now() - maxIdleMs;
    let removed = 0;
    for (const [code, room] of this.rooms.entries()) {
      if (room.sockets.size === 0 && room.updatedAt < cutoff) {
        this.clearTimers(room);
        this.clearRaidTimer(room);
        for (const t of room.disconnectGraceTimers.values()) clearTimeout(t);
        room.disconnectGraceTimers.clear();
        this.clearAwayTimers(room);
        this.rooms.delete(code);
        this.paused.delete(code);
        this.onRoomChange?.();
        removed += 1;
      }
    }
    return removed;
  }

  dispose(): void {
    clearInterval(this.gcTimer);
    for (const room of this.rooms.values()) {
      this.clearTimers(room);
      this.clearRaidTimer(room);
      for (const t of room.disconnectGraceTimers.values()) clearTimeout(t);
      room.disconnectGraceTimers.clear();
      this.clearAwayTimers(room);
      for (const ws of room.sockets.keys()) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    }
    this.rooms.clear();
  }

  private makeBotSlot(seat: SeatIndex, personaId: BotPersonaId, startingScore: number): SeatSlot {
    const persona = BOT_PERSONAS[personaId];
    return {
      seat,
      kind: 'bot',
      guestId: null,
      name: persona.name,
      isHost: false,
      score: startingScore,
      avatarStyle: { ...persona.avatar },
      personaId,
      grudgeLevel: 0,
    };
  }

  createRoom(
    host: GuestSession,
    mode: RoomMode,
    rulesetId: RulesetId = 'hk-136-v1',
    options?: {
      seed?: string;
      botSpeed?: BotSpeedMode;
      turnTimerPreset?: TurnTimerPreset;
      oramaLevel?: OramaSkillLevel;
      partyModifiers?: PartyModifiers;
      stakeTier?: StakeTierId;
      integrityMode?: MatchIntegrityMode;
      isPublic?: boolean;
    },
  ): ClientRoomState {
    let code = generateRoomCode();
    while (this.rooms.has(code)) {
      code = generateRoomCode();
    }

    const now = Date.now();
    const meta = getRulesetMeta(rulesetId);
    const startingScore = meta.startingScore;
    let seats: Record<SeatIndex, SeatSlot>;

    if (mode === 'cage') {
      // Zero-Player AI Chaos Cage Match! 4 hilarious themed personas fight while you watch & throw props!
      seats = {
        0: this.makeBotSlot(0, CAGE_MATCH_PERSONAS[0]!, startingScore),
        1: this.makeBotSlot(1, CAGE_MATCH_PERSONAS[1]!, startingScore),
        2: this.makeBotSlot(2, CAGE_MATCH_PERSONAS[2]!, startingScore),
        3: this.makeBotSlot(3, CAGE_MATCH_PERSONAS[3]!, startingScore),
      };
    } else if (mode === 'solo') {
      seats = {
        0: {
          seat: 0,
          kind: 'human',
          guestId: host.guestId,
          name: host.name,
          isHost: true,
          score: startingScore,
          avatarStyle: host.avatarStyle ?? generateDefaultAvatarStyle(0),
        },
        1: this.makeBotSlot(1, DEFAULT_BOT_PERSONA_ORDER[0]!, startingScore),
        2: this.makeBotSlot(2, DEFAULT_BOT_PERSONA_ORDER[1]!, startingScore),
        3: this.makeBotSlot(3, DEFAULT_BOT_PERSONA_ORDER[2]!, startingScore),
      };
    } else {
      seats = {
        0: {
          seat: 0,
          kind: 'human',
          guestId: host.guestId,
          name: host.name,
          isHost: true,
          score: startingScore,
          avatarStyle: host.avatarStyle ?? generateDefaultAvatarStyle(0),
        },
        1: { seat: 1, kind: 'empty', guestId: null, name: 'Open Seat', isHost: false, score: startingScore },
        2: { seat: 2, kind: 'empty', guestId: null, name: 'Open Seat', isHost: false, score: startingScore },
        3: { seat: 3, kind: 'empty', guestId: null, name: 'Open Seat', isHost: false, score: startingScore },
      };
    }

    const cleanSeed = options?.seed?.trim().toUpperCase().slice(0, 16) || undefined;
    const hostWallet = this.lookupPlayerWallet?.(host.guestId);
    const hostBalance = hostWallet?.balance ?? host.balance ?? STARTING_CHIP_BALANCE;
    const hostRp = hostWallet?.rankPoints ?? host.rankPoints ?? 0;

    let chosenStake: StakeTierId =
      mode === 'cage'
        ? 'street'
        : isValidStakeTierId(options?.stakeTier)
          ? options.stakeTier
          : hostBalance >= 400
            ? 'mong_kok'
            : 'street';
    if (!canEnterStakeTier(chosenStake, hostBalance, hostRp).allowed) {
      chosenStake = hostBalance >= 400 ? 'mong_kok' : 'street';
    }
    const chosenIntegrity: MatchIntegrityMode =
      mode === 'cage'
        ? 'backroom_chaos'
        : options?.integrityMode === 'backroom_chaos'
          ? 'backroom_chaos'
          : 'parlor_stakes';

    const chosenOramaLevel: OramaSkillLevel =
      options?.oramaLevel === 'pemula' ? 'pemula' : 'kejuaraan';
    const defaultTimer: TurnTimerPreset =
      mode === 'private'
        ? rulesetId === 'orama-18'
          ? chosenOramaLevel === 'pemula'
            ? 'orama_beginner'
            : 'orama_pro'
          : 'standard'
        : 'off';
    const chosenTurnTimer: TurnTimerPreset = isValidTurnTimerPreset(options?.turnTimerPreset)
      ? options.turnTimerPreset
      : options?.partyModifiers?.blitzClock
        ? 'blitz'
        : defaultTimer;

    const room: RoomRecord = {
      code,
      mode,
      isPublic: options?.isPublic !== false,
      rulesetId,
      status: mode === 'private' ? 'lobby' : 'playing',
      hostGuestId: host.guestId,
      seats,
      hand: null,
      handCount: 0,
      dealerRotations: 0,
      prevalentWindIndex: 0,
      carryoverRiichiSticks: 0,
      honbaCount: 0,
      matchComplete: false,
      handLedger: [],
      chaosStatsByKey: new Map(),
      music: createDefaultRoomMusicState(now),
      watch: createEmptyWatchState(),
      voicePeers: new Map(),
      chatMessages: [],
      nextChatId: 1,
      whiteboardStrokes: [],
      lastBotBanterAt: {},
      lastBotBanterText: {},
      appliedActionIds: new Set<string>(),
      sockets: new Map(),
      knownSpectators: new Set<string>([host.guestId]),
      botTimer: null,
      claimTimer: null,
      turnTimer: null,
      turnDeadlineAt: null,
      turnDurationMs: null,
      turnTimerPreset: chosenTurnTimer,
      oramaLevel: chosenOramaLevel,
      lastDiceRoll: null,
      raidTimer: null,
      raidBombBotTimer: null,
      rouletteTimer: null,
      awayTimers: new Map(),
      awayTurn: null,
      disconnectGraceTimers: new Map(),
      botSpeed: options?.botSpeed ?? 'turbo',
      partyModifiers: options?.partyModifiers ?? {},
      activeRaid: null,
      roulette: null,
      rouletteLiveIndex: 0,
      rouletteSeq: 0,
      tableJoker: null,
      bluffCalledSeats: [],
      lastItemChipBonusAt: new Map(),
      chaosCooldownByKey: new Map(),
      chaosRecentByGuest: new Map(),
      lastReactionByGuest: new Map(),
      lastRaidAt: 0,
      loanSharkOffer: null,
      stakeTier: chosenStake,
      integrityMode: chosenIntegrity,
      stakeMultiplier: 1,
      matchDealInsByGuest: new Map(),
      lastHandSettlementByGuest: new Map(),
      rematchReadyGuests: new Set(),
      rematchDoubleGuests: new Set(),
      initialSeed: cleanSeed,
      createdAt: now,
      updatedAt: now,
    };

    this.rooms.set(code, room);

    if (mode === 'solo' || mode === 'cage') {
      this.dealNewHand(room, cleanSeed);
      if (mode === 'cage') {
        this.pushSystemOrBotChat(
          room,
          null,
          'Parlor Boss',
          'AI Cage Match is live. Watch the four regulars settle scores, or click any seat to tag in.',
        );
      }
    }

    if (mode !== 'cage') this.onRoomChange?.();
    return this.projectRoomForGuest(room, host);
  }

  broadcastWalletRefresh(guestId: string): void {
    for (const room of this.rooms.values()) {
      const seated = this.findSeatForGuest(room, guestId) !== null;
      const connected = Array.from(room.sockets.values()).includes(guestId);
      if (seated || connected) {
        this.broadcastRoom(room);
      }
    }
  }

  setRoomEconomyConfig(
    code: string,
    requester: GuestSession,
    input: { stakeTier?: StakeTierId; integrityMode?: MatchIntegrityMode },
  ): RoomActionResult {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { ok: false, error: 'Table not found.' };
    if (room.hostGuestId !== requester.guestId) {
      return { ok: false, error: 'Only the table host can change stakes or table rules.' };
    }
    if (room.status !== 'lobby') {
      return { ok: false, error: 'Stakes can only be changed before the first hand begins.' };
    }
    if (input.stakeTier !== undefined) {
      if (!isValidStakeTierId(input.stakeTier)) {
        return { ok: false, error: 'Invalid stake tier.' };
      }
      const w = this.lookupPlayerWallet?.(requester.guestId);
      const check = canEnterStakeTier(
        input.stakeTier,
        w?.balance ?? requester.balance,
        w?.rankPoints ?? requester.rankPoints,
      );
      if (!check.allowed) {
        return { ok: false, error: check.reason ?? 'Insufficient Seal or chips for this parlor room.' };
      }
      room.stakeTier = input.stakeTier;
    }
    if (input.integrityMode === 'parlor_stakes' || input.integrityMode === 'backroom_chaos') {
      room.integrityMode = input.integrityMode;
    }
    room.updatedAt = Date.now();
    this.broadcastRoom(room);
    return { ok: true, state: this.projectRoomForGuest(room, requester) };
  }

  toggleRematchVote(
    code: string,
    requester: GuestSession,
    input: { ready: boolean; doubleStakes?: boolean },
  ): RoomActionResult {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { ok: false, error: 'Table not found.' };
    const seat = this.findSeatForGuest(room, requester.guestId);
    if (seat === null) return { ok: false, error: 'Only seated players can vote for a rematch.' };
    if (!room.matchComplete || room.hand?.phase !== 'finished') {
      return { ok: false, error: 'Match is still in progress.' };
    }

    if (input.ready) {
      room.rematchReadyGuests.add(requester.guestId);
      if (input.doubleStakes) {
        room.rematchDoubleGuests.add(requester.guestId);
      } else {
        room.rematchDoubleGuests.delete(requester.guestId);
      }
    } else {
      room.rematchReadyGuests.delete(requester.guestId);
      room.rematchDoubleGuests.delete(requester.guestId);
    }

    const humanIds = ([0, 1, 2, 3] as SeatIndex[])
      .map((s) => room.seats[s])
      .filter((s) => s.kind === 'human' && s.guestId)
      .map((s) => s.guestId!);

    if (humanIds.length > 0 && humanIds.every((id) => room.rematchReadyGuests.has(id))) {
      const allDouble = humanIds.every((id) => room.rematchDoubleGuests.has(id));
      room.stakeMultiplier = allDouble ? 2 : 1;
      this.advanceToNextHand(room);
      return { ok: true, state: this.projectRoomForGuest(room, requester) };
    }

    room.updatedAt = Date.now();
    this.broadcastRoom(room);
    return { ok: true, state: this.projectRoomForGuest(room, requester) };
  }

  setRoomRuleset(code: string, requester: GuestSession, rulesetId: RulesetId): RoomActionResult {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { ok: false, error: 'Table not found.' };
    if (room.hostGuestId !== requester.guestId) {
      return { ok: false, error: 'Only the table host can change the ruleset.' };
    }
    if (room.status !== 'lobby') {
      return { ok: false, error: 'Ruleset can only be changed before the first hand starts.' };
    }
    room.rulesetId = rulesetId;
    const startingScore = getRulesetMeta(rulesetId).startingScore;
    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      room.seats[s].score = startingScore;
    }
    room.updatedAt = Date.now();
    this.broadcastRoom(room);
    return { ok: true, state: this.projectRoomForGuest(room, requester) };
  }

  getResumeSeat(code: string, guestId: string) {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || this.findSeatForGuest(room, guestId) === null) return null;
    return { code: room.code, hand: room.hand?.handNumber };
  }

  getRoomState(code: string, viewer: GuestSession): ClientRoomState | null {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return null;
    room.knownSpectators.add(viewer.guestId);
    this.syncGuestNameInRoom(room, viewer);
    return this.projectRoomForGuest(room, viewer);
  }

  updateGuestNameAcrossRooms(guest: GuestSession): void {
    for (const room of this.rooms.values()) {
      const updated = this.syncGuestNameInRoom(room, guest);
      if (updated) {
        this.broadcastRoom(room);
      }
    }
  }

  private syncGuestNameInRoom(room: RoomRecord, guest: GuestSession): boolean {
    let changed = false;
    for (const seat of [0, 1, 2, 3] as SeatIndex[]) {
      const slot = room.seats[seat];
      if (slot.kind === 'human' && slot.guestId === guest.guestId) {
        if (slot.name !== guest.name) {
          slot.name = guest.name;
          changed = true;
        }
        if (guest.avatarStyle) {
          const targetHat = slot.hasMetalPot ? 'pot' : guest.avatarStyle.hat;
          if (
            slot.avatarStyle?.hat !== targetHat ||
            slot.avatarStyle?.face !== guest.avatarStyle.face ||
            slot.avatarStyle?.shirtHex !== guest.avatarStyle.shirtHex
          ) {
            slot.avatarStyle = { ...guest.avatarStyle, hat: targetHat };
            changed = true;
          }
        }
      }
    }
    const voicePeer = room.voicePeers.get(guest.guestId);
    if (voicePeer && voicePeer.name !== guest.name) {
      voicePeer.name = guest.name;
      changed = true;
    }
    return changed;
  }

  /**
   * Allow seated players, room host, lobby visitors, AND live spectators connected to the room
   * to participate in Table Chat, Voice Chat, Reactions, and Spectator Heckling!
   */
  private isRoomMemberOrSpectator(room: RoomRecord, guestId: string): boolean {
    if (room.hostGuestId === guestId) return true;
    if (this.findSeatForGuest(room, guestId) !== null) return true;
    return this.isGuestConnected(room, guestId) || room.knownSpectators.has(guestId);
  }

  /** Media controls (Watch Together / Music) allowed for seated players, host, or connected lobby guests */
  private isRoomParticipant(room: RoomRecord, guestId: string): boolean {
    if (room.hostGuestId === guestId) return true;
    if (this.findSeatForGuest(room, guestId) !== null) return true;
    if (room.status === 'lobby' && this.isGuestConnected(room, guestId)) return true;
    return false;
  }

  private pushSystemOrBotChat(
    room: RoomRecord,
    seat: SeatIndex | null,
    name: string,
    text: string,
    guestId = seat !== null ? `bot_seat_${seat}` : 'system',
  ): void {
    const msg: ChatMessage = {
      id: room.nextChatId,
      guestId,
      name,
      seat,
      text: text.slice(0, 200),
      timestamp: Date.now(),
    };
    room.nextChatId += 1;
    room.chatMessages =
      room.chatMessages.length >= 50
        ? [...room.chatMessages.slice(room.chatMessages.length - 49), msg]
        : [...room.chatMessages, msg];
  }

  private emitBotBanter(
    room: RoomRecord,
    seat: SeatIndex,
    category: 'win' | 'fedRon' | 'hitByProp' | 'revenge' | 'pongOrChi' | 'grudge',
    broadcastRoomAfter = true,
  ): void {
    const slot = room.seats[seat];
    if (!slot || slot.kind !== 'bot') return;
    const now = Date.now();
    // Prevent chat flooding when someone rapid-fires props at a bot (seen in real playtests!)
    const cooldownMs = category === 'hitByProp' || category === 'revenge' ? 4200 : 1800;
    const prevAt = room.lastBotBanterAt[seat] ?? 0;
    if (now - prevAt < cooldownMs) return;

    const persona = BOT_PERSONAS[slot.personaId ?? DEFAULT_BOT_PERSONA_ORDER[seat % 4]!];
    const pool = persona.quips[category];
    const lastText = room.lastBotBanterText[seat];
    const freshPool = pool.length > 1 ? pool.filter((q) => q !== lastText) : pool;
    const line = pickRandom(freshPool);
    room.lastBotBanterAt[seat] = now;
    room.lastBotBanterText[seat] = line;

    this.pushSystemOrBotChat(room, seat, slot.name, line, `bot:${persona.id}`);
    this.broadcastJson(room, {
      type: 'table_reaction',
      id: now + Math.random(),
      guestId: `bot:${persona.id}`,
      seat,
      name: slot.name,
      emoji: category === 'win' ? '🔥' : category === 'fedRon' ? '😤' : category === 'hitByProp' ? '🩴' : '💬',
      label: line.slice(0, 26),
    });
    if (broadcastRoomAfter) {
      this.broadcastRoom(room);
    }
  }

  private getSlotChaosKey(slot: SeatSlot): string {
    return slot.guestId ?? `bot:${slot.name}`;
  }

  private ensureChaosTracker(room: RoomRecord, slot: SeatSlot): ChaosTracker {
    const key = this.getSlotChaosKey(slot);
    let tracker = room.chaosStatsByKey.get(key);
    if (!tracker) {
      tracker = { hitsDealt: 0, hitsTaken: 0, parries: 0, tableFlips: 0, maxCombo: 0 };
      room.chaosStatsByKey.set(key, tracker);
    }
    return tracker;
  }

  private findSeatForGuest(room: RoomRecord, guestId: string): SeatIndex | null {
    for (const seat of [0, 1, 2, 3] as SeatIndex[]) {
      if (room.seats[seat].kind === 'human' && room.seats[seat].guestId === guestId) {
        return seat;
      }
    }
    return null;
  }

  private isGuestConnected(room: RoomRecord, guestId: string): boolean {
    for (const gid of room.sockets.values()) {
      if (gid === guestId) return true;
    }
    return false;
  }

  joinRoom(
    code: string,
    guest: GuestSession,
    preferredSeat?: SeatIndex,
  ): { ok: boolean; error?: string; reason?: 'not_found' | 'full' | 'started'; state?: ClientRoomState } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) {
      return { ok: false, reason: 'not_found', error: 'Table not found. Check your invite link.' };
    }

    this.syncGuestNameInRoom(room, guest);

    // Already seated in this room -> idempotent recovery!
    const existingSeat = this.findSeatForGuest(room, guest.guestId);
    if (existingSeat !== null) {
      return { ok: true, state: this.projectRoomForGuest(room, guest) };
    }

    if (room.status !== 'lobby') {
      return {
        ok: false,
        reason: 'started',
        error: 'This hand has already started. Ask the host for a new table.',
        state: this.projectRoomForGuest(room, guest),
      };
    }

    // Choose preferred seat if empty, otherwise first open seat
    let targetSeat: SeatIndex | null = null;
    if (preferredSeat !== undefined && room.seats[preferredSeat].kind === 'empty') {
      targetSeat = preferredSeat;
    } else {
      for (const s of [0, 1, 2, 3] as SeatIndex[]) {
        if (room.seats[s].kind === 'empty') {
          targetSeat = s;
          break;
        }
      }
    }

    if (targetSeat === null) {
      return {
        ok: false,
        reason: 'full',
        error: 'This table is already full (4/4 players seated).',
        state: this.projectRoomForGuest(room, guest),
      };
    }

    room.seats[targetSeat] = {
      seat: targetSeat,
      kind: 'human',
      guestId: guest.guestId,
      name: guest.name,
      isHost: false,
      score: getRulesetMeta(room.rulesetId).startingScore,
      avatarStyle: guest.avatarStyle ?? generateDefaultAvatarStyle(targetSeat),
    };
    room.updatedAt = Date.now();

    this.broadcastRoom(room);
    return { ok: true, state: this.projectRoomForGuest(room, guest) };
  }

  startPrivateRoom(code: string, requester: GuestSession): RoomActionResult {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) {
      return { ok: false, error: 'Table not found.' };
    }
    if (room.hostGuestId !== requester.guestId) {
      return { ok: false, error: 'Only the host can start the table.' };
    }
    if (room.status !== 'lobby') {
      return { ok: true, state: this.projectRoomForGuest(room, requester) };
    }

    // Fill any empty seats with personality-packed labeled bots!
    const startingScore = getRulesetMeta(room.rulesetId).startingScore;
    let botIdx = 0;
    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      if (room.seats[s].kind === 'empty') {
        const personaId = DEFAULT_BOT_PERSONA_ORDER[botIdx % DEFAULT_BOT_PERSONA_ORDER.length]!;
        room.seats[s] = this.makeBotSlot(s, personaId, startingScore);
        botIdx += 1;
      }
    }

    this.dealNewHand(room, room.initialSeed);
    this.broadcastRoom(room);
    return { ok: true, state: this.projectRoomForGuest(room, requester) };
  }

  /** 5th-Friend Spectator Hot-Swap: claim any active Bot seat mid-hand and take over seamlessly! */
  takeOverBotSeat(code: string, guest: GuestSession, targetSeat?: SeatIndex): RoomActionResult {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { ok: false, error: 'Table not found.' };
    if (room.status === 'lobby') {
      return { ok: false, error: 'Join a seat in the lobby before starting the table.' };
    }

    const existing = this.findSeatForGuest(room, guest.guestId);
    if (existing !== null) {
      return { ok: true, state: this.projectRoomForGuest(room, guest) };
    }
    if (room.mode === 'solo' && room.hostGuestId !== guest.guestId) {
      return { ok: false, error: 'Cannot hijack a seat in someone else’s Solo table.' };
    }

    let chosenSeat: SeatIndex | null = null;
    if (targetSeat !== undefined && room.seats[targetSeat]?.kind === 'bot') {
      chosenSeat = targetSeat;
    } else {
      for (const s of [0, 1, 2, 3] as SeatIndex[]) {
        if (room.seats[s].kind === 'bot') {
          chosenSeat = s;
          break;
        }
      }
    }

    if (chosenSeat === null) {
      return { ok: false, error: 'All 4 seats are currently held by human players.' };
    }

    const oldBot = room.seats[chosenSeat];
    room.seats[chosenSeat] = {
      seat: chosenSeat,
      kind: 'human',
      guestId: guest.guestId,
      name: guest.name,
      isHost: room.hostGuestId === guest.guestId,
      score: oldBot.score,
      avatarStyle: guest.avatarStyle ?? generateDefaultAvatarStyle(chosenSeat),
      hasMetalPot: oldBot.hasMetalPot,
    };
    this.pushSystemOrBotChat(
      room,
      chosenSeat,
      '🪑 Seat Swap',
      `${guest.name} tagged in and took over ${oldBot.name}'s ${SEAT_WINDS[chosenSeat]} seat!`,
    );
    room.updatedAt = Date.now();
    this.clearTimers(room);
    if (room.hand && room.hand.phase !== 'finished') {
      this.scheduleAutomation(room);
    }
    this.broadcastRoom(room);
    return { ok: true, state: this.projectRoomForGuest(room, guest) };
  }

  updateRoomSettings(
    code: string,
    requester: GuestSession,
    input: {
      botSpeed?: BotSpeedMode;
      turnTimerPreset?: TurnTimerPreset;
      oramaLevel?: OramaSkillLevel;
      partyModifiers?: PartyModifiers;
      isPublic?: boolean;
    },
  ): RoomActionResult {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { ok: false, error: 'Table not found.' };
    if (!this.isRoomMemberOrSpectator(room, requester.guestId)) {
      return { ok: false, error: 'Join the table first to adjust settings.' };
    }
    // Authorize the whole patch before mutating even a shared setting like bot pace.
    if (room.hostGuestId !== requester.guestId && (input.turnTimerPreset !== undefined ||
        input.oramaLevel !== undefined || input.partyModifiers !== undefined || input.isPublic !== undefined)) {
      return { ok: false, error: 'Only the host can change the table rules or visibility.' };
    }
    if (input.botSpeed === 'chill' || input.botSpeed === 'snappy' || input.botSpeed === 'turbo') {
      room.botSpeed = input.botSpeed;
    }
    let timerChanged = false;
    if (isValidTurnTimerPreset(input.turnTimerPreset)) {
      if (room.turnTimerPreset !== input.turnTimerPreset) {
        room.turnTimerPreset = input.turnTimerPreset;
        timerChanged = true;
      }
    }
    if (input.oramaLevel === 'kejuaraan' || input.oramaLevel === 'pemula') {
      if (room.mode === 'private' && room.hostGuestId !== requester.guestId) {
        return { ok: false, error: 'Only the table host can change ORAMA tier.' };
      }
      room.oramaLevel = input.oramaLevel;
      if (room.hand && room.rulesetId === 'orama-18' && room.hand.oramaLevel !== input.oramaLevel) {
        timerChanged = true;
        room.hand = { ...room.hand, oramaLevel: input.oramaLevel, version: room.hand.version + 1 };
      }
    }
    if (typeof input.isPublic === 'boolean') {
      room.isPublic = input.isPublic;
    }
    if (input.partyModifiers && typeof input.partyModifiers === 'object') {
      room.partyModifiers = {
        luckyWild: Boolean(input.partyModifiers.luckyWild),
        blitzClock: Boolean(input.partyModifiers.blitzClock),
        bankerBomb: Boolean(input.partyModifiers.bankerBomb),
      };
    }
    if (timerChanged && room.hand && room.hand.phase === 'discard') {
      this.clearTimers(room);
      this.scheduleAutomation(room);
    }
    room.updatedAt = Date.now();
    this.broadcastRoom(room);
    return { ok: true, state: this.projectRoomForGuest(room, requester) };
  }

  /** PB ORAMA 108 BAB III.5: Request a +15s thinking extension (up to 2 per hand) during your timed turn */
  requestTurnExtension(code: string, requester: GuestSession): RoomActionResult {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !room.hand) return { ok: false, error: 'No active hand.' };
    const seat = this.findSeatForGuest(room, requester.guestId);
    if (seat === null || room.hand.phase !== 'discard' || room.hand.activeSeat !== seat) {
      return { ok: false, error: 'Extensions can only be requested on your active turn.' };
    }
    if (!room.turnDeadlineAt) {
      return { ok: false, error: 'No active shot clock to extend.' };
    }
    const player = room.hand.players[seat];
    const remaining = player.extensionsLeft ?? 0;
    if (remaining <= 0) {
      return { ok: false, error: 'No +15s extensions left for this hand.' };
    }
    const bonusMs = TURN_TIMER_PRESETS[room.turnTimerPreset]?.extensionMs ?? 15_000;
    const nextPlayers = {
      ...room.hand.players,
      [seat]: { ...player, extensionsLeft: remaining - 1 },
    };
    room.hand = { ...room.hand, players: nextPlayers, version: room.hand.version + 1 };
    const now = Date.now();
    const nextRemain = Math.max(1000, room.turnDeadlineAt - now) + bonusMs;
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    room.turnDeadlineAt = now + nextRemain;
    room.turnDurationMs = Math.max(room.turnDurationMs ?? nextRemain, nextRemain);
    const expectedHandNum = room.hand.handNumber;
    const expectedVersion = room.hand.version;
    room.turnTimer = setTimeout(() => {
      room.turnTimer = null;
      this.handleTurnTimeout(room.code, expectedHandNum, expectedVersion, seat);
    }, nextRemain + 150);
    room.updatedAt = now;
    this.pushSystemOrBotChat(
      room,
      null,
      'Parlor Clock',
      `${room.seats[seat].name} used a +15s Extension (${remaining - 1} left).`,
    );
    this.broadcastRoom(room);
    return { ok: true, state: this.projectRoomForGuest(room, requester) };
  }

  /** Interactive 3D Dice Throw (打骰 / Lempar Dadu) — fair on Ranked Stakes; supports Loaded Dice on Free/Backroom! */
  throwDice(
    code: string,
    requester: GuestSession,
    input: {
      diceCount?: 2 | 3;
      controlledDice?: number[] | null;
      power?: number;
      angle?: number;
      spin?: number;
      style?: DiceThrowStyle;
      material?: DiceMaterialId;
    } = {},
  ): { ok: boolean; error?: string; roll?: DiceRollEvent; state?: ClientRoomState } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { ok: false, error: 'Table not found.' };
    if (!this.isRoomMemberOrSpectator(room, requester.guestId)) {
      return { ok: false, error: 'Join the table first to throw the dice.' };
    }
    const meta = getRulesetMeta(room.rulesetId);
    const count: 2 | 3 = input.diceCount === 2 ? 2 : input.diceCount === 3 ? 3 : meta.diceCount;
    const allowControlled =
      room.integrityMode === 'backroom_chaos' || room.stakeTier === 'street';
    const rawControlled =
      allowControlled && Array.isArray(input.controlledDice) && input.controlledDice.length === count
        ? input.controlledDice.map((n) => Math.max(1, Math.min(6, Math.round(Number(n) || 1))))
        : null;
    const dice =
      rawControlled ?? Array.from({ length: count }, () => crypto.randomInt(1, 7));
    const sum = dice.reduce((acc, v) => acc + v, 0);
    const seat = this.findSeatForGuest(room, requester.guestId) ?? 0;
    const now = Date.now();
    const style: DiceThrowStyle =
      input.style === 'lob' || input.style === 'slam' ? input.style : 'flick';
    const material: DiceMaterialId =
      input.material === 'jade' || input.material === 'gold' ? input.material : 'ivory';
    const power = Math.max(0.2, Math.min(1, Number(input.power ?? 0.68) || 0.68));
    const angle = Math.max(-1.1, Math.min(1.1, Number(input.angle ?? 0) || 0));
    const spin = Math.max(-1, Math.min(1, Number(input.spin ?? 0.4) || 0.4));

    const roll: DiceRollEvent = {
      id: `dice-${now}-${crypto.randomInt(1000, 9999)}`,
      seat,
      rollerName: requester.name,
      dice,
      sum,
      breakSeat: computeDiceWallBreakSeat(dice, 0),
      power,
      angle,
      spin,
      style,
      material,
      isControlled: Boolean(rawControlled),
      jokerIndicator: room.hand?.jokerIndicator ?? null,
      jokerTileKind: room.hand?.jokerTileKind ?? null,
      timestamp: now,
    };

    room.lastDiceRoll = roll;
    if (room.hand) {
      room.hand = { ...room.hand, diceRoll: roll };
    }
    room.updatedAt = now;

    // Broadcast instant live dice animation packet to all sockets at the table!
    const payload = JSON.stringify({ type: 'dice_roll', roll });
    for (const ws of room.sockets.keys()) {
      try {
        if (ws.readyState === ws.OPEN) ws.send(payload);
      } catch {
        // ignore broken pipe
      }
    }
    this.broadcastRoom(room);
    return { ok: true, roll, state: this.projectRoomForGuest(room, requester) };
  }

  startNextHand(code: string, requester: GuestSession): RoomActionResult {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { ok: false, error: 'Table not found.' };

    const seat = this.findSeatForGuest(room, requester.guestId);
    const canDealNext = seat !== null || (room.mode === 'cage' && room.hostGuestId === requester.guestId);
    if (!canDealNext) {
      return { ok: false, error: 'Only seated players can deal the next hand.' };
    }
    if (!room.hand || room.status === 'lobby') {
      return { ok: false, error: 'The host must start the table first.' };
    }
    // Idempotent guard: if another player already clicked Deal Next Hand a split-second earlier, return fresh state!
    if (room.hand.phase !== 'finished') {
      return { ok: true, duplicate: true, state: this.projectRoomForGuest(room, requester) };
    }
    if (room.matchComplete) {
      if (Object.values(room.seats).filter(slot => slot.kind === 'human').length > 1) {
        return { ok: false, error: 'All seated players must agree to a rematch.' };
      }
      room.stakeMultiplier = 1;
    }

    this.advanceToNextHand(room);
    return { ok: true, state: this.projectRoomForGuest(room, requester) };
  }

  private advanceToNextHand(room: RoomRecord): void {
    // If match completed, reset scores, rotate seats cleanly & clear ledger for a fresh match!
    if (room.matchComplete) {
      const startingScore = getRulesetMeta(room.rulesetId).startingScore;
      const prev = room.seats;
      room.seats = {
        0: { ...prev[1], seat: 0, score: startingScore, hasMetalPot: false },
        1: { ...prev[2], seat: 1, score: startingScore, hasMetalPot: false },
        2: { ...prev[3], seat: 2, score: startingScore, hasMetalPot: false },
        3: { ...prev[0], seat: 3, score: startingScore, hasMetalPot: false },
      };
      room.handCount = 0;
      room.dealerRotations = 0;
      room.prevalentWindIndex = 0;
      room.carryoverRiichiSticks = 0;
      room.honbaCount = 0;
      room.matchComplete = false;
      room.handLedger = [];
      room.loanSharkOffer = null;
      room.chaosStatsByKey.clear();
      room.matchDealInsByGuest.clear();
      room.rematchReadyGuests.clear();
      room.rematchDoubleGuests.clear();
      this.dealNewHand(room);
      this.broadcastRoom(room);
      return;
    }

    // Authentic ruleset-specific dealer retention, Honba repeats & true wind rotation!
    const res = room.hand?.result;
    let eastRetains = false;
    if (room.hand && res) {
      if (room.rulesetId === 'riichi') {
        const eastWon = res.type === 'win' && res.winner === 0;
        const eastTenpaiDraw = res.type === 'draw' && Boolean(res.tenpaiSeats?.includes(0));
        eastRetains = eastWon || eastTenpaiDraw;
        room.honbaCount = eastRetains || res.type === 'draw' ? room.honbaCount + 1 : 0;
      } else if (room.rulesetId === 'mcr' || room.rulesetId === 'orama-18') {
        // MCR & PB ORAMA 108 BAB II.3: Dealer ALWAYS rotates right every hand even on win or draw!
        eastRetains = false;
        room.honbaCount = 0;
      } else if (room.rulesetId === 'tw-16') {
        // Taiwan 16: Dealer retains on East win OR exhaustive draw, incrementing 連莊拉莊 streak (honbaCount)!
        eastRetains = (res.type === 'win' && res.winner === 0) || res.type === 'draw';
        room.honbaCount = eastRetains ? room.honbaCount + 1 : 0;
      } else {
        // HK Classic, HK New 18, SG/MY: Dealer retains on East win OR exhaustive draw!
        eastRetains = (res.type === 'win' && res.winner === 0) || res.type === 'draw';
      }
    }

    if (room.hand && !eastRetains) {
      const prev = room.seats;
      const rotated: Record<SeatIndex, SeatSlot> = {
        0: { ...prev[1], seat: 0 },
        1: { ...prev[2], seat: 1 },
        2: { ...prev[3], seat: 2 },
        3: { ...prev[0], seat: 3 },
      };
      room.seats = rotated;
      room.dealerRotations += 1;
      room.prevalentWindIndex = Math.floor(room.dealerRotations / 4) % 4;
    }

    room.loanSharkOffer = null;
    this.dealNewHand(room);
    this.broadcastRoom(room);
  }

  private dealNewHand(room: RoomRecord, seed?: string): void {
    this.clearTimers(room);
    room.handCount += 1;
    const prevalentWind: WindCode = WINDS[room.prevalentWindIndex]!;
    room.hand = createInitialHand({
      rulesetId: room.rulesetId,
      handNumber: room.handCount,
      prevalentWind,
      carryoverRiichiSticks: room.carryoverRiichiSticks,
      honbaCount: room.honbaCount,
      oramaLevel: room.oramaLevel,
      seed,
      now: Date.now(),
    });
    if (room.hand.diceRoll) {
      room.hand.diceRoll = { ...room.hand.diceRoll, rollerName: room.seats[0].name };
      room.lastDiceRoll = room.hand.diceRoll;
    }
    room.status = 'playing';
    room.appliedActionIds.clear();
    room.bluffCalledSeats = [];
    room.lastHandSettlementByGuest.clear();
    room.tableJoker = pickHandTableJoker(room.rulesetId, room.handCount);
    room.updatedAt = Date.now();
    this.scheduleAutomation(room);
  }

  submitAction(
    code: string,
    actor: GuestSession,
    action: PlayerAction,
    options?: { actionId?: string; expectedVersion?: number },
  ): RoomActionResult {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) {
      return { ok: false, error: 'Table not found.' };
    }
    if (!room.hand) {
      return { ok: false, error: 'No active hand in this room.' };
    }

    const seat = this.findSeatForGuest(room, actor.guestId);
    if (seat === null) {
      return { ok: false, error: 'You are not seated at this table.' };
    }

    // Idempotency guard: if this exact client actionId already succeeded, return current state cleanly
    if (options?.actionId && room.appliedActionIds.has(options.actionId)) {
      return { ok: true, duplicate: true, state: this.projectRoomForGuest(room, actor) };
    }

    // Each outstanding claim response bumps the version once. Other eligible
    // seats may still be acting on the snapshot that opened this same window.
    const expected = options?.expectedVersion;
    const claim = room.hand.phase === 'claim' ? room.hand.pendingClaim : null;
    const concurrentClaim = claim && claim.eligibleSeats.includes(seat) &&
      claim.responses[seat] === undefined && expected !== undefined &&
      Number.isInteger(expected) && expected < room.hand.version &&
      expected >= room.hand.version - Object.keys(claim.responses).length;
    if (expected !== undefined && expected !== room.hand.version && !concurrentClaim) {
      return {
        ok: false,
        error: 'Table state has moved on. Synced to latest turn.',
        state: this.projectRoomForGuest(room, actor),
      };
    }

    try {
      const nextHand = applyAction(room.hand, seat, action, Date.now(), {
        claimWindowMs: this.getEffectiveClaimWindowMs(room),
        seatScores: this.getSeatScores(room),
      });
      if (options?.actionId) {
        room.appliedActionIds.add(options.actionId);
      }
      this.commitHandTransition(room, nextHand);
      return { ok: true, state: this.projectRoomForGuest(room, actor) };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Illegal action.',
        state: this.projectRoomForGuest(room, actor),
      };
    }
  }

  private commitHandTransition(room: RoomRecord, nextHand: HandState): void {
    this.clearTimers(room);
    room.hand = nextHand;
    room.updatedAt = Date.now();

    if (nextHand.phase === 'finished') {
      room.status = 'hand_over';
      if (nextHand.result) {
        for (const s of [0, 1, 2, 3] as SeatIndex[]) {
          room.seats[s].score += nextHand.result.scoreDeltas[s];
        }
        if (room.rulesetId === 'riichi') {
          room.carryoverRiichiSticks =
            nextHand.result.type === 'draw' ? nextHand.riichiSticksOnTable : 0;
        }

        // Evaluate Balatro-style Per-Hand Table Joker Side-Bounty (pure side bonus, zero Mahjong fan mutation!)
        if (nextHand.result.type === 'win' && room.tableJoker) {
          const wSeat = nextHand.result.winner;
          const winnerHand = nextHand.players[wSeat];
          const winnerSlot = room.seats[wSeat];
          const scoresBefore = ([0, 1, 2, 3] as SeatIndex[]).map(
            (s) => room.seats[s].score - nextHand.result!.scoreDeltas[s],
          );
          const minBefore = Math.min(...scoresBefore);
          const maxBefore = Math.max(...scoresBefore);
          const wBefore = scoresBefore[wSeat]!;
          const allWinKinds = [
            ...winnerHand.concealed.map((t) => t.kind),
            ...winnerHand.melds.flatMap((m) => m.tiles.map((t) => t.kind)),
            nextHand.result.winningTile.kind,
          ];
          const wTracker = room.chaosStatsByKey.get(this.getSlotChaosKey(winnerSlot));
          let hitJoker = false;
          switch (room.tableJoker.id) {
            case 'red_dragon':
              hitJoker = allWinKinds.includes('C');
              break;
            case 'speed_demon':
              hitJoker = nextHand.wall.length >= 40;
              break;
            case 'chaotic_menace':
              hitJoker = (wTracker?.hitsDealt ?? 0) >= 2;
              break;
            case 'underdog_miracle':
              hitJoker = wBefore === minBefore && maxBefore > minBefore;
              break;
            case 'silent_assassin':
              hitJoker = winnerHand.melds.every((m) => m.type === 'kong_concealed');
              break;
            case 'final_lap_clutch':
              hitJoker = nextHand.wall.length <= 16;
              break;
            case 'leader_tax':
              hitJoker = wBefore === maxBefore && maxBefore > minBefore;
              break;
            case 'self_draw_magic':
              hitJoker = nextHand.result.winMethod === 'tsumo';
              break;
          }
          if (hitJoker) {
            if (room.integrityMode === 'backroom_chaos') {
              winnerSlot.score += room.tableJoker.bonusPoints;
            }
            room.tableJoker = {
              ...room.tableJoker,
              awardedToSeat: wSeat,
              awardedName: winnerSlot.name,
            };
            this.pushSystemOrBotChat(
              room,
              wSeat,
              `Table Bounty · ${room.tableJoker.title}`,
              room.integrityMode === 'backroom_chaos'
                ? `${winnerSlot.name} claimed ${room.tableJoker.title} for +${room.tableJoker.bonusPoints} pts.`
                : `${winnerSlot.name} fulfilled the ${room.tableJoker.title} parlor feat.`,
            );
          }
        }

        // Record entry into the session Score Ledger
        const res = nextHand.result;
        const ledgerEntry: HandLedgerEntry = {
          handNumber: nextHand.handNumber,
          prevalentWind: nextHand.prevalentWind,
          outcome: res.type,
          winnerName: res.type === 'win' ? room.seats[res.winner].name : null,
          loserName:
            res.type === 'win' && res.fromSeat !== null ? room.seats[res.fromSeat].name : null,
          method: res.type === 'win' ? res.winMethod : 'draw',
          scoreLabel:
            res.type === 'win'
              ? `${res.cappedFan} ${res.unitLabel}${res.tierLabel ? ` · ${res.tierLabel}` : ''}`
              : 'Draw',
          deltas: ([0, 1, 2, 3] as SeatIndex[]).map((s) => ({
            name: room.seats[s].name,
            delta: res.scoreDeltas[s],
            total: room.seats[s].score,
          })),
        };
        room.handLedger =
          room.handLedger.length >= 40
            ? [...room.handLedger.slice(room.handLedger.length - 39), ledgerEntry]
            : [...room.handLedger, ledgerEntry];

        // Enforce target match length: East-Wind Sprint (4 hands) in Parlor Stakes, or ORAMA-18 (8 hands)
        const rulesetTarget = getRulesetMeta(room.rulesetId).roundTargetHands;
        const effectiveTargetHands =
          rulesetTarget !== null
            ? rulesetTarget
            : room.integrityMode === 'parlor_stakes'
              ? 4
              : null;
        if (effectiveTargetHands !== null && room.handCount >= effectiveTargetHands) {
          room.matchComplete = true;
          room.rematchReadyGuests.clear();
          room.rematchDoubleGuests.clear();
        }

        // Track deal-ins across the match for Iron Wall clean defense bonus & settle persistent Bankroll + Seal RP!
        if (res.type === 'win' && res.fromSeat !== null) {
          const loserSlot = room.seats[res.fromSeat];
          if (loserSlot.kind === 'human' && loserSlot.guestId) {
            room.matchDealInsByGuest.set(
              loserSlot.guestId,
              (room.matchDealInsByGuest.get(loserSlot.guestId) ?? 0) + 1,
            );
          }
        }

        const seatBalances = { 0: STARTING_CHIP_BALANCE, 1: STARTING_CHIP_BALANCE, 2: STARTING_CHIP_BALANCE, 3: STARTING_CHIP_BALANCE } as Record<SeatIndex, number>;
        const humanSeatsList: SeatIndex[] = [];
        for (const s of [0, 1, 2, 3] as SeatIndex[]) {
          const slot = room.seats[s];
          if (slot.kind === 'human' && slot.guestId) {
            humanSeatsList.push(s);
            seatBalances[s] = this.lookupPlayerWallet?.(slot.guestId)?.balance ?? STARTING_CHIP_BALANCE;
          } else {
            seatBalances[s] = Math.max(STARTING_CHIP_BALANCE, getStakeTier(room.stakeTier).minBankroll * 2);
          }
        }

        const chipDeltas = computeHandChipSettlements({
          rulesetId: room.rulesetId,
          stakeTier: room.stakeTier,
          integrityMode: room.integrityMode,
          stakeMultiplier: room.stakeMultiplier,
          rawDeltas: res.scoreDeltas,
          seatBalances,
          winnerSeat: res.type === 'win' ? res.winner : null,
        });

        // Compute match placement (1..4) if match just ended
        const placementBySeat = {} as Record<SeatIndex, 1 | 2 | 3 | 4>;
        const rankedSeats = ([0, 1, 2, 3] as SeatIndex[]).sort(
          (a, b) => room.seats[b].score - room.seats[a].score,
        );
        rankedSeats.forEach((s, i) => {
          placementBySeat[s] = (i + 1) as 1 | 2 | 3 | 4;
        });

        if (this.settlePlayerHand) {
          for (const s of humanSeatsList) {
            const slot = room.seats[s];
            if (!slot.guestId) continue;
            const isWinner = res.type === 'win' && res.winner === s;
            const dealtIn = res.type === 'win' && res.fromSeat === s;
            const isTenpaiOnDraw =
              res.type === 'draw' && Boolean(res.tenpaiSeats?.includes(s));
            const opponents = ([0, 1, 2, 3] as SeatIndex[])
              .filter((o) => o !== s)
              .map((o) => {
                const oSlot = room.seats[o];
                const oId = oSlot.guestId ?? (oSlot.personaId ? `bot:${oSlot.personaId}` : `seat:${o}`);
                return {
                  id: oId,
                  name: oSlot.name,
                  wasWinner: res.type === 'win' && res.winner === o,
                  fedViewerRon: res.type === 'win' && res.winner === s && res.fromSeat === o,
                  viewerFedTheirRon: res.type === 'win' && res.winner === o && res.fromSeat === s,
                };
              });

            const settlement = this.settlePlayerHand(slot.guestId, {
              handNumber: nextHand.handNumber,
              chipDelta: chipDeltas[s],
              stakeTier: room.stakeTier,
              integrityMode: room.integrityMode,
              humanCount: humanSeatsList.length,
              outcome: res.type,
              isWinner,
              winMethod: res.type === 'win' ? res.winMethod : 'draw',
              dealtIn,
              isTenpaiOnDraw,
              cappedFan: res.type === 'win' ? res.cappedFan : undefined,
              fanNames: res.type === 'win' ? res.fans.map((f) => f.name) : undefined,
              wallRemaining: nextHand.wall.length,
              isMatchEnd: room.matchComplete,
              matchPlacement: room.matchComplete ? placementBySeat[s] : undefined,
              cleanDefenseMatch:
                room.matchComplete && (room.matchDealInsByGuest.get(slot.guestId) ?? 0) === 0,
              opponents,
            });
            if (settlement) {
              room.lastHandSettlementByGuest.set(slot.guestId, settlement);
            }
          }
        }

        // Persona Bot Banter & Uncle Seng 180° Chair Spin on Ron!
        if (res.type === 'win') {
          if (room.seats[res.winner].kind === 'bot') {
            this.emitBotBanter(room, res.winner, 'win', false);
          }
          if (res.fromSeat !== null && room.seats[res.fromSeat].kind === 'bot') {
            const loserSlot = room.seats[res.fromSeat];
            loserSlot.grudgeLevel = Math.min(5, (loserSlot.grudgeLevel ?? 0) + 1);
            this.emitBotBanter(room, res.fromSeat, 'fedRon', false);
            if (loserSlot.personaId === 'uncle_seng') {
              this.broadcastJson(room, {
                type: 'chaos_event',
                id: Date.now() + Math.random(),
                fromGuestId: 'bot:uncle_seng',
                fromName: loserSlot.name,
                fromSeat: res.fromSeat,
                targetSeat: res.fromSeat,
                kind: 'chair_spin',
                tileKind: null,
                timestamp: Date.now(),
              });
            }
          }
        }

        // Roaming 5th NPC Parlor Boss Loan Shark Offer (Backroom Chaos mode only — preserves Ranked Integrity!)
        const humanSeats = ([0, 1, 2, 3] as SeatIndex[]).filter((s) => room.seats[s].kind === 'human');
        if (room.integrityMode === 'backroom_chaos' && humanSeats.length > 0 && !room.matchComplete) {
          const sortedAll = ([0, 1, 2, 3] as SeatIndex[]).sort(
            (a, b) => room.seats[a].score - room.seats[b].score,
          );
          const lowestSeat = sortedAll[0]!;
          const highestSeat = sortedAll[3]!;
          const lowestSlot = room.seats[lowestSeat];
          if (
            lowestSlot.kind === 'human' &&
            !lowestSlot.hasMetalPot &&
            (lowestSlot.score <= getRulesetMeta(room.rulesetId).startingScore - 200 ||
              room.seats[highestSeat].score - lowestSlot.score >= 300)
          ) {
            room.loanSharkOffer = {
              id: `loan_${Date.now()}`,
              targetSeat: lowestSeat,
              amount: room.rulesetId === 'riichi' ? 5000 : 500,
              message: `Boss Ah Fatt slides over: "Need a quick +${room.rulesetId === 'riichi' ? '5,000' : '500'} pts bailout? Accept, and you wear my lucky Metal Pot hat!"`,
              expiresAt: Date.now() + 25_000,
              accepted: false,
            };
          }
        }

        // In pure Zero-Player AI Cage Match (4 bots), auto-deal next hand after 5.5s using authentic rotation/match reset
        const hasHumanSeated = ([0, 1, 2, 3] as SeatIndex[]).some((s) => room.seats[s].kind === 'human');
        if (room.mode === 'cage' && !hasHumanSeated) {
          room.botTimer = setTimeout(() => {
            const cur = this.rooms.get(room.code);
            if (!cur || cur.mode !== 'cage' || cur.hand?.phase !== 'finished') return;
            if (([0, 1, 2, 3] as SeatIndex[]).some((s) => cur.seats[s].kind === 'human')) return;
            this.advanceToNextHand(cur);
          }, 5500);
        }
      }
    } else {
      room.status = 'playing';
      this.scheduleAutomation(room);
    }

    this.broadcastRoom(room);
  }

  private scheduleAutomation(room: RoomRecord): void {
    if (this.paused.has(room.code)) return;
    const hand = room.hand;
    if (!hand || hand.phase === 'finished') return;

    const botDelay = this.getEffectiveBotDelayMs(room);

    // 1. If in discard phase: bot turn -> schedule bot; human turn -> schedule authoritative shot clock!
    if (hand.phase === 'discard') {
      const activeSlot = room.seats[hand.activeSeat];
      if (activeSlot.kind === 'bot') {
        room.botTimer = setTimeout(() => {
          room.botTimer = null;
          this.runBotStep(room.code);
        }, botDelay);
      } else if (activeSlot.kind === 'human') {
        const presetTurnMs = TURN_TIMER_PRESETS[room.turnTimerPreset]?.turnMs ?? 0;
        const durationMs =
          this.turnTimeoutMs !== undefined && presetTurnMs > 0
            ? this.turnTimeoutMs
            : presetTurnMs;
        if (durationMs > 0) {
          const now = Date.now();
          room.turnDurationMs = durationMs;
          room.turnDeadlineAt = now + durationMs;
          const expectedHandNum = hand.handNumber;
          const expectedVersion = hand.version;
          const expectedSeat = hand.activeSeat;
          room.turnTimer = setTimeout(() => {
            room.turnTimer = null;
            this.handleTurnTimeout(room.code, expectedHandNum, expectedVersion, expectedSeat);
          }, durationMs + 150);
        }
      }
      return;
    }

    // 2. If in claim phase -> schedule bot responses & claim expiration timer
    if (hand.phase === 'claim' && hand.pendingClaim) {
      const pc = hand.pendingClaim;
      const pendingBotSeat = pc.eligibleSeats.find(
        (s) => room.seats[s].kind === 'bot' && pc.responses[s] === undefined,
      );

      if (pendingBotSeat !== undefined) {
        // Claim-Window Tell Masking: subtle 260-440ms cadence beat unless test override botDelayMs is set
        const claimCadence =
          this.botDelayMs !== undefined ? Math.min(240, this.botDelayMs) : 260 + crypto.randomInt(180);
        room.botTimer = setTimeout(() => {
          room.botTimer = null;
          this.runBotStep(room.code);
        }, claimCadence);
      }

      const pendingHumanExists = pc.eligibleSeats.some(
        (s) => room.seats[s].kind === 'human' && pc.responses[s] === undefined,
      );

      if (pendingHumanExists) {
        const baseRemain = room.partyModifiers.blitzClock
          ? Math.min(5500, Math.max(1000, pc.deadlineAt - Date.now()))
          : Math.max(1000, pc.deadlineAt - Date.now());
        const remainingMs = this.claimTimeoutMs ?? baseRemain;
        room.claimTimer = setTimeout(() => {
          room.claimTimer = null;
          const current = this.rooms.get(room.code);
          if (!current?.hand || current.hand.phase !== 'claim') return;
          const expired = expirePendingClaim(current.hand, Date.now());
          this.commitHandTransition(current, expired);
        }, remainingMs);
      }
    }
  }

  private handleTurnTimeout(
    code: string,
    expectedHandNum: number,
    expectedVersion: number,
    expectedSeat: SeatIndex,
  ): void {
    const cur = this.rooms.get(code);
    if (
      !cur?.hand ||
      cur.hand.phase !== 'discard' ||
      cur.hand.handNumber !== expectedHandNum ||
      cur.hand.version !== expectedVersion ||
      cur.hand.activeSeat !== expectedSeat ||
      cur.seats[expectedSeat].kind !== 'human'
    ) {
      return;
    }
    const autoAction = getTimeoutDiscardAction(cur.hand, expectedSeat);
    if (!autoAction) return;
    try {
      const nextHand = applyAction(cur.hand, expectedSeat, autoAction, Date.now(), {
        claimWindowMs: this.getEffectiveClaimWindowMs(cur),
        seatScores: this.getSeatScores(cur),
      });
      this.commitHandTransition(cur, nextHand);
    } catch {
      // ignore race if state changed
    }
  }

  private runBotStep(code: string): void {
    const room = this.rooms.get(code);
    if (!room?.hand || room.hand.phase === 'finished') return;

    const hand = room.hand;
    const actionOpts = {
      claimWindowMs: this.getEffectiveClaimWindowMs(room),
      seatScores: this.getSeatScores(room),
    };

    if (hand.phase === 'discard') {
      const seat = hand.activeSeat;
      if (room.seats[seat].kind !== 'bot') return;
      const action = chooseBotAction(hand, seat, room.seats[seat].personaId, {
        seatScores: actionOpts.seatScores,
      });
      if (!action) return;
      try {
        const nextHand = applyAction(hand, seat, action, Date.now(), actionOpts);
        this.commitHandTransition(room, nextHand);
      } catch {
        // Safe fallback guarantees a bot edge-case can NEVER crash the Node server or wedge a room!
        const fallback = getTimeoutDiscardAction(hand, seat);
        if (fallback) {
          try {
            const nextHand = applyAction(hand, seat, fallback, Date.now(), actionOpts);
            this.commitHandTransition(room, nextHand);
          } catch {
            // ignore race if state changed
          }
        }
      }
      return;
    }

    if (hand.phase === 'claim' && hand.pendingClaim) {
      const pendingBotSeat = hand.pendingClaim.eligibleSeats.find(
        (s) => room.seats[s].kind === 'bot' && hand.pendingClaim!.responses[s] === undefined,
      );
      if (pendingBotSeat === undefined) return;
      const action = chooseBotAction(hand, pendingBotSeat, room.seats[pendingBotSeat].personaId, {
        seatScores: actionOpts.seatScores,
      });
      if (!action) return;
      try {
        const nextHand = applyAction(hand, pendingBotSeat, action, Date.now(), actionOpts);
        if (action.type === 'pong' || action.type === 'chow') {
          if (crypto.randomInt(100) < 42) {
            this.emitBotBanter(room, pendingBotSeat, 'pongOrChi', false);
          }
        }
        this.commitHandTransition(room, nextHand);
      } catch {
        try {
          const nextHand = applyAction(hand, pendingBotSeat, { type: 'pass' }, Date.now(), actionOpts);
          this.commitHandTransition(room, nextHand);
        } catch {
          // ignore race if state changed
        }
      }
    }
  }

  attachSocket(code: string, ws: WebSocket, guest: GuestSession): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return false;
    // Cancel any pending host disconnect grace timer if this guest reconnected within 7s!
    const grace = room.disconnectGraceTimers.get(guest.guestId);
    if (grace) {
      clearTimeout(grace);
      room.disconnectGraceTimers.delete(guest.guestId);
    }
    room.knownSpectators.add(guest.guestId);
    this.syncGuestNameInRoom(room, guest);
    room.sockets.set(ws, guest.guestId);
    // Send personalized snapshot to this client and update presence for others
    this.broadcastRoom(room);
    return true;
  }

  disconnectGuest(guestId: string): void {
    for (const room of this.rooms.values()) {
      for (const [socket, id] of room.sockets) {
        if (id !== guestId) continue;
        this.detachSocket(room.code, socket);
        socket.close(1008, 'Session changed. Refresh to reconnect.');
      }
    }
  }

  detachSocket(code: string, ws: WebSocket): void {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return;
    const guestId = room.sockets.get(ws);
    if (room.sockets.delete(ws)) {
      if (room.sockets.size === 0) room.updatedAt = Date.now();
      if (guestId && !this.isGuestConnected(room, guestId)) {
        if (room.mode === 'solo' && room.hostGuestId === guestId && room.status === 'playing') {
          this.clearTimers(room);
          this.paused.add(room.code);
        }
        // A player who has left must opt in again before another match can start.
        if (room.matchComplete) {
          room.rematchReadyGuests.delete(guestId);
          room.rematchDoubleGuests.delete(guestId);
        }
        // Clear any stuck live presence (drawing/grabbing/typing) immediately on disconnect!
        const seatIdx = this.findSeatForGuest(room, guestId);
        this.broadcastJson(room, {
          type: 'seat_presence',
          presence: {
            guestId,
            seat: seatIdx,
            name: seatIdx !== null ? room.seats[seatIdx].name : 'Player',
            activity: 'idle',
            detail: null,
            holdingProp: null,
            aimTargetSeat: null,
            updatedAt: Date.now(),
          },
        });
        // Give Voice, Screen Share, and Tab DJ a 7s grace window to survive momentary mobile 4G drops!
        const inVoice = room.voicePeers.has(guestId);
        const hostsMedia =
          (room.music.source === 'tab_stream' && room.music.djGuestId === guestId) ||
          (room.watch.source === 'screen_share' && room.watch.hostGuestId === guestId);
        if (inVoice || hostsMedia) {
          const existingGrace = room.disconnectGraceTimers.get(guestId);
          if (existingGrace) clearTimeout(existingGrace);
          const timer = setTimeout(() => {
            room.disconnectGraceTimers.delete(guestId);
            const cur = this.rooms.get(room.code);
            if (!cur || this.isGuestConnected(cur, guestId)) return;
            let cleared = false;
            if (cur.voicePeers.delete(guestId)) {
              this.broadcastJson(cur, { type: 'voice_peer_left', guestId });
              cleared = true;
            }
            if (cur.music.source === 'tab_stream' && cur.music.djGuestId === guestId) {
              cur.music = { ...createEmptyMusicState(), version: cur.music.version + 1 };
              cleared = true;
            }
            if (cur.watch.source === 'screen_share' && cur.watch.hostGuestId === guestId) {
              cur.watch = { ...createEmptyWatchState(), version: cur.watch.version + 1 };
              cleared = true;
            }
            if (cleared) this.broadcastRoom(cur);
          }, this.voiceGraceMs);
          room.disconnectGraceTimers.set(guestId, timer);
        }
      }
      this.broadcastRoom(room);
    }
  }

  /** Set a shared Spotify, Spotify Jam, SoundCloud, YouTube, Live Tab Stream, or Ambient Radio track */
  setRoomMusic(
    code: string,
    actor: GuestSession,
    input: {
      url?: string;
      presetId?: AmbientPresetId;
      title?: string;
      source?: 'tab_stream';
    },
  ): { ok: boolean; error?: string; state?: ClientRoomState } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { ok: false, error: 'Table not found.' };
    if (!this.isRoomParticipant(room, actor.guestId)) {
      return { ok: false, error: 'Only seated players can change table music.' };
    }

    const now = Date.now();

    if (input.source === 'tab_stream') {
      room.music = {
        source: 'tab_stream',
        url: '',
        title: input.title?.trim() || `${actor.name}’s Live Music Tab`,
        djGuestId: actor.guestId,
        isPlaying: true,
        positionSec: 0,
        startedAt: now,
        updatedBy: actor.name,
        version: room.music.version + 1,
      };
      room.updatedAt = now;
      this.broadcastRoom(room);
      return { ok: true, state: this.projectRoomForGuest(room, actor) };
    }

    if (input.presetId && input.presetId in AMBIENT_TITLES) {
      room.music = {
        source: 'ambient',
        url: '',
        presetId: input.presetId,
        title: input.title?.trim() || AMBIENT_TITLES[input.presetId],
        isPlaying: true,
        positionSec: 0,
        startedAt: now,
        updatedBy: actor.name,
        version: room.music.version + 1,
      };
      room.updatedAt = now;
      this.broadcastRoom(room);
      return { ok: true, state: this.projectRoomForGuest(room, actor) };
    }

    if (typeof input.url === 'string' && input.url.trim().length > 0) {
      const parsed = parseMusicUrl(input.url);
      if (!parsed) {
        return {
          ok: false,
          error: 'Paste an https:// Spotify, Spotify Jam, SoundCloud, or YouTube link — or stream your music tab directly.',
        };
      }
      room.music = {
        source: parsed.source,
        url: parsed.url,
        title: input.title?.trim().slice(0, 64) || parsed.fallbackTitle,
        isPlaying: true,
        positionSec: 0,
        startedAt: now,
        updatedBy: actor.name,
        version: room.music.version + 1,
      };
      room.updatedAt = now;
      this.broadcastRoom(room);
      return { ok: true, state: this.projectRoomForGuest(room, actor) };
    }

    return { ok: false, error: 'Provide a Spotify/SoundCloud/YouTube URL or choose a station.' };
  }

  /** Synchronized play / pause / seek / stop for the entire room */
  controlRoomMusic(
    code: string,
    actor: GuestSession,
    command: 'play' | 'pause' | 'seek' | 'stop',
    positionSec?: number,
  ): { ok: boolean; error?: string; state?: ClientRoomState } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { ok: false, error: 'Table not found.' };
    if (!this.isRoomParticipant(room, actor.guestId)) {
      return { ok: false, error: 'Only seated players can control table music.' };
    }

    const now = Date.now();
    const cur = room.music;
    const elapsedSec = cur.isPlaying ? Math.max(0, (now - cur.startedAt) / 1000) : 0;
    const livePos = cur.positionSec + elapsedSec;

    if (command === 'stop') {
      room.music = {
        ...createEmptyMusicState(),
        updatedBy: actor.name,
        version: cur.version + 1,
      };
    } else if (cur.source === 'none') {
      return { ok: false, error: 'No track loaded yet.' };
    } else if (command === 'pause') {
      room.music = {
        ...cur,
        isPlaying: false,
        positionSec: positionSec !== undefined && Number.isFinite(positionSec) ? Math.max(0, positionSec) : livePos,
        startedAt: now,
        updatedBy: actor.name,
        version: cur.version + 1,
      };
    } else if (command === 'play') {
      room.music = {
        ...cur,
        isPlaying: true,
        positionSec:
          positionSec !== undefined && Number.isFinite(positionSec)
            ? Math.max(0, positionSec)
            : cur.isPlaying
              ? livePos
              : cur.positionSec,
        startedAt: now,
        updatedBy: actor.name,
        version: cur.version + 1,
      };
    } else if (command === 'seek') {
      const target = positionSec !== undefined && Number.isFinite(positionSec) ? Math.max(0, positionSec) : 0;
      room.music = {
        ...cur,
        positionSec: target,
        startedAt: now,
        updatedBy: actor.name,
        version: cur.version + 1,
      };
    }

    room.updatedAt = now;
    this.broadcastRoom(room);
    return { ok: true, state: this.projectRoomForGuest(room, actor) };
  }

  joinVoice(code: string, guest: GuestSession, muted = false): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !this.isRoomMemberOrSpectator(room, guest.guestId)) return false;
    room.voicePeers.set(guest.guestId, {
      guestId: guest.guestId,
      name: guest.name,
      muted,
    });
    this.broadcastRoom(room);
    return true;
  }

  leaveVoice(code: string, guest: GuestSession): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return false;
    if (room.voicePeers.delete(guest.guestId)) {
      this.broadcastJson(room, { type: 'voice_peer_left', guestId: guest.guestId });
      this.broadcastRoom(room);
    }
    return true;
  }

  setVoiceMute(code: string, guest: GuestSession, muted: boolean): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return false;
    const existing = room.voicePeers.get(guest.guestId);
    if (!existing) return false;
    existing.muted = muted;
    this.broadcastRoom(room);
    return true;
  }

  /** Relay WebRTC offer / answer / ICE candidate strictly to a peer in the same room */
  relayVoiceSignal(
    code: string,
    fromGuest: GuestSession,
    toGuestId: string,
    signal: unknown,
  ): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return false;
    if (!room.voicePeers.has(fromGuest.guestId) || !room.voicePeers.has(toGuestId)) {
      return false;
    }
    const payload = JSON.stringify({
      type: 'voice_signal',
      fromGuestId: fromGuest.guestId,
      fromName: fromGuest.name,
      signal,
    });
    let delivered = false;
    for (const [ws, gid] of room.sockets.entries()) {
      if (gid === toGuestId && ws.readyState === 1) {
        try {
          ws.send(payload);
          delivered = true;
        } catch {
          // ignore broken pipe
        }
      }
    }
    return delivered;
  }

  /**
   * Low-bandwidth 16kHz µ-law WebSocket Voice Audio Relay fallback.
   * Guarantees crystal-clear voice across strict 4G CGNAT / Symmetric NATs even without an external TURN server!
   */
  relayVoiceAudio(
    code: string,
    fromGuest: GuestSession,
    data: string,
    sampleRate = 16000,
  ): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return false;
    if (!room.voicePeers.has(fromGuest.guestId)) return false;
    if (!data || data.length > 16000) return false;

    const sr = Number.isFinite(sampleRate) ? Math.min(48000, Math.max(8000, Math.round(sampleRate))) : 16000;
    const payload = JSON.stringify({
      type: 'voice_audio',
      fromGuestId: fromGuest.guestId,
      data,
      sr,
    });

    let delivered = false;
    for (const [ws, gid] of room.sockets.entries()) {
      if (gid !== fromGuest.guestId && room.voicePeers.has(gid) && ws.readyState === 1) {
        try {
          ws.send(payload);
          delivered = true;
        } catch {
          // ignore
        }
      }
    }
    return delivered;
  }

  /** Relay WebRTC offer / answer / ICE candidate for Live Tab DJ music streaming inside the same room */
  relayMusicSignal(
    code: string,
    fromGuest: GuestSession,
    toGuestId: string,
    signal: unknown,
  ): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !this.isRoomMemberOrSpectator(room, fromGuest.guestId)) return false;
    const sigKind = (signal as { kind?: string } | null)?.kind;
    if (sigKind === 'offer' && room.music.djGuestId !== fromGuest.guestId) {
      return false;
    }
    const payload = JSON.stringify({
      type: 'music_signal',
      fromGuestId: fromGuest.guestId,
      fromName: fromGuest.name,
      signal,
    });
    let delivered = false;
    for (const [ws, gid] of room.sockets.entries()) {
      if (gid === toGuestId && ws.readyState === 1) {
        try {
          ws.send(payload);
          delivered = true;
        } catch {
          // ignore
        }
      }
    }
    return delivered;
  }

  /** Broadcast a listener request to the active Tab DJ so late-joiners immediately receive the stream */
  requestMusicStream(code: string, listener: GuestSession): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || room.music.source !== 'tab_stream' || !room.music.djGuestId) return false;
    if (room.music.djGuestId === listener.guestId) return false;
    return this.relayMusicSignal(code, listener, room.music.djGuestId, { kind: 'request_stream' });
  }

  /** Set Watch Together YouTube video or Live Screen Share for the room */
  setRoomWatch(
    code: string,
    actor: GuestSession,
    input: { url?: string; source?: 'screen_share'; title?: string },
  ): { ok: boolean; error?: string; state?: ClientRoomState } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { ok: false, error: 'Table not found.' };
    if (!this.isRoomParticipant(room, actor.guestId)) {
      return { ok: false, error: 'Only seated players can start Watch Together.' };
    }

    const now = Date.now();
    if (input.source === 'screen_share') {
      room.watch = {
        source: 'screen_share',
        url: '',
        title: input.title?.trim().slice(0, 64) || `${actor.name}’s Screen`,
        hostGuestId: actor.guestId,
        isPlaying: true,
        positionSec: 0,
        startedAt: now,
        updatedBy: actor.name,
        version: room.watch.version + 1,
      };
      room.updatedAt = now;
      this.broadcastRoom(room);
      return { ok: true, state: this.projectRoomForGuest(room, actor) };
    }

    if (typeof input.url === 'string' && input.url.trim().length > 0) {
      const parsed = parseWatchYouTubeUrl(input.url);
      if (!parsed) {
        return {
          ok: false,
          error: 'Paste a valid https:// YouTube URL to watch together, or click Share Screen.',
        };
      }
      room.watch = {
        source: 'youtube',
        url: parsed.url,
        title: input.title?.trim().slice(0, 64) || parsed.fallbackTitle,
        isPlaying: true,
        positionSec: 0,
        startedAt: now,
        updatedBy: actor.name,
        version: room.watch.version + 1,
      };
      room.updatedAt = now;
      this.broadcastRoom(room);
      return { ok: true, state: this.projectRoomForGuest(room, actor) };
    }

    return { ok: false, error: 'Provide a YouTube link or start a Screen Share.' };
  }

  /** Synced Play / Pause / Seek / Stop for Watch Together */
  controlRoomWatch(
    code: string,
    actor: GuestSession,
    command: 'play' | 'pause' | 'seek' | 'stop',
    positionSec?: number,
  ): { ok: boolean; error?: string; state?: ClientRoomState } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { ok: false, error: 'Table not found.' };
    if (!this.isRoomParticipant(room, actor.guestId)) {
      return { ok: false, error: 'Only seated players can control Watch Together.' };
    }

    const now = Date.now();
    const cur = room.watch;
    const elapsedSec = cur.isPlaying ? Math.max(0, (now - cur.startedAt) / 1000) : 0;
    const livePos = cur.positionSec + elapsedSec;

    if (command === 'stop') {
      room.watch = {
        ...createEmptyWatchState(),
        updatedBy: actor.name,
        version: cur.version + 1,
      };
    } else if (cur.source === 'none') {
      return { ok: false, error: 'Nothing is playing in Watch Together.' };
    } else if (command === 'pause') {
      room.watch = {
        ...cur,
        isPlaying: false,
        positionSec: positionSec !== undefined && Number.isFinite(positionSec) ? Math.max(0, positionSec) : livePos,
        startedAt: now,
        updatedBy: actor.name,
        version: cur.version + 1,
      };
    } else if (command === 'play') {
      room.watch = {
        ...cur,
        isPlaying: true,
        positionSec:
          positionSec !== undefined && Number.isFinite(positionSec)
            ? Math.max(0, positionSec)
            : cur.isPlaying
              ? livePos
              : cur.positionSec,
        startedAt: now,
        updatedBy: actor.name,
        version: cur.version + 1,
      };
    } else if (command === 'seek') {
      const target = positionSec !== undefined && Number.isFinite(positionSec) ? Math.max(0, positionSec) : 0;
      room.watch = {
        ...cur,
        positionSec: target,
        startedAt: now,
        updatedBy: actor.name,
        version: cur.version + 1,
      };
    }

    room.updatedAt = now;
    this.broadcastRoom(room);
    return { ok: true, state: this.projectRoomForGuest(room, actor) };
  }

  /** Relay WebRTC video/audio offer/answer/ICE for Watch Together Live Screen Share */
  relayWatchSignal(
    code: string,
    fromGuest: GuestSession,
    toGuestId: string,
    signal: unknown,
  ): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !this.isRoomMemberOrSpectator(room, fromGuest.guestId)) return false;
    const sigKind = (signal as { kind?: string } | null)?.kind;
    if (sigKind === 'offer' && room.watch.hostGuestId !== fromGuest.guestId) {
      return false;
    }
    const payload = JSON.stringify({
      type: 'watch_signal',
      fromGuestId: fromGuest.guestId,
      fromName: fromGuest.name,
      signal,
    });
    let delivered = false;
    for (const [ws, gid] of room.sockets.entries()) {
      if (gid === toGuestId && ws.readyState === 1) {
        try {
          ws.send(payload);
          delivered = true;
        } catch {
          // ignore
        }
      }
    }
    return delivered;
  }

  requestWatchStream(code: string, viewer: GuestSession): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || room.watch.source !== 'screen_share' || !room.watch.hostGuestId) return false;
    if (room.watch.hostGuestId === viewer.guestId) return false;
    return this.relayWatchSignal(code, viewer, room.watch.hostGuestId, { kind: 'request_stream' });
  }

  /** Ephemeral Table Chat message — works for seated players, lobby guests, AND live spectators! */
  addChatMessage(code: string, sender: GuestSession, rawText: string): { ok: boolean; reason?: 'not_found' | 'forbidden' | 'empty' } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { ok: false, reason: 'not_found' };
    if (!this.isRoomMemberOrSpectator(room, sender.guestId)) {
      return { ok: false, reason: 'forbidden' };
    }
    const text = rawText.trim().slice(0, 200);
    if (!text) return { ok: false, reason: 'empty' };

    const msg: ChatMessage = {
      id: room.nextChatId,
      guestId: sender.guestId,
      name: sender.name,
      seat: this.findSeatForGuest(room, sender.guestId),
      text,
      timestamp: Date.now(),
    };
    room.nextChatId += 1;
    room.chatMessages =
      room.chatMessages.length >= 50
        ? [...room.chatMessages.slice(room.chatMessages.length - 49), msg]
        : [...room.chatMessages, msg];
    room.updatedAt = Date.now();
    this.broadcastRoom(room);
    return { ok: true };
  }

  /** Ephemeral quick Mahjong reaction bubble above player seat (with 3.5s anti-spam cooldown) */
  broadcastReaction(code: string, sender: GuestSession, emoji: string, label: string): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !this.isRoomMemberOrSpectator(room, sender.guestId)) return false;
    const now = Date.now();
    const prevAt = room.lastReactionByGuest.get(sender.guestId) ?? 0;
    if (now - prevAt < 3500) return false;
    const cleanEmoji = emoji.trim().slice(0, 8);
    const cleanLabel = label.trim().slice(0, 24);
    if (!cleanEmoji && !cleanLabel) return false;
    room.lastReactionByGuest.set(sender.guestId, now);
    this.broadcastJson(room, {
      type: 'table_reaction',
      id: now + Math.random(),
      guestId: sender.guestId,
      seat: this.findSeatForGuest(room, sender.guestId),
      name: sender.name,
      emoji: cleanEmoji,
      label: cleanLabel,
    });
    return true;
  }

  /** Trigger a Live Parlor Raid event (Police Raid / Blackout / Musical Chairs / Fall Guys Hot Potato Bomb!) */
  triggerParlorRaid(
    code: string,
    actor: GuestSession,
    kind: 'police_raid' | 'blackout' | 'musical_chairs' | 'hot_bomb',
  ): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !this.isRoomMemberOrSpectator(room, actor.guestId)) return false;
    const now = Date.now();
    if (room.activeRaid && now < room.activeRaid.endsAt) return false;
    if (room.lastRaidAt > 0 && now - room.lastRaidAt < 25_000) return false;
    room.lastRaidAt = now;
    const durationMs =
      kind === 'police_raid'
        ? 5200
        : kind === 'blackout'
          ? 11000
          : kind === 'hot_bomb'
            ? 8500 + crypto.randomInt(2600)
            : 4500;
    const actorSeat = this.findSeatForGuest(room, actor.guestId);
    const starterSeat: SeatIndex =
      kind === 'hot_bomb'
        ? actorSeat !== null
          ? (((actorSeat + 1 + crypto.randomInt(3)) % 4) as SeatIndex)
          : (crypto.randomInt(4) as SeatIndex)
        : 0;

    const raid: ParlorRaidState = {
      id: `raid_${now}`,
      kind,
      startedAt: now,
      endsAt: now + durationMs,
      hiddenSeats: [],
      triggeredBy: actor.name,
      ...(kind === 'hot_bomb'
        ? {
            bombHolderSeat: starterSeat,
            bombPassCount: 0,
            bombLockedUntil: now + 350,
          }
        : {}),
    };
    room.activeRaid = raid;

    const label =
      kind === 'police_raid'
        ? '🚨 POLICE RAID!! Hide your tiles & drink tea in 5s!'
        : kind === 'blackout'
          ? '💡 FUSE BLEW!! Kowloon Parlor Blackout — Flashlights ON!'
          : kind === 'hot_bomb'
            ? `💣 HOT POTATO BOMB!! ${room.seats[starterSeat].name} is holding the live bomb — PASS IT FAST!!`
            : '🪑 MUSICAL CHAIRS!! Everyone scramble!';
    this.pushSystemOrBotChat(room, null, '🚨 Parlor Event', label);
    this.broadcastRoom(room);

    if (room.raidTimer) {
      clearTimeout(room.raidTimer);
      room.raidTimer = null;
    }
    if (room.raidBombBotTimer) {
      clearTimeout(room.raidBombBotTimer);
      room.raidBombBotTimer = null;
    }

    if (kind === 'hot_bomb') {
      this.scheduleHotBombBotPass(room, raid.id);
    }

    room.raidTimer = setTimeout(() => {
      const cur = this.rooms.get(room.code);
      if (!cur || cur.activeRaid?.id !== raid.id) return;
      if (cur.raidBombBotTimer) {
        clearTimeout(cur.raidBombBotTimer);
        cur.raidBombBotTimer = null;
      }
      if (raid.kind === 'police_raid') {
        const caughtNames: string[] = [];
        for (const s of [0, 1, 2, 3] as SeatIndex[]) {
          const slot = cur.seats[s];
          if (slot.kind === 'human' && !cur.activeRaid.hiddenSeats.includes(s)) {
            const fine = cur.rulesetId === 'riichi' ? 500 : 50;
            if (cur.integrityMode === 'backroom_chaos') {
              slot.score = cur.rulesetId === 'orama-18' ? Math.max(0, slot.score - fine) : slot.score - fine;
            }
            caughtNames.push(slot.name);
          }
        }
        this.pushSystemOrBotChat(
          cur,
          null,
          'Inspector Lam',
          caughtNames.length > 0
            ? cur.integrityMode === 'backroom_chaos'
              ? `Caught ${caughtNames.join(', ')} holding tiles during the sweep (-${cur.rulesetId === 'riichi' ? '500' : '50'} pts).`
              : `Caught ${caughtNames.join(', ')} holding tiles during the parlor sweep.`
            : 'Nothing but oolong tea here. Carry on.',
        );
      } else if (raid.kind === 'hot_bomb' && cur.activeRaid.bombHolderSeat !== undefined) {
        const boomSeat = cur.activeRaid.bombHolderSeat;
        const victim = cur.seats[boomSeat];
        const penalty = cur.rulesetId === 'riichi' ? 600 : 90;
        const share = cur.rulesetId === 'riichi' ? 200 : 30;
        if (cur.integrityMode === 'backroom_chaos') {
          victim.score =
            cur.rulesetId === 'orama-18'
              ? Math.max(0, victim.score - penalty)
              : victim.score - penalty;
          for (const s of [0, 1, 2, 3] as SeatIndex[]) {
            if (s !== boomSeat) {
              cur.seats[s].score += share;
            }
          }
        }
        this.broadcastJson(cur, {
          type: 'chaos_event',
          id: Date.now() + Math.random(),
          fromGuestId: 'parlor:bomb',
          fromName: 'Firecracker Parcel',
          fromSeat: boomSeat,
          targetSeat: boomSeat,
          kind: 'hot_bomb_boom',
          tileKind: null,
          rantText:
            cur.integrityMode === 'backroom_chaos'
              ? `${victim.name} held the fuse too long (-${penalty} pts).`
              : `${victim.name} held the firecracker parcel when the fuse ran out.`,
          timestamp: Date.now(),
        });
        this.pushSystemOrBotChat(
          cur,
          boomSeat,
          'Firecracker',
          cur.integrityMode === 'backroom_chaos'
            ? `${victim.name} held the fuse to zero (-${penalty} pts split among survivors).`
            : `${victim.name} got singed by the firecracker parcel.`,
        );
      }
      cur.activeRaid = null;
      cur.raidTimer = null;
      this.broadcastRoom(cur);
    }, durationMs);

    return true;
  }

  /** Pass the sizzling Fall Guys Hot Potato Bomb onto another seat! */
  passRaidBomb(code: string, actor: GuestSession, targetSeat: SeatIndex): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !room.activeRaid || room.activeRaid.kind !== 'hot_bomb') return false;
    const fromSeat = this.findSeatForGuest(room, actor.guestId);
    if (fromSeat === null || room.activeRaid.bombHolderSeat !== fromSeat) return false;
    if (![0, 1, 2, 3].includes(targetSeat) || targetSeat === fromSeat) return false;
    const now = Date.now();
    if (room.activeRaid.bombLockedUntil && now < room.activeRaid.bombLockedUntil) return false;
    return this.executeBombTransfer(room, fromSeat, targetSeat, actor.guestId, actor.name);
  }

  private executeBombTransfer(
    room: RoomRecord,
    fromSeat: SeatIndex,
    targetSeat: SeatIndex,
    fromGuestId: string,
    fromName: string,
  ): boolean {
    if (!room.activeRaid || room.activeRaid.kind !== 'hot_bomb') return false;
    const now = Date.now();
    room.activeRaid = {
      ...room.activeRaid,
      bombHolderSeat: targetSeat,
      bombPassCount: (room.activeRaid.bombPassCount ?? 0) + 1,
      bombLockedUntil: now + 500,
    };
    this.broadcastJson(room, {
      type: 'chaos_event',
      id: now + Math.random(),
      fromGuestId,
      fromName,
      fromSeat,
      targetSeat,
      kind: 'hot_bomb_toss',
      tileKind: null,
      rantText: `💣 ${fromName} chucked the bomb at ${room.seats[targetSeat].name}!!`,
      timestamp: now,
    });
    this.broadcastRoom(room);
    this.scheduleHotBombBotPass(room, room.activeRaid.id);
    return true;
  }

  private scheduleHotBombBotPass(room: RoomRecord, raidId: string): void {
    if (room.raidBombBotTimer) {
      clearTimeout(room.raidBombBotTimer);
      room.raidBombBotTimer = null;
    }
    const holder = room.activeRaid?.bombHolderSeat;
    if (holder === undefined || room.seats[holder].kind !== 'bot') return;
    const delay = 850 + crypto.randomInt(750);
    room.raidBombBotTimer = setTimeout(() => {
      const cur = this.rooms.get(room.code);
      if (!cur || cur.activeRaid?.id !== raidId || cur.activeRaid.bombHolderSeat !== holder) return;
      const others = ([0, 1, 2, 3] as SeatIndex[]).filter((s) => s !== holder);
      const humans = others.filter((s) => cur.seats[s].kind === 'human');
      const target =
        humans.length > 0 && crypto.randomInt(100) < 55
          ? humans[crypto.randomInt(humans.length)]!
          : others[crypto.randomInt(others.length)]!;
      const botSlot = cur.seats[holder];
      this.executeBombTransfer(
        cur,
        holder,
        target,
        `bot:${botSlot.personaId ?? holder}`,
        botSlot.name,
      );
    }, delay);
  }

  /** Liar's Bar / Buckshot Roulette: Start a synced 6-Chamber Parlor Roulette Showdown! */
  startParlorRoulette(code: string, actor: GuestSession): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !this.isRoomMemberOrSpectator(room, actor.guestId)) return false;
    if (room.roulette && !room.roulette.finished) return false;
    const now = Date.now();
    const actorSeat = this.findSeatForGuest(room, actor.guestId) ?? 0;
    const pot = room.rulesetId === 'riichi' ? 1000 : 100;
    room.rouletteLiveIndex = crypto.randomInt(6);
    room.rouletteSeq += 1;
    room.roulette = {
      id: `roul_${now}`,
      chambersTotal: 6,
      currentIndex: 0,
      turnSeat: actorSeat,
      pot,
      turnDeadlineAt: now + 7000,
      startedBy: actor.name,
      finished: false,
      lastShot: null,
    };
    this.pushSystemOrBotChat(
      room,
      actorSeat,
      '🎲 Parlor Roulette',
      `${actor.name} slammed a 6-chamber cartoon revolver on the table! 1 Live, 5 Blanks — Pot: ${pot} pts!`,
    );
    this.broadcastRoom(room);
    this.scheduleRouletteTurn(room, room.roulette.id);
    return true;
  }

  /** Pull the cartoon revolver trigger on yourself (courage bonus!) OR aim at an opponent (Buckshot mind-game!) */
  pullRouletteTrigger(code: string, actor: GuestSession, target: SeatIndex | 'self'): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !room.roulette || room.roulette.finished) return false;
    const seat = this.findSeatForGuest(room, actor.guestId);
    if (seat === null || seat !== room.roulette.turnSeat) return false;
    const targetSeat: SeatIndex =
      target === 'self'
        ? seat
        : [0, 1, 2, 3].includes(target)
          ? target
          : seat;
    return this.executeRoulettePull(room, seat, targetSeat);
  }

  private executeRoulettePull(
    room: RoomRecord,
    actorSeat: SeatIndex,
    targetSeat: SeatIndex,
  ): boolean {
    const r = room.roulette;
    if (!r || r.finished) return false;
    if (room.rouletteTimer) {
      clearTimeout(room.rouletteTimer);
      room.rouletteTimer = null;
    }

    const now = Date.now();
    const wasLive = r.currentIndex === room.rouletteLiveIndex || r.currentIndex >= r.chambersTotal - 1;
    const actorSlot = room.seats[actorSeat];
    const targetSlot = room.seats[targetSeat];
    const isSelf = targetSeat === actorSeat;
    const riichiMult = room.rulesetId === 'riichi' ? 10 : 1;
    let delta = 0;

    const allowChaosScore = room.integrityMode === 'backroom_chaos';
    if (wasLive) {
      const hitLoss = 150 * riichiMult;
      const gain = isSelf ? 50 * riichiMult : r.pot + hitLoss;
      if (allowChaosScore) {
        targetSlot.score =
          room.rulesetId === 'orama-18'
            ? Math.max(0, targetSlot.score - hitLoss)
            : targetSlot.score - hitLoss;
        if (isSelf) {
          for (const s of [0, 1, 2, 3] as SeatIndex[]) {
            if (s !== actorSeat) room.seats[s].score += gain;
          }
          delta = -hitLoss;
        } else {
          actorSlot.score += gain;
          delta = gain;
        }
      }

      room.rouletteSeq += 1;
      room.roulette = {
        ...r,
        finished: true,
        lastShot: {
          seq: room.rouletteSeq,
          actorSeat,
          actorName: actorSlot.name,
          targetSeat,
          targetName: targetSlot.name,
          wasLive: true,
          delta,
        },
      };

      const msg = isSelf
        ? `💥 BANG!! ${actorSlot.name} pulled the LIVE shell (-${hitLoss} pts)!!`
        : `💥 BULLSEYE!! ${actorSlot.name} blasted ${targetSlot.name} with the LIVE shell (+${gain} pts)!!`;
      this.broadcastJson(room, {
        type: 'chaos_event',
        id: now + Math.random(),
        fromGuestId: actorSlot.guestId ?? `bot:${actorSlot.personaId ?? actorSeat}`,
        fromName: actorSlot.name,
        fromSeat: actorSeat,
        targetSeat,
        kind: 'roulette_boom',
        tileKind: null,
        rantText: msg,
        timestamp: now,
      });
      this.pushSystemOrBotChat(room, targetSeat, '🔫 ROULETTE BOOM!', msg);
      this.broadcastRoom(room);

      const finishedId = r.id;
      room.rouletteTimer = setTimeout(() => {
        const cur = this.rooms.get(room.code);
        if (!cur || cur.roulette?.id !== finishedId) return;
        cur.roulette = null;
        cur.rouletteTimer = null;
        this.broadcastRoom(cur);
      }, 2800);
      return true;
    }

    // BLANK chamber!
    if (allowChaosScore) {
      if (isSelf) {
        const courage = 50 * riichiMult;
        actorSlot.score += courage;
        delta = courage;
      } else {
        const backfire = 100 * riichiMult;
        actorSlot.score =
          room.rulesetId === 'orama-18'
            ? Math.max(0, actorSlot.score - backfire)
            : actorSlot.score - backfire;
        delta = -backfire;
      }
    }

    const nextIndex = r.currentIndex + 1;
    const nextTurn = ((actorSeat + 1) % 4) as SeatIndex;
    room.rouletteSeq += 1;
    room.roulette = {
      ...r,
      currentIndex: nextIndex,
      turnSeat: nextTurn,
      pot: r.pot + 25 * riichiMult,
      turnDeadlineAt: now + 7000,
      lastShot: {
        seq: room.rouletteSeq,
        actorSeat,
        actorName: actorSlot.name,
        targetSeat,
        targetName: targetSlot.name,
        wasLive: false,
        delta,
      },
    };

    const clickMsg = isSelf
      ? `😮‍💨 *CLICK!* ${actorSlot.name} survived! (+${delta} pts) — ${r.chambersTotal - nextIndex} shells left!`
      : `🤡 *CLICK!* ${actorSlot.name} shot a BLANK at ${targetSlot.name} (${delta} pts backfire)!`;
    this.broadcastJson(room, {
      type: 'chaos_event',
      id: now + Math.random(),
      fromGuestId: actorSlot.guestId ?? `bot:${actorSlot.personaId ?? actorSeat}`,
      fromName: actorSlot.name,
      fromSeat: actorSeat,
      targetSeat,
      kind: 'roulette_click',
      tileKind: null,
      rantText: clickMsg,
      timestamp: now,
    });
    this.broadcastRoom(room);
    this.scheduleRouletteTurn(room, r.id);
    return true;
  }

  private scheduleRouletteTurn(room: RoomRecord, rouletteId: string): void {
    if (room.rouletteTimer) {
      clearTimeout(room.rouletteTimer);
      room.rouletteTimer = null;
    }
    const r = room.roulette;
    if (!r || r.id !== rouletteId || r.finished) return;
    const turnSlot = room.seats[r.turnSeat];
    const delay = turnSlot.kind === 'bot' ? 1450 : 7000;
    room.rouletteTimer = setTimeout(() => {
      const cur = this.rooms.get(room.code);
      if (!cur || cur.roulette?.id !== rouletteId || cur.roulette.finished) return;
      const actorSeat = cur.roulette.turnSeat;
      let targetSeat: SeatIndex = actorSeat;
      // Bots cheekily aim at an opponent when odds get spicy (<= 3 chambers left)!
      const remaining = cur.roulette.chambersTotal - cur.roulette.currentIndex;
      if (cur.seats[actorSeat].kind === 'bot' && remaining <= 3 && crypto.randomInt(100) < 40) {
        const others = ([0, 1, 2, 3] as SeatIndex[]).filter((s) => s !== actorSeat);
        targetSeat = others[crypto.randomInt(others.length)]!;
      }
      this.executeRoulettePull(cur, actorSeat, targetSeat);
    }, delay);
  }

  /** Liar's Bar / Among Us Spotlight: Call out whether an opponent is Tenpai (1 tile from winning) — NEVER leaks tiles! */
  callTenpaiBluff(
    code: string,
    actor: GuestSession,
    targetSeat: SeatIndex,
    claim: 'tenpai' | 'bluff',
  ): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !room.hand || room.hand.phase === 'finished') return false;
    // Tenpai Bluff Call is Backroom Chaos only (protects Ranked Parlor Stakes integrity & privacy!)
    if (room.integrityMode !== 'backroom_chaos') return false;
    if (room.hand.turnNumber < 4) return false;
    const callerSeat = this.findSeatForGuest(room, actor.guestId);
    if (callerSeat === null || callerSeat === targetSeat) return false;
    if (![0, 1, 2, 3].includes(targetSeat)) return false;
    if (room.bluffCalledSeats.includes(callerSeat)) return false;

    const targetHand = room.hand.players[targetSeat];
    if (targetHand.isRiichi) return false;

    room.bluffCalledSeats = [...room.bluffCalledSeats, callerSeat];

    // Check Tenpai strictly server-side (zero hidden tiles ever exposed!) — including PB ORAMA wildcards!
    let isTenpai = false;
    const concealed = targetHand.concealed;
    const jokerKind = room.hand.jokerTileKind ?? null;
    if (concealed.length % 3 === 1) {
      isTenpai =
        getWaitingTiles(concealed, targetHand.melds.length, room.rulesetId, targetHand.melds, jokerKind)
          .length > 0;
    } else if (concealed.length % 3 === 2) {
      for (let i = 0; i < concealed.length; i += 1) {
        const sub = [...concealed.slice(0, i), ...concealed.slice(i + 1)];
        if (
          getWaitingTiles(sub, targetHand.melds.length, room.rulesetId, targetHand.melds, jokerKind)
            .length > 0
        ) {
          isTenpai = true;
          break;
        }
      }
    }

    const correct = claim === 'tenpai' ? isTenpai : !isTenpai;
    const riichiMult = room.rulesetId === 'riichi' ? 10 : 1;
    const reward = 100 * riichiMult;
    const penalty = 50 * riichiMult;
    const callerSlot = room.seats[callerSeat];
    const targetSlot = room.seats[targetSeat];

    if (correct) {
      callerSlot.score += reward;
    } else {
      callerSlot.score =
        room.rulesetId === 'orama-18'
          ? Math.max(0, callerSlot.score - penalty)
          : callerSlot.score - penalty;
      targetSlot.score += penalty;
    }

    const verdict = correct
      ? `🔍 BUSTED!! ${callerSlot.name} nailed it — ${targetSlot.name} ${isTenpai ? 'IS TENPAI!!' : 'IS BLUFFING (NOT READY)!!'} (+${reward} pts)`
      : `🤡 FALSE CALL!! ${callerSlot.name} guessed wrong on ${targetSlot.name} (-${penalty} pts)!!`;

    this.broadcastJson(room, {
      type: 'chaos_event',
      id: Date.now() + Math.random(),
      fromGuestId: actor.guestId,
      fromName: actor.name,
      fromSeat: callerSeat,
      targetSeat: correct ? targetSeat : callerSeat,
      kind: 'bluff_call',
      tileKind: null,
      rantText: verdict,
      timestamp: Date.now(),
    });
    this.pushSystemOrBotChat(room, callerSeat, '🔍 Tenpai Check', verdict);
    this.broadcastRoom(room);
    return true;
  }

  /** Mark a seated player as safely sipping tea during a Police Raid */
  submitRaidHide(code: string, actor: GuestSession): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !room.activeRaid || room.activeRaid.kind !== 'police_raid') return false;
    const seat = this.findSeatForGuest(room, actor.guestId);
    if (seat === null) return false;
    if (!room.activeRaid.hiddenSeats.includes(seat)) {
      room.activeRaid.hiddenSeats = [...room.activeRaid.hiddenSeats, seat];
      this.broadcastRoom(room);
    }
    return true;
  }

  /** Accept the Roaming Parlor Boss / Loan Shark bailout (+500 pts + shiny Metal Pot Hat!) */
  acceptLoanSharkOffer(code: string, actor: GuestSession): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !room.loanSharkOffer || room.loanSharkOffer.accepted) return false;
    const seat = this.findSeatForGuest(room, actor.guestId);
    if (seat === null || seat !== room.loanSharkOffer.targetSeat) return false;
    if (Date.now() > room.loanSharkOffer.expiresAt) {
      room.loanSharkOffer = null;
      this.broadcastRoom(room);
      return false;
    }
    const slot = room.seats[seat];
    slot.score += room.loanSharkOffer.amount;
    slot.hasMetalPot = true;
    slot.avatarStyle = {
      hat: 'pot',
      face: slot.avatarStyle?.face ?? 'googly',
      shirtHex: slot.avatarStyle?.shirtHex ?? '#c0392b',
    };
    room.loanSharkOffer = { ...room.loanSharkOffer, accepted: true };
    this.pushSystemOrBotChat(
      room,
      seat,
      '🫖 Boss Ah Fatt',
      `${slot.name} took the +${room.loanSharkOffer.amount} loan shark bailout & wears the Pot of Shame! 🍲`,
    );
    this.broadcastRoom(room);
    return true;
  }

  /** Ephemeral VR Chaos slapstick shenanigans + Room Chaos Awards + Grudge-Holding Bot Retaliation */
  broadcastChaosEvent(
    code: string,
    sender: GuestSession,
    input: {
      kind: ServerChaosKind;
      targetSeat: SeatIndex | null;
      tileKind?: TileKind;
      stingerId?: string;
      comboCount?: number;
      rantText?: string;
      originPos?: [number, number, number];
    },
  ): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !this.isRoomMemberOrSpectator(room, sender.guestId)) return false;
    const validKinds = new Set<ServerChaosKind>([
      'slap',
      'tile_bonk',
      'slipper',
      'pie',
      'tomato',
      'coffee',
      'boba',
      'duck',
      'plunger',
      'cash',
      'chicken',
      'firecracker',
      'incense',
      'ricochet_duck',
      'chair_spin',
      'peek_caught',
      'dice_roll',
      'light_switch',
      'fan_crank',
      'parry',
      'table_slam',
      'table_flip',
      'stinger',
      'pop_gun',
      'scold_rant',
      'chair_throw',
      'bottle_smash',
      'rude_finger',
      'blue_shell',
      'lightning_shrink',
      'blooper_ink',
      'rainbow_star',
      'banana_slip',
      'golden_cat',
      'hot_bomb_toss',
      'hot_bomb_boom',
      'roulette_click',
      'roulette_boom',
      'bluff_call',
      'throw_out_window',
    ]);
    if (!validKinds.has(input.kind)) return false;

    // Server-enforced per-prop + burst anti-spam cooldown (keeps VR Chaos fun without griefing!)
    const exemptCooldownKinds = new Set<ServerChaosKind>([
      'parry',
      'peek_caught',
      'hot_bomb_toss',
      'hot_bomb_boom',
      'roulette_click',
      'roulette_boom',
      'bluff_call',
      'dice_roll',
    ]);
    if (!exemptCooldownKinds.has(input.kind)) {
      const nowMs = Date.now();
      const cooldownByKind: Partial<Record<ServerChaosKind, number>> = {
        table_flip: 20_000,
        throw_out_window: 10_000,
        blue_shell: 14_000,
        lightning_shrink: 14_000,
        blooper_ink: 14_000,
        rainbow_star: 14_000,
        golden_cat: 14_000,
        table_slam: 12_000,
        light_switch: 12_000,
        fan_crank: 12_000,
        chair_throw: 10_000,
        bottle_smash: 10_000,
        banana_slip: 10_000,
        firecracker: 10_000,
      };
      const perPropCooldownMs = cooldownByKind[input.kind] ?? 6_000;
      const key = `${sender.guestId}:${input.kind}`;
      const lockedUntil = room.chaosCooldownByKey.get(key) ?? 0;
      if (nowMs < lockedUntil) return false;

      // Global burst cap: max 3 chaos props per 12s window per player
      const recent = (room.chaosRecentByGuest.get(sender.guestId) ?? []).filter(
        (ts) => nowMs - ts < 12_000,
      );
      if (recent.length >= 3) return false;
      recent.push(nowMs);
      room.chaosRecentByGuest.set(sender.guestId, recent);
      room.chaosCooldownByKey.set(key, nowMs + perPropCooldownMs);
    }

    const fromSeat = this.findSeatForGuest(room, sender.guestId);
    const targetSeat =
      input.targetSeat !== null && [0, 1, 2, 3].includes(input.targetSeat)
        ? input.targetSeat
        : null;
    const safeTileKind =
      input.tileKind && VALID_TILE_KINDS.has(input.tileKind) ? input.tileKind : null;
    const safeCombo =
      typeof input.comboCount === 'number' && Number.isFinite(input.comboCount)
        ? Math.max(0, Math.min(99, Math.floor(input.comboCount)))
        : null;
    const safeRant =
      typeof input.rantText === 'string' && input.rantText.trim().length > 0
        ? input.rantText.trim().slice(0, 48)
        : null;
    const safeOrigin: [number, number, number] | null =
      Array.isArray(input.originPos) &&
      input.originPos.length === 3 &&
      input.originPos.every((v) => typeof v === 'number' && Number.isFinite(v))
        ? [
            Math.max(-20, Math.min(20, Number(input.originPos[0]!.toFixed(2)))),
            Math.max(-5, Math.min(12, Number(input.originPos[1]!.toFixed(2)))),
            Math.max(-20, Math.min(20, Number(input.originPos[2]!.toFixed(2)))),
          ]
        : null;

    // Peek-Cheating penalty (score penalty applies in Backroom Chaos; Parlor Stakes stays cosmetic slap!)
    if (input.kind === 'peek_caught' && fromSeat !== null) {
      const penalty = room.rulesetId === 'riichi' ? 1000 : 300;
      if (room.integrityMode === 'backroom_chaos') {
        room.seats[fromSeat].score =
          room.rulesetId === 'orama-18'
            ? Math.max(0, room.seats[fromSeat].score - penalty)
            : room.seats[fromSeat].score - penalty;
      }
      this.pushSystemOrBotChat(
        room,
        fromSeat,
        'Caught Peeking',
        room.integrityMode === 'backroom_chaos'
          ? `${sender.name} tried to peek behind ${targetSeat !== null ? room.seats[targetSeat].name : 'an opponent'}'s rack (-${penalty} pts).`
          : `${sender.name} got caught peeking behind ${targetSeat !== null ? room.seats[targetSeat].name : 'an opponent'}'s rack.`,
      );
    }

    // Tally hilarious Chaos Superlative Awards per player!
    const nonHostile = new Set<ServerChaosKind>([
      'table_slam',
      'table_flip',
      'stinger',
      'cash',
      'chair_spin',
      'dice_roll',
      'light_switch',
      'fan_crank',
      'incense',
      'peek_caught',
    ]);
    if (fromSeat !== null) {
      const fromTracker = this.ensureChaosTracker(room, room.seats[fromSeat]);
      if (input.kind === 'table_flip') {
        fromTracker.tableFlips += 1;
      } else if (input.kind === 'parry') {
        fromTracker.parries += 1;
        fromTracker.hitsDealt += 1;
      } else if (targetSeat !== null && !nonHostile.has(input.kind)) {
        fromTracker.hitsDealt += 1;
        if (safeCombo !== null && safeCombo > fromTracker.maxCombo) {
          fromTracker.maxCombo = safeCombo;
        }
      }
    }
    if (targetSeat !== null && !nonHostile.has(input.kind)) {
      const targetTracker = this.ensureChaosTracker(room, room.seats[targetSeat]);
      targetTracker.hitsTaken += 1;

      // Grudge-Holding Bot Persona: hitting a bot raises their grudge & triggers a synced roast!
      const victimSlot = room.seats[targetSeat];
      if (victimSlot.kind === 'bot') {
        victimSlot.grudgeLevel = Math.min(5, (victimSlot.grudgeLevel ?? 0) + 1);
        if (crypto.randomInt(100) < 68) {
          this.emitBotBanter(room, targetSeat, 'hitByProp', false);
        }
      }
    }

    this.broadcastJson(room, {
      type: 'chaos_event',
      id: Date.now() + Math.random(),
      fromGuestId: sender.guestId,
      fromName: sender.name,
      fromSeat,
      targetSeat,
      kind: input.kind,
      tileKind: safeTileKind,
      stingerId: typeof input.stingerId === 'string' ? input.stingerId.slice(0, 24) : null,
      comboCount: safeCombo,
      rantText: safeRant,
      originPos: safeOrigin,
      timestamp: Date.now(),
    });

    // Kau Cim Fortune Tube playful parlor score bounty (Backroom Chaos mode only!)
    let arcadeScoreChanged = false;
    if (
      room.integrityMode === 'backroom_chaos' &&
      (input.kind === 'blue_shell' || input.kind === 'golden_cat') &&
      fromSeat !== null
    ) {
      const nowBonus = Date.now();
      const prevBonus = room.lastItemChipBonusAt.get(sender.guestId) ?? 0;
      if (nowBonus - prevBonus >= 12_000) {
        room.lastItemChipBonusAt.set(sender.guestId, nowBonus);
        const mult = room.rulesetId === 'riichi' ? 10 : 1;
        if (input.kind === 'blue_shell' && targetSeat !== null && targetSeat !== fromSeat) {
          const bounty = 80 * mult;
          const victim = room.seats[targetSeat];
          const actual = room.rulesetId === 'orama-18' ? Math.min(victim.score, bounty) : bounty;
          victim.score -= actual;
          room.seats[fromSeat].score += actual;
          arcadeScoreChanged = true;
        } else if (input.kind === 'golden_cat') {
          room.seats[fromSeat].score += 60 * mult;
          arcadeScoreChanged = true;
        }
      }
    }

    // Keep room state (Chaos Awards, scores, bot chat, grudge levels) synced on impactful events!
    if (
      arcadeScoreChanged ||
      input.kind === 'table_flip' ||
      input.kind === 'peek_caught' ||
      (targetSeat !== null && room.seats[targetSeat].kind === 'bot' && !nonHostile.has(input.kind))
    ) {
      this.broadcastRoom(room);
    }
    return true;
  }

  private broadcastJson(room: RoomRecord, payload: Record<string, unknown>): void {
    const serialized = JSON.stringify(payload);
    for (const ws of room.sockets.keys()) {
      if (ws.readyState !== 1) continue;
      try {
        ws.send(serialized);
      } catch {
        // ignore broken pipe
      }
    }
  }

  /** Append & broadcast a real-time stroke or stamp on the shared 3D back-wall whiteboard */
  addWhiteboardStroke(
    code: string,
    session: GuestSession,
    input: {
      id?: string;
      color?: string;
      width?: number;
      points?: unknown;
      stamp?: string;
    },
  ): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !this.isRoomMemberOrSpectator(room, session.guestId)) return false;

    const cleanColor =
      typeof input.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(input.color.trim())
        ? input.color.trim()
        : '#18181b';
    const cleanWidth =
      typeof input.width === 'number' && Number.isFinite(input.width)
        ? Math.max(1, Math.min(28, input.width))
        : 4;
    const cleanStamp =
      typeof input.stamp === 'string' && input.stamp.trim().length > 0
        ? input.stamp.trim().slice(0, 8)
        : undefined;

    const cleanPoints: [number, number][] = [];
    if (Array.isArray(input.points)) {
      for (const pt of input.points.slice(0, 140)) {
        if (
          Array.isArray(pt) &&
          pt.length >= 2 &&
          typeof pt[0] === 'number' &&
          typeof pt[1] === 'number' &&
          Number.isFinite(pt[0]) &&
          Number.isFinite(pt[1])
        ) {
          cleanPoints.push([
            Math.max(0, Math.min(1, Number(pt[0].toFixed(4)))),
            Math.max(0, Math.min(1, Number(pt[1].toFixed(4)))),
          ]);
        }
      }
    }
    if (cleanPoints.length === 0) return false;

    const stroke: WhiteboardStroke = {
      id:
        typeof input.id === 'string' && input.id.trim().length > 0
          ? input.id.trim().slice(0, 48)
          : `wb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      guestId: session.guestId,
      name: session.name,
      color: cleanColor,
      width: cleanWidth,
      points: cleanPoints,
      stamp: cleanStamp,
    };

    room.whiteboardStrokes =
      room.whiteboardStrokes.length >= 350
        ? [...room.whiteboardStrokes.slice(room.whiteboardStrokes.length - 349), stroke]
        : [...room.whiteboardStrokes, stroke];
    room.updatedAt = Date.now();
    this.broadcastJson(room, { type: 'whiteboard_stroke', stroke });
    return true;
  }

  /** Clear the shared 3D back-wall whiteboard */
  clearWhiteboard(code: string, session: GuestSession): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !this.isRoomMemberOrSpectator(room, session.guestId)) return false;
    room.whiteboardStrokes = [];
    room.updatedAt = Date.now();
    this.broadcastJson(room, {
      type: 'whiteboard_clear',
      byGuestId: session.guestId,
      byName: session.name,
    });
    return true;
  }

  /** Broadcast live ephemeral per-player activity (holding prop, aiming, drawing, typing, peeking, roaming, ranting, emoting) */
  broadcastPresence(
    code: string,
    session: GuestSession,
    input: {
      activity?: SeatActivityKind;
      detail?: string | null;
      holdingProp?: string | null;
      aimTargetSeat?: SeatIndex | null;
      lookX?: number;
      lookY?: number;
      roamX?: number;
      roamY?: number;
      roamZ?: number;
      roamRotY?: number;
      emote?: string | null;
      hoverSlot?: number | null;
    },
  ): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !this.isRoomMemberOrSpectator(room, session.guestId)) return false;
    const VALID_ACTIVITIES: SeatActivityKind[] = [
      'idle',
      'thinking',
      'picking_tile',
      'grabbing_prop',
      'drawing',
      'typing',
      'peeking',
      'slapping',
      'roaming',
      'ranting',
      'emoting',
    ];
    const VALID_EMOTES = new Set(['dance', 'tpose', 'ragdoll', 'rude_finger']);
    const activity: SeatActivityKind =
      input.activity && VALID_ACTIVITIES.includes(input.activity) ? input.activity : 'idle';
    const seat = this.findSeatForGuest(room, session.guestId);
    const presence: SeatPresence = {
      guestId: session.guestId,
      seat,
      name: session.name,
      activity,
      detail: typeof input.detail === 'string' ? input.detail.trim().slice(0, 40) : null,
      holdingProp:
        typeof input.holdingProp === 'string' ? input.holdingProp.trim().slice(0, 24) : null,
      aimTargetSeat:
        input.aimTargetSeat === 0 ||
        input.aimTargetSeat === 1 ||
        input.aimTargetSeat === 2 ||
        input.aimTargetSeat === 3
          ? input.aimTargetSeat
          : null,
      lookX:
        typeof input.lookX === 'number' && Number.isFinite(input.lookX)
          ? Math.max(-1, Math.min(1, Number(input.lookX.toFixed(3))))
          : undefined,
      lookY:
        typeof input.lookY === 'number' && Number.isFinite(input.lookY)
          ? Math.max(-1, Math.min(1, Number(input.lookY.toFixed(3))))
          : undefined,
      roamX:
        typeof input.roamX === 'number' && Number.isFinite(input.roamX)
          ? Math.max(-26, Math.min(26, Number(input.roamX.toFixed(2))))
          : undefined,
      roamY:
        typeof input.roamY === 'number' && Number.isFinite(input.roamY)
          ? Math.max(-14, Math.min(20, Number(input.roamY.toFixed(2))))
          : undefined,
      roamZ:
        typeof input.roamZ === 'number' && Number.isFinite(input.roamZ)
          ? Math.max(-26, Math.min(26, Number(input.roamZ.toFixed(2))))
          : undefined,
      roamRotY:
        typeof input.roamRotY === 'number' && Number.isFinite(input.roamRotY)
          ? Number(input.roamRotY.toFixed(3))
          : undefined,
      emote:
        typeof input.emote === 'string' && VALID_EMOTES.has(input.emote)
          ? (input.emote as SeatPresence['emote'])
          : null,
      hoverSlot:
        typeof input.hoverSlot === 'number' &&
        Number.isInteger(input.hoverSlot) &&
        input.hoverSlot >= 0 &&
        input.hoverSlot <= 15
          ? input.hoverSlot
          : null,
      updatedAt: Date.now(),
    };

    const payload = JSON.stringify({ type: 'seat_presence', presence });
    for (const [sock, gid] of room.sockets.entries()) {
      if (gid !== session.guestId && sock.readyState === 1) {
        try {
          sock.send(payload);
        } catch {
          // ignore
        }
      }
    }
    return true;
  }

  private clearAwayTimers(room: RoomRecord): void {
    for (const timer of room.awayTimers.values()) if (timer) clearTimeout(timer);
    room.awayTimers.clear();
    if (room.awayTurn) clearTimeout(room.awayTurn.timer);
    room.awayTurn = null;
  }

  // A null timer marks a seat whose reconnect window has elapsed.
  private reconcilePresence(room: RoomRecord): void {
    if (room.mode !== 'private') return;
    const humans = Object.values(room.seats).filter(slot => slot.kind === 'human');
    let successor: SeatSlot | undefined;
    for (const slot of humans) {
      const id = slot.guestId!;
      if (this.isGuestConnected(room, id)) {
        successor ??= slot;
        const timer = room.awayTimers.get(id);
        if (timer) clearTimeout(timer);
        room.awayTimers.delete(id);
      } else if (!room.awayTimers.has(id)) {
        room.awayTimers.set(id, setTimeout(() => {
          room.awayTimers.set(id, null);
          this.broadcastRoom(room);
        }, 15_000));
      }
    }
    if (successor && room.awayTimers.get(room.hostGuestId) === null) {
      room.hostGuestId = successor.guestId!;
      for (const slot of humans) slot.isHost = slot === successor;
      room.updatedAt = Date.now();
    }

    // Leave timed tables to their normal shot clock. Never play for an empty room.
    const hand = room.hand;
    const id = hand && room.seats[hand.activeSeat].guestId;
    const shouldDiscard = successor && hand?.phase === 'discard' && !room.turnDeadlineAt &&
      id && room.awayTimers.get(id) === null;
    if (room.awayTurn && (!shouldDiscard || room.awayTurn.hand !== hand)) {
      clearTimeout(room.awayTurn.timer);
      room.awayTurn = null;
    }
    if (hand && shouldDiscard && !room.awayTurn) {
      const timer = setTimeout(() => {
        room.awayTurn = null;
        this.handleTurnTimeout(room.code, hand.handNumber, hand.version, hand.activeSeat);
      }, 1500);
      room.awayTurn = { hand, timer };
    }
  }

  private broadcastRoom(room: RoomRecord): void {
    // A connected observer can also take a seat over HTTP without reopening the socket.
    if (this.paused.has(room.code) &&
        Object.values(room.seats).some(slot => slot.guestId && this.isGuestConnected(room, slot.guestId))) {
      this.paused.delete(room.code);
      const claim = room.hand?.pendingClaim;
      if (claim) {
        claim.openedAt = Date.now();
        claim.deadlineAt = claim.openedAt + this.getEffectiveClaimWindowMs(room);
      }
      this.scheduleAutomation(room);
    }
    if (!this.paused.has(room.code)) this.reconcilePresence(room);
    if (room.mode !== 'cage') this.onRoomChange?.();
    for (const [ws, guestId] of room.sockets.entries()) {
      if (ws.readyState !== 1) continue; // OPEN
      const guestSeat = this.findSeatForGuest(room, guestId);
      const guestName =
        guestSeat !== null
          ? room.seats[guestSeat].name
          : (this.lookupGuestName?.(guestId) ?? 'Guest');
      const payload = {
        type: 'room_state',
        state: this.projectRoomForGuest(room, {
          guestId,
          name: guestName,
        }),
      };
      try {
        ws.send(JSON.stringify(payload));
      } catch {
        // ignore broken pipe; close handler cleans up
      }
    }
  }

  projectRoomForGuest(
    room: RoomRecord,
    viewer: Pick<GuestSession, 'guestId' | 'name'>,
  ): ClientRoomState {
    const viewerSeat = this.findSeatForGuest(room, viewer.guestId);
    const seats = {} as Record<SeatIndex, SeatParticipant>;
    let emptySeatCount = 0;

    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      const slot = room.seats[s];
      if (slot.kind === 'empty') emptySeatCount += 1;
      const seatWallet =
        slot.kind === 'human' && slot.guestId
          ? (this.lookupSeatWalletBadge?.(slot.guestId, viewer.guestId) ?? undefined)
          : undefined;
      seats[s] = {
        seat: s,
        seatWind: SEAT_WINDS[s],
        kind: slot.kind,
        guestId: slot.guestId,
        name: slot.name,
        connected:
          slot.kind === 'bot'
            ? true
            : slot.kind === 'human' && slot.guestId !== null
              ? this.isGuestConnected(room, slot.guestId)
              : false,
        isHost: slot.isHost,
        score: slot.score,
        avatarStyle: slot.avatarStyle,
        personaId: slot.personaId,
        grudgeLevel: slot.grudgeLevel,
        hasMetalPot: slot.hasMetalPot,
        seatWallet,
      };
    }

    const chaosStats: ChaosSeatStats[] = ([0, 1, 2, 3] as SeatIndex[]).map((s) => {
      const slot = room.seats[s];
      const tracker = room.chaosStatsByKey.get(this.getSlotChaosKey(slot));
      return {
        seat: s,
        name: slot.name,
        hitsDealt: tracker?.hitsDealt ?? 0,
        hitsTaken: tracker?.hitsTaken ?? 0,
        parries: tracker?.parries ?? 0,
        tableFlips: tracker?.tableFlips ?? 0,
        maxCombo: tracker?.maxCombo ?? 0,
      };
    });

    const canJoin = viewerSeat === null && room.status === 'lobby' && emptySeatCount > 0;
    let joinBlockedReason: 'full' | 'started' | null = null;
    if (viewerSeat === null) {
      if (room.status !== 'lobby') {
        joinBlockedReason = 'started';
      } else if (emptySeatCount === 0) {
        joinBlockedReason = 'full';
      }
    }

    const voiceParticipants: VoiceParticipant[] = Array.from(room.voicePeers.values()).map(
      (vp) => ({
        guestId: vp.guestId,
        name: vp.name,
        seat: this.findSeatForGuest(room, vp.guestId),
        muted: vp.muted,
      }),
    );

    const seatedIds = new Set(
      ([0, 1, 2, 3] as SeatIndex[])
        .map((s) => room.seats[s].guestId)
        .filter((id): id is string => Boolean(id)),
    );
    const spectatorIds = new Set<string>();
    for (const gid of room.sockets.values()) {
      if (!seatedIds.has(gid)) spectatorIds.add(gid);
    }
    const canTakeOverBotSeats: SeatIndex[] =
      viewerSeat === null && (room.mode !== 'solo' || room.hostGuestId === viewer.guestId)
        ? ([0, 1, 2, 3] as SeatIndex[]).filter((s) => room.seats[s].kind === 'bot')
        : [];

    const meta = getRulesetMeta(room.rulesetId);
    const effectiveRoundTargetHands =
      meta.roundTargetHands !== null
        ? meta.roundTargetHands
        : room.integrityMode === 'parlor_stakes'
          ? 4
          : null;
    const humanCount = ([0, 1, 2, 3] as SeatIndex[]).filter(
      (s) => room.seats[s].kind === 'human',
    ).length;
    const rematchState: RematchState | null = room.matchComplete
      ? {
          readyGuestIds: Array.from(room.rematchReadyGuests),
          doubleStakesGuestIds: Array.from(room.rematchDoubleGuests),
          humanCount,
          nextStakeMultiplier:
            humanCount > 0 && room.rematchDoubleGuests.size >= humanCount ? 2 : 1,
        }
      : null;

    return {
      roomCode: room.code,
      mode: room.mode,
      isPublic: room.isPublic,
      status: room.status,
      rulesetId: room.rulesetId,
      rulesetShortName: meta.shortName,
      rulesetName: meta.name,
      roundTargetHands: effectiveRoundTargetHands,
      matchComplete: room.matchComplete,
      honbaCount: room.honbaCount,
      handLedger: room.handLedger,
      chaosStats,
      seats,
      viewerSeat,
      viewerIsHost: room.hostGuestId === viewer.guestId,
      viewerGuestId: viewer.guestId,
      viewerName: viewer.name,
      hand: room.hand
        ? projectClientHandState(room.hand, viewerSeat, {
            deadlineAt: room.turnDeadlineAt,
            durationMs: room.turnDurationMs,
            seatScores: this.getSeatScores(room),
          })
        : null,
      music: room.music,
      watch: room.watch,
      voiceParticipants,
      chatMessages: room.chatMessages,
      invitePath: `/room/${room.code}`,
      canJoin,
      joinBlockedReason,
      spectatorCount: spectatorIds.size,
      canTakeOverBotSeats,
      botSpeed: room.botSpeed,
      turnTimerPreset: room.turnTimerPreset,
      oramaLevel: room.oramaLevel,
      serverNow: Date.now(),
      lastDiceRoll: room.lastDiceRoll,
      partyModifiers: room.partyModifiers,
      activeRaid: room.activeRaid,
      roulette: room.roulette,
      tableJoker: room.tableJoker,
      bluffCalledSeats: room.bluffCalledSeats,
      loanSharkOffer: room.loanSharkOffer,
      whiteboardStrokes: room.whiteboardStrokes,
      stakeTier: room.stakeTier,
      integrityMode: room.integrityMode,
      stakeMultiplier: room.stakeMultiplier,
      rematchState,
      viewerWallet: this.lookupPlayerWallet?.(viewer.guestId) ?? null,
      lastHandSettlement: room.lastHandSettlementByGuest.get(viewer.guestId) ?? null,
    };
  }

  /** Public Live Tables directory — safe summary with zero concealed hand data */
  listPublicRooms(viewerGuestId: string): PublicRoomSummary[] {
    const now = Date.now();
    const staleCutoff = now - 30 * 60 * 1000;
    const entries: PublicRoomSummary[] = [];

    for (const room of this.rooms.values()) {
      if (!room.isPublic) continue;
      if (room.sockets.size === 0 && room.updatedAt < staleCutoff) continue;

      const meta = getRulesetMeta(room.rulesetId);
      let humanCount = 0;
      let botCount = 0;
      let emptySeatCount = 0;
      let hostName = 'Parlor Table';
      const seatPreviews: PublicRoomSeatPreview[] = [];

      for (const s of [0, 1, 2, 3] as SeatIndex[]) {
        const slot = room.seats[s];
        if (slot.kind === 'human') humanCount += 1;
        else if (slot.kind === 'bot') botCount += 1;
        else emptySeatCount += 1;
        if (slot.isHost) hostName = slot.name;
        seatPreviews.push({
          seat: s,
          kind: slot.kind,
          name: slot.name,
          connected:
            slot.kind === 'bot'
              ? true
              : slot.kind === 'human' && slot.guestId !== null
                ? this.isGuestConnected(room, slot.guestId)
                : false,
        });
      }

      if (hostName === 'Parlor Table' && room.mode === 'cage') {
        hostName = 'AI Cage Match';
      }

      const seatedIds = new Set(
        ([0, 1, 2, 3] as SeatIndex[])
          .map((s) => room.seats[s].guestId)
          .filter((id): id is string => Boolean(id)),
      );
      const spectatorIds = new Set<string>();
      for (const gid of room.sockets.values()) {
        if (!seatedIds.has(gid)) spectatorIds.add(gid);
      }

      const viewerInRoom = this.findSeatForGuest(room, viewerGuestId) !== null;
      const canJoinSeat = !viewerInRoom && room.status === 'lobby' && emptySeatCount > 0;
      const canTakeBotSeat =
        !viewerInRoom &&
        room.status !== 'lobby' &&
        (room.mode !== 'solo' || room.hostGuestId === viewerGuestId) &&
        botCount > 0;
      const roundTargetHands =
        meta.roundTargetHands !== null
          ? meta.roundTargetHands
          : room.integrityMode === 'parlor_stakes'
            ? 4
            : null;

      entries.push({
        roomCode: room.code,
        mode: room.mode,
        status: room.status,
        isPublic: room.isPublic,
        rulesetId: room.rulesetId,
        rulesetShortName: meta.shortName,
        rulesetName: meta.name,
        stakeTier: room.stakeTier,
        integrityMode: room.integrityMode,
        turnTimerPreset: room.turnTimerPreset,
        oramaLevel: room.oramaLevel,
        handNumber: room.hand?.handNumber ?? room.handCount,
        roundTargetHands,
        wallRemaining: room.hand ? room.hand.wall.length : null,
        hostName,
        humanCount,
        botCount,
        emptySeatCount,
        spectatorCount: spectatorIds.size,
        canJoinSeat,
        canTakeBotSeat,
        viewerInRoom,
        seats: seatPreviews,
        updatedAt: room.updatedAt,
      });
    }

    const rank = (r: PublicRoomSummary): number => {
      if (r.viewerInRoom) return 0;
      if (r.canJoinSeat) return 1;
      if (r.canTakeBotSeat) return 2;
      if (r.humanCount > 0 && r.status === 'playing') return 3;
      if (r.mode === 'cage') return 4;
      return 5;
    };

    entries.sort((a, b) => {
      const dr = rank(a) - rank(b);
      if (dr !== 0) return dr;
      return b.updatedAt - a.updatedAt;
    });

    return entries.slice(0, 40);
  }
}
