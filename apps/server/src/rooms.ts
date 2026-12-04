import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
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
  ChatMessage,
  ClientRoomState,
  HandState,
  MusicSource,
  PlayerAction,
  RoomMode,
  RoomMusicState,
  RoomStatus,
  RoomWatchState,
  RulesetId,
  SeatIndex,
  SeatParticipant,
  TileKind,
  VoiceParticipant,
  WindCode,
} from '@mahjongnow/engine';
import type { GuestSession } from './sessions.js';

const BOT_NAMES = ['Bot Mei', 'Bot Kenji', 'Bot Siu', 'Bot Lin'];

interface SeatSlot {
  seat: SeatIndex;
  kind: 'human' | 'bot' | 'empty';
  guestId: string | null;
  name: string;
  isHost: boolean;
  score: number;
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
    isPlaying: true,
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
  if (!YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase())) return null;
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
      .map((seg) =>
        decodeURIComponent(seg)
          .replace(/[-_]+/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase()),
      )
      .join(' — ');
    return {
      source: 'soundcloud',
      url: parsed.toString(),
      fallbackTitle: titlePart || 'SoundCloud Track',
    };
  }

  if (YOUTUBE_HOSTS.has(host)) {
    return {
      source: 'youtube',
      url: parsed.toString(),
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

interface RoomRecord {
  code: string;
  mode: RoomMode;
  rulesetId: RulesetId;
  status: RoomStatus;
  hostGuestId: string;
  seats: Record<SeatIndex, SeatSlot>;
  hand: HandState | null;
  handCount: number;
  prevalentWindIndex: number;
  carryoverRiichiSticks: number;
  music: RoomMusicState;
  watch: RoomWatchState;
  voicePeers: Map<string, VoicePeerSlot>;
  chatMessages: ChatMessage[];
  nextChatId: number;
  /** Applied action IDs to guarantee idempotent retries (no double discard or claim) */
  appliedActionIds: Set<string>;
  /** Connected websockets keyed by socket, storing viewer guestId */
  sockets: Map<WebSocket, string>;
  /** Active timers for bot pacing and claim expiration */
  botTimer: ReturnType<typeof setTimeout> | null;
  claimTimer: ReturnType<typeof setTimeout> | null;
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
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly botDelayMs: number;
  private readonly claimTimeoutMs: number | undefined;

  constructor(options: RoomManagerOptions = {}) {
    this.botDelayMs = options.botDelayMs ?? 450;
    this.claimTimeoutMs = options.claimTimeoutMs;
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

  dispose(): void {
    for (const room of this.rooms.values()) {
      this.clearTimers(room);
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

  createRoom(host: GuestSession, mode: RoomMode, rulesetId: RulesetId = 'hk-136-v1'): ClientRoomState {
    let code = generateRoomCode();
    while (this.rooms.has(code)) {
      code = generateRoomCode();
    }

    const now = Date.now();
    const meta = getRulesetMeta(rulesetId);
    const startingScore = meta.startingScore;
    const seats: Record<SeatIndex, SeatSlot> = {
      0: {
        seat: 0,
        kind: 'human',
        guestId: host.guestId,
        name: host.name,
        isHost: true,
        score: startingScore,
      },
      1: {
        seat: 1,
        kind: mode === 'solo' ? 'bot' : 'empty',
        guestId: null,
        name: mode === 'solo' ? BOT_NAMES[0]! : 'Open Seat',
        isHost: false,
        score: startingScore,
      },
      2: {
        seat: 2,
        kind: mode === 'solo' ? 'bot' : 'empty',
        guestId: null,
        name: mode === 'solo' ? BOT_NAMES[1]! : 'Open Seat',
        isHost: false,
        score: startingScore,
      },
      3: {
        seat: 3,
        kind: mode === 'solo' ? 'bot' : 'empty',
        guestId: null,
        name: mode === 'solo' ? BOT_NAMES[2]! : 'Open Seat',
        isHost: false,
        score: startingScore,
      },
    };

    const room: RoomRecord = {
      code,
      mode,
      rulesetId,
      status: mode === 'solo' ? 'playing' : 'lobby',
      hostGuestId: host.guestId,
      seats,
      hand: null,
      handCount: 0,
      prevalentWindIndex: 0,
      carryoverRiichiSticks: 0,
      music: createDefaultRoomMusicState(now),
      watch: createEmptyWatchState(),
      voicePeers: new Map(),
      chatMessages: [],
      nextChatId: 1,
      appliedActionIds: new Set<string>(),
      sockets: new Map(),
      botTimer: null,
      claimTimer: null,
      createdAt: now,
      updatedAt: now,
    };

    this.rooms.set(code, room);

    if (mode === 'solo') {
      this.dealNewHand(room);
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
      if (slot.kind === 'human' && slot.guestId === guest.guestId && slot.name !== guest.name) {
        slot.name = guest.name;
        changed = true;
      }
    }
    const voicePeer = room.voicePeers.get(guest.guestId);
    if (voicePeer && voicePeer.name !== guest.name) {
      voicePeer.name = guest.name;
      changed = true;
    }
    return changed;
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

    // Fill any empty seats with clearly labeled bots
    const startingScore = getRulesetMeta(room.rulesetId).startingScore;
    let botIdx = 0;
    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      if (room.seats[s].kind === 'empty') {
        room.seats[s] = {
          seat: s,
          kind: 'bot',
          guestId: null,
          name: BOT_NAMES[botIdx % BOT_NAMES.length]!,
          isHost: false,
          score: startingScore,
        };
        botIdx += 1;
      }
    }

    this.dealNewHand(room);
    this.broadcastRoom(room);
    return { ok: true, state: this.projectRoomForGuest(room, requester) };
  }

  startNextHand(code: string, requester: GuestSession): RoomActionResult {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { ok: false, error: 'Table not found.' };

    const seat = this.findSeatForGuest(room, requester.guestId);
    if (seat === null) {
      return { ok: false, error: 'Only seated players can deal the next hand.' };
    }
    if (room.hand && room.hand.phase !== 'finished') {
      return { ok: false, error: 'The current hand is still in progress.' };
    }

    // Rotate seats counter-clockwise unless East (seat 0) won
    const eastRetains =
      room.hand?.result?.type === 'win' && room.hand.result.winner === 0;
    if (room.hand && !eastRetains) {
      const prev = room.seats;
      const rotated: Record<SeatIndex, SeatSlot> = {
        0: { ...prev[1], seat: 0 },
        1: { ...prev[2], seat: 1 },
        2: { ...prev[3], seat: 2 },
        3: { ...prev[0], seat: 3 },
      };
      room.seats = rotated;
      if (room.handCount % 4 === 0) {
        room.prevalentWindIndex = (room.prevalentWindIndex + 1) % 4;
      }
    }

    this.dealNewHand(room);
    this.broadcastRoom(room);
    return { ok: true, state: this.projectRoomForGuest(room, requester) };
  }

  private dealNewHand(room: RoomRecord): void {
    this.clearTimers(room);
    room.handCount += 1;
    const prevalentWind: WindCode = WINDS[room.prevalentWindIndex]!;
    room.hand = createInitialHand({
      rulesetId: room.rulesetId,
      handNumber: room.handCount,
      prevalentWind,
      carryoverRiichiSticks: room.carryoverRiichiSticks,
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

    // 1. If in discard phase and active seat is a bot -> schedule bot action
    if (hand.phase === 'discard') {
      const activeSlot = room.seats[hand.activeSeat];
      if (activeSlot.kind === 'bot') {
        room.botTimer = setTimeout(() => {
          room.botTimer = null;
          this.runBotStep(room.code);
        }, this.botDelayMs);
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
        room.botTimer = setTimeout(() => {
          room.botTimer = null;
          this.runBotStep(room.code);
        }, Math.min(240, this.botDelayMs));
      }

      const pendingHumanExists = pc.eligibleSeats.some(
        (s) => room.seats[s].kind === 'human' && pc.responses[s] === undefined,
      );

      if (pendingHumanExists) {
        const remainingMs = this.claimTimeoutMs ?? Math.max(1000, pc.deadlineAt - Date.now());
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
      const action = chooseBotAction(hand, seat);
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
      const action = chooseBotAction(hand, pendingBotSeat);
      if (!action) return;
      const nextHand = applyAction(hand, pendingBotSeat, action, Date.now());
      this.commitHandTransition(room, nextHand);
    }
  }

  attachSocket(code: string, ws: WebSocket, guest: GuestSession): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return false;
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
      // If this guest has no other sockets in the room, cleanly remove them from voice chat & tab DJ
      if (guestId && !this.isGuestConnected(room, guestId)) {
        if (room.voicePeers.delete(guestId)) {
          this.broadcastJson(room, { type: 'voice_peer_left', guestId });
        }
        if (room.music.source === 'tab_stream' && room.music.djGuestId === guestId) {
          room.music = {
            ...createEmptyMusicState(),
            version: room.music.version + 1,
          };
        }
        if (room.watch.source === 'screen_share' && room.watch.hostGuestId === guestId) {
          room.watch = {
            ...createEmptyWatchState(),
            version: room.watch.version + 1,
          };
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
        positionSec: positionSec !== undefined && Number.isFinite(positionSec) ? Math.max(0, positionSec) : cur.positionSec,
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
    if (!room) return false;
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
    if (!room) return false;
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
        positionSec: positionSec !== undefined && Number.isFinite(positionSec) ? Math.max(0, positionSec) : cur.positionSec,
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
    if (!room) return false;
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

  /** Ephemeral Table Chat message */
  addChatMessage(code: string, sender: GuestSession, rawText: string): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return false;
    const text = rawText.trim().slice(0, 200);
    if (!text) return false;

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
    return true;
  }

  /** Ephemeral quick Mahjong reaction bubble above player seat */
  broadcastReaction(code: string, sender: GuestSession, emoji: string, label: string): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return false;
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

  /** Ephemeral VR Chaos slapstick shenanigans (slap, tile bonk, slipper, pie, tomato, coffee, boba, duck, table slam) */
  broadcastChaosEvent(
    code: string,
    sender: GuestSession,
    input: {
      kind:
        | 'slap'
        | 'tile_bonk'
        | 'slipper'
        | 'pie'
        | 'tomato'
        | 'coffee'
        | 'boba'
        | 'duck'
        | 'table_slam';
      targetSeat: SeatIndex | null;
      tileKind?: TileKind;
    },
  ): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return false;
    const validKinds = new Set([
      'slap',
      'tile_bonk',
      'slipper',
      'pie',
      'tomato',
      'coffee',
      'boba',
      'duck',
      'table_slam',
    ]);
    if (!validKinds.has(input.kind)) return false;

    const fromSeat = this.findSeatForGuest(room, sender.guestId);
    const targetSeat =
      input.targetSeat !== null && [0, 1, 2, 3].includes(input.targetSeat)
        ? input.targetSeat
        : null;

    this.broadcastJson(room, {
      type: 'chaos_event',
      id: Date.now() + Math.random(),
      fromGuestId: sender.guestId,
      fromName: sender.name,
      fromSeat,
      targetSeat,
      kind: input.kind,
      tileKind: input.tileKind ?? null,
      timestamp: Date.now(),
    });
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

  private broadcastRoom(room: RoomRecord): void {
    for (const [ws, guestId] of room.sockets.entries()) {
      if (ws.readyState !== 1) continue; // OPEN
      const guestSeat = this.findSeatForGuest(room, guestId);
      const guestName =
        guestSeat !== null ? room.seats[guestSeat].name : 'Guest';
      const payload = {
        type: 'room_state',
        state: this.projectRoomForGuest(room, {
          token: '',
          guestId,
          name: guestName,
          createdAt: 0,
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
      };
    }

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

    const meta = getRulesetMeta(room.rulesetId);
    return {
      roomCode: room.code,
      mode: room.mode,
      status: room.status,
      rulesetId: room.rulesetId,
      rulesetShortName: meta.shortName,
      rulesetName: meta.name,
      roundTargetHands: meta.roundTargetHands,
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
    };
  }
}
