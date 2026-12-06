import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  ALL_TILE_KINDS,
  BOT_PERSONAS,
  CAGE_MATCH_PERSONAS,
  DEFAULT_BOT_PERSONA_ORDER,
  SEAT_WINDS,
  WINDS,
  applyAction,
  chooseBotAction,
  createInitialHand,
  expirePendingClaim,
  getRulesetMeta,
  projectClientHandState,
} from '@mahjongnow/engine';
import type {
  AmbientPresetId,
  BotPersonaId,
  BotSpeedMode,
  ChaosSeatStats,
  ChatMessage,
  ClientRoomState,
  HandLedgerEntry,
  HandState,
  LoanSharkOffer,
  MusicSource,
  ParlorRaidState,
  PartyModifiers,
  PlayerAction,
  RoomMode,
  RoomMusicState,
  RoomStatus,
  RoomWatchState,
  RulesetId,
  SeatActivityKind,
  SeatIndex,
  SeatParticipant,
  SeatPresence,
  TileKind,
  VoiceParticipant,
  VrAvatarStyle,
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
  /** Active timers for bot pacing, claim expiration, and host disconnect grace periods */
  botTimer: ReturnType<typeof setTimeout> | null;
  claimTimer: ReturnType<typeof setTimeout> | null;
  raidTimer: ReturnType<typeof setTimeout> | null;
  disconnectGraceTimers: Map<string, ReturnType<typeof setTimeout>>;
  botSpeed: BotSpeedMode;
  partyModifiers: PartyModifiers;
  activeRaid: ParlorRaidState | null;
  loanSharkOffer: LoanSharkOffer | null;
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
  botDelayMs?: number;
  claimTimeoutMs?: number;
  voiceGraceMs?: number;
  lookupGuestName?: (guestId: string) => string | null;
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
  | 'rude_finger';

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += alphabet[crypto.randomInt(alphabet.length)]!;
  }
  return code;
}

export class RoomManager {
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly botDelayMs: number | undefined;
  private readonly claimTimeoutMs: number | undefined;
  private readonly voiceGraceMs: number;
  private readonly lookupGuestName: ((guestId: string) => string | null) | undefined;
  private readonly gcTimer: ReturnType<typeof setInterval>;

  constructor(options: RoomManagerOptions = {}) {
    this.botDelayMs = options.botDelayMs;
    this.claimTimeoutMs = options.claimTimeoutMs;
    this.voiceGraceMs = options.voiceGraceMs ?? 5000;
    this.lookupGuestName = options.lookupGuestName;
    // Periodically evict idle rooms (2h TTL) so Render memory stays bounded!
    this.gcTimer = setInterval(() => {
      this.pruneIdleRooms(2 * 60 * 60 * 1000);
    }, 10 * 60 * 1000);
    this.gcTimer.unref?.();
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
  }

  private clearRaidTimer(room: RoomRecord): void {
    if (room.raidTimer) {
      clearTimeout(room.raidTimer);
      room.raidTimer = null;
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
        this.rooms.delete(code);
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
    options?: { seed?: string; botSpeed?: BotSpeedMode; partyModifiers?: PartyModifiers },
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
    const room: RoomRecord = {
      code,
      mode,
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
      raidTimer: null,
      disconnectGraceTimers: new Map(),
      botSpeed: options?.botSpeed ?? (mode === 'cage' ? 'snappy' : 'snappy'),
      partyModifiers: options?.partyModifiers ?? {},
      activeRaid: null,
      loanSharkOffer: null,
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
          '🎙️ Parlor Boss',
          'AI CHAOS CAGE MATCH LIVE! Chuck props, trigger Police Raids, or click any seat to jump in!',
        );
      }
    }

    return this.projectRoomForGuest(room, host);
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
    input: { botSpeed?: BotSpeedMode; partyModifiers?: PartyModifiers },
  ): RoomActionResult {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { ok: false, error: 'Table not found.' };
    if (!this.isRoomMemberOrSpectator(room, requester.guestId)) {
      return { ok: false, error: 'Join the table first to adjust settings.' };
    }
    if (input.botSpeed === 'chill' || input.botSpeed === 'snappy' || input.botSpeed === 'turbo') {
      room.botSpeed = input.botSpeed;
    }
    if (input.partyModifiers && typeof input.partyModifiers === 'object') {
      room.partyModifiers = {
        luckyWild: Boolean(input.partyModifiers.luckyWild),
        blitzClock: Boolean(input.partyModifiers.blitzClock),
        bankerBomb: Boolean(input.partyModifiers.bankerBomb),
      };
    }
    room.updatedAt = Date.now();
    this.broadcastRoom(room);
    return { ok: true, state: this.projectRoomForGuest(room, requester) };
  }

  startNextHand(code: string, requester: GuestSession): RoomActionResult {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { ok: false, error: 'Table not found.' };

    const seat = this.findSeatForGuest(room, requester.guestId);
    const canDealNext = seat !== null || (room.mode === 'cage' && room.hostGuestId === requester.guestId);
    if (!canDealNext) {
      return { ok: false, error: 'Only seated players can deal the next hand.' };
    }
    // Idempotent guard: if another player already clicked Deal Next Hand a split-second earlier, return fresh state!
    if (room.hand && room.hand.phase !== 'finished') {
      return { ok: true, duplicate: true, state: this.projectRoomForGuest(room, requester) };
    }

    // If ORAMA 8-hand match completed, reset scores, rotate seats cleanly & clear ledger for a fresh match!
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
      this.dealNewHand(room);
      this.broadcastRoom(room);
      return { ok: true, state: this.projectRoomForGuest(room, requester) };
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
        // MCR & ORAMA rotate dealer every hand cleanly
        eastRetains = false;
      } else {
        // HK Classic, HK New 18, SG/MY & Taiwan 16: dealer retains on East win
        eastRetains = res.type === 'win' && res.winner === 0;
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
    return { ok: true, state: this.projectRoomForGuest(room, requester) };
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
      seed,
      now: Date.now(),
    });
    room.status = 'playing';
    room.appliedActionIds.clear();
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

    // Version guard against stale retries
    if (
      options?.expectedVersion !== undefined &&
      options.expectedVersion !== room.hand.version
    ) {
      return {
        ok: false,
        error: 'Table state has moved on. Synced to latest turn.',
        state: this.projectRoomForGuest(room, actor),
      };
    }

    try {
      const nextHand = applyAction(room.hand, seat, action, Date.now());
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

        // Enforce target match length (e.g. Indonesia ORAMA 18 = 8 hands!)
        const targetHands = getRulesetMeta(room.rulesetId).roundTargetHands;
        if (targetHands !== null && room.handCount >= targetHands) {
          room.matchComplete = true;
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

        // Roaming 5th NPC Parlor Boss Loan Shark Offer for trailing/broke human player!
        const humanSeats = ([0, 1, 2, 3] as SeatIndex[]).filter((s) => room.seats[s].kind === 'human');
        if (humanSeats.length > 0 && !room.matchComplete) {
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

        // In pure Zero-Player AI Cage Match (4 bots), auto-deal next hand after 5.5s (skip if a human hot-swapped in!)
        const hasHumanSeated = ([0, 1, 2, 3] as SeatIndex[]).some((s) => room.seats[s].kind === 'human');
        if (room.mode === 'cage' && !hasHumanSeated) {
          room.botTimer = setTimeout(() => {
            const cur = this.rooms.get(room.code);
            if (!cur || cur.mode !== 'cage' || cur.hand?.phase !== 'finished') return;
            if (([0, 1, 2, 3] as SeatIndex[]).some((s) => cur.seats[s].kind === 'human')) return;
            const prev = cur.seats;
            cur.seats = {
              0: { ...prev[1], seat: 0 },
              1: { ...prev[2], seat: 1 },
              2: { ...prev[3], seat: 2 },
              3: { ...prev[0], seat: 3 },
            };
            cur.dealerRotations += 1;
            cur.prevalentWindIndex = Math.floor(cur.dealerRotations / 4) % 4;
            this.dealNewHand(cur);
            this.broadcastRoom(cur);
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
    const hand = room.hand;
    if (!hand || hand.phase === 'finished') return;

    const botDelay = this.getEffectiveBotDelayMs(room);

    // 1. If in discard phase and active seat is a bot -> schedule bot action
    if (hand.phase === 'discard') {
      const activeSlot = room.seats[hand.activeSeat];
      if (activeSlot.kind === 'bot') {
        room.botTimer = setTimeout(() => {
          room.botTimer = null;
          this.runBotStep(room.code);
        }, botDelay);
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

  private runBotStep(code: string): void {
    const room = this.rooms.get(code);
    if (!room?.hand || room.hand.phase === 'finished') return;

    const hand = room.hand;

    if (hand.phase === 'discard') {
      const seat = hand.activeSeat;
      if (room.seats[seat].kind !== 'bot') return;
      const action = chooseBotAction(hand, seat, room.seats[seat].personaId);
      if (!action) return;
      const nextHand = applyAction(hand, seat, action, Date.now());
      this.commitHandTransition(room, nextHand);
      return;
    }

    if (hand.phase === 'claim' && hand.pendingClaim) {
      const pendingBotSeat = hand.pendingClaim.eligibleSeats.find(
        (s) => room.seats[s].kind === 'bot' && hand.pendingClaim!.responses[s] === undefined,
      );
      if (pendingBotSeat === undefined) return;
      const action = chooseBotAction(hand, pendingBotSeat, room.seats[pendingBotSeat].personaId);
      if (!action) return;
      const nextHand = applyAction(hand, pendingBotSeat, action, Date.now());
      if (action.type === 'pong' || action.type === 'chow') {
        if (crypto.randomInt(100) < 42) {
          this.emitBotBanter(room, pendingBotSeat, 'pongOrChi', false);
        }
      }
      this.commitHandTransition(room, nextHand);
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

  detachSocket(code: string, ws: WebSocket): void {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return;
    const guestId = room.sockets.get(ws);
    if (room.sockets.delete(ws)) {
      if (guestId && !this.isGuestConnected(room, guestId)) {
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

  /** Ephemeral quick Mahjong reaction bubble above player seat */
  broadcastReaction(code: string, sender: GuestSession, emoji: string, label: string): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !this.isRoomMemberOrSpectator(room, sender.guestId)) return false;
    const cleanEmoji = emoji.trim().slice(0, 8);
    const cleanLabel = label.trim().slice(0, 24);
    if (!cleanEmoji && !cleanLabel) return false;
    this.broadcastJson(room, {
      type: 'table_reaction',
      id: Date.now() + Math.random(),
      guestId: sender.guestId,
      seat: this.findSeatForGuest(room, sender.guestId),
      name: sender.name,
      emoji: cleanEmoji,
      label: cleanLabel,
    });
    return true;
  }

  /** Trigger a Live Parlor Raid event (Police Raid / Blackout / Musical Chairs) */
  triggerParlorRaid(
    code: string,
    actor: GuestSession,
    kind: 'police_raid' | 'blackout' | 'musical_chairs',
  ): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || !this.isRoomMemberOrSpectator(room, actor.guestId)) return false;
    if (room.activeRaid && Date.now() < room.activeRaid.endsAt) return false;

    const now = Date.now();
    const durationMs = kind === 'police_raid' ? 5200 : kind === 'blackout' ? 11000 : 4500;
    const raid: ParlorRaidState = {
      id: `raid_${now}`,
      kind,
      startedAt: now,
      endsAt: now + durationMs,
      hiddenSeats: [],
      triggeredBy: actor.name,
    };
    room.activeRaid = raid;

    const label =
      kind === 'police_raid'
        ? '🚨 POLICE RAID!! Hide your tiles & drink tea in 5s!'
        : kind === 'blackout'
          ? '💡 FUSE BLEW!! Kowloon Parlor Blackout — Flashlights ON!'
          : '🪑 MUSICAL CHAIRS!! Everyone scramble!';
    this.pushSystemOrBotChat(room, null, '🚨 Parlor Event', label);
    this.broadcastRoom(room);

    this.clearRaidTimer(room);
    room.raidTimer = setTimeout(() => {
      const cur = this.rooms.get(room.code);
      if (!cur || cur.activeRaid?.id !== raid.id) return;
      if (raid.kind === 'police_raid') {
        const caughtNames: string[] = [];
        for (const s of [0, 1, 2, 3] as SeatIndex[]) {
          const slot = cur.seats[s];
          if (slot.kind === 'human' && !cur.activeRaid.hiddenSeats.includes(s)) {
            const fine = cur.rulesetId === 'riichi' ? 500 : 50;
            slot.score = cur.rulesetId === 'orama-18' ? Math.max(0, slot.score - fine) : slot.score - fine;
            caughtNames.push(slot.name);
          }
        }
        this.pushSystemOrBotChat(
          cur,
          null,
          '🚔 Officer Lam',
          caughtNames.length > 0
            ? `Busted ${caughtNames.join(', ')} holding tiles! Fine: -${cur.rulesetId === 'riichi' ? '500' : '50'} pts!`
            : 'Just drinking tea? Carry on, citizens! 🍵',
        );
      }
      cur.activeRaid = null;
      cur.raidTimer = null;
      this.broadcastRoom(cur);
    }, durationMs);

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
    ]);
    if (!validKinds.has(input.kind)) return false;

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

    // Peek-Cheating penalty: sneaking behind an opponent's chair & getting caught costs pts (non-negative in ORAMA-18!)
    if (input.kind === 'peek_caught' && fromSeat !== null) {
      const penalty = room.rulesetId === 'riichi' ? 1000 : 300;
      room.seats[fromSeat].score =
        room.rulesetId === 'orama-18'
          ? Math.max(0, room.seats[fromSeat].score - penalty)
          : room.seats[fromSeat].score - penalty;
      this.pushSystemOrBotChat(
        room,
        fromSeat,
        '🚨 CHEATER CAUGHT!',
        `${sender.name} tried to peek at ${targetSeat !== null ? room.seats[targetSeat].name : 'an opponent'}'s tiles and got SLAPPED for -${penalty} pts!`,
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

    // Keep room state (Chaos Awards, scores, bot chat, grudge levels) synced on impactful events!
    if (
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
          ? Math.max(-18, Math.min(18, Number(input.roamX.toFixed(2))))
          : undefined,
      roamY:
        typeof input.roamY === 'number' && Number.isFinite(input.roamY)
          ? Math.max(0, Math.min(8, Number(input.roamY.toFixed(2))))
          : undefined,
      roamZ:
        typeof input.roamZ === 'number' && Number.isFinite(input.roamZ)
          ? Math.max(-15, Math.min(17, Number(input.roamZ.toFixed(2))))
          : undefined,
      roamRotY:
        typeof input.roamRotY === 'number' && Number.isFinite(input.roamRotY)
          ? Number(input.roamRotY.toFixed(3))
          : undefined,
      emote:
        typeof input.emote === 'string' && VALID_EMOTES.has(input.emote)
          ? (input.emote as SeatPresence['emote'])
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

  private broadcastRoom(room: RoomRecord): void {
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
          token: '',
          guestId,
          name: guestName,
          createdAt: 0,
          lastSeenAt: 0,
        }),
      };
      try {
        ws.send(JSON.stringify(payload));
      } catch {
        // ignore broken pipe; close handler cleans up
      }
    }
  }

  projectRoomForGuest(room: RoomRecord, viewer: GuestSession): ClientRoomState {
    const viewerSeat = this.findSeatForGuest(room, viewer.guestId);
    const seats = {} as Record<SeatIndex, SeatParticipant>;
    let emptySeatCount = 0;

    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      const slot = room.seats[s];
      if (slot.kind === 'empty') emptySeatCount += 1;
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
      viewerSeat === null
        ? ([0, 1, 2, 3] as SeatIndex[]).filter((s) => room.seats[s].kind === 'bot')
        : [];

    const meta = getRulesetMeta(room.rulesetId);
    return {
      roomCode: room.code,
      mode: room.mode,
      status: room.status,
      rulesetId: room.rulesetId,
      rulesetShortName: meta.shortName,
      rulesetName: meta.name,
      roundTargetHands: meta.roundTargetHands,
      matchComplete: room.matchComplete,
      honbaCount: room.honbaCount,
      handLedger: room.handLedger,
      chaosStats,
      seats,
      viewerSeat,
      viewerIsHost: room.hostGuestId === viewer.guestId,
      viewerGuestId: viewer.guestId,
      viewerName: viewer.name,
      hand: room.hand ? projectClientHandState(room.hand, viewerSeat) : null,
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
      partyModifiers: room.partyModifiers,
      activeRaid: room.activeRaid,
      loanSharkOffer: room.loanSharkOffer,
      whiteboardStrokes: room.whiteboardStrokes,
    };
  }
}
