import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import type {
  AmbientPresetId,
  MusicSource,
  RoomMusicState,
  RoomWatchState,
  VoiceParticipant,
  WhiteboardStroke,
} from '@mahjongnow/engine';
import {
  advancePokerRunoutStreet,
  applyPokerAction,
  choosePokerBotAction,
  createInitialPokerTable,
  getLegalPokerActions,
  sanitizePokerTableForViewer,
  startBombPotHand,
  startNextPokerHand,
} from '@mahjongnow/engine/poker';
import type {
  PokerAction,
  PokerSeatIndex,
  PokerTableState,
} from '@mahjongnow/engine/poker';
import type { GuestSession } from './sessions.js';

export interface PokerRoomSeat {
  seat: PokerSeatIndex;
  guestId: string | null;
  name: string;
  isBot: boolean;
  connected: boolean;
  afkStrikes?: number;
}

export interface ClientPokerRoomState {
  code: string;
  hostGuestId: string;
  viewerGuestId: string;
  viewerSeat: PokerSeatIndex | null;
  highRoller: boolean;
  seats: PokerRoomSeat[];
  table: PokerTableState;
  turnDeadlineAt: number | null;
  turnDurationMs: number;
  music: RoomMusicState;
  watch: RoomWatchState;
  voiceParticipants: VoiceParticipant[];
  whiteboardStrokes: WhiteboardStroke[];
}

export interface PublicPokerRoomSummary {
  code: string;
  highRoller: boolean;
  smallBlind: number;
  bigBlind: number;
  handNumber: number;
  pot: number;
  street: string;
  humanCount: number;
  botCount: number;
  maxSeats: number;
  spectatorCount: number;
  viewerInRoom: boolean;
  canTakeBotSeat: boolean;
  seats: Array<{ seat: number; name: string; isBot: boolean; connected: boolean }>;
}

export interface PokerRoomStoreOptions {
  botDelayMs?: number;
  foldedBotDelayMs?: number;
  runoutDelayMs?: number;
  humanTurnTimeoutMs?: number;
  disconnectedTurnTimeoutMs?: number;
  idleTtlMs?: number;
}

const DEFAULT_POKER_BOT_NAMES = [
  'Dealer Bot',
  'Auntie Mei',
  'Ah Keung',
  'Boss Wong',
  'Siu Ling',
  'Uncle Fat',
  'Brother Hoi',
  'Sister Lan',
];

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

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
    const pathname = parsed.pathname.toLowerCase();
    if (host === 'spotify.link' || pathname.startsWith('/jam') || pathname.includes('/jam/')) {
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

interface PokerRoomRecord {
  code: string;
  hostGuestId: string;
  highRoller: boolean;
  seats: PokerRoomSeat[];
  table: PokerTableState;
  turnDeadlineAt: number | null;
  turnDurationMs: number;
  music: RoomMusicState;
  watch: RoomWatchState;
  voicePeers: Map<string, VoiceParticipant>;
  whiteboardStrokes: WhiteboardStroke[];
  spectators: Set<string>;
  sockets: Map<WebSocket, string>;
  stepTimer: ReturnType<typeof setTimeout> | null;
  createdAt: number;
  updatedAt: number;
}

export class PokerRoomStore {
  private readonly rooms = new Map<string, PokerRoomRecord>();
  private readonly botDelayMs: number;
  private readonly foldedBotDelayMs: number;
  private readonly runoutDelayMs: number;
  private readonly humanTurnTimeoutMs: number;
  private readonly disconnectedTurnTimeoutMs: number;
  private readonly idleTtlMs: number;
  private readonly gcTimer: ReturnType<typeof setInterval>;

  constructor(options: PokerRoomStoreOptions = {}) {
    this.botDelayMs = options.botDelayMs ?? 650;
    this.foldedBotDelayMs = options.foldedBotDelayMs ?? 240;
    this.runoutDelayMs = options.runoutDelayMs ?? 1050;
    this.humanTurnTimeoutMs = options.humanTurnTimeoutMs ?? 20_000;
    this.disconnectedTurnTimeoutMs = options.disconnectedTurnTimeoutMs ?? 6_000;
    this.idleTtlMs = options.idleTtlMs ?? 6 * 60 * 60 * 1000;

    this.gcTimer = setInterval(() => {
      this.pruneIdleRooms();
    }, 10 * 60 * 1000);
    this.gcTimer.unref?.();
  }

  private generateCode(): string {
    for (let attempt = 0; attempt < 32; attempt += 1) {
      let suffix = '';
      for (let i = 0; i < 4; i += 1) {
        suffix += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]!;
      }
      const code = `PK${suffix}`;
      if (!this.rooms.has(code)) return code;
    }
    return `PK${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  }

  private cleanName(raw: string | undefined, fallback: string): string {
    const trimmed = raw?.trim().slice(0, 24);
    return trimmed && trimmed.length > 0 ? trimmed : fallback;
  }

  private findSeatIndex(room: PokerRoomRecord, guestId: string): PokerSeatIndex | null {
    for (const s of room.seats) {
      if (!s.isBot && s.guestId === guestId) return s.seat;
    }
    return null;
  }

  private isMemberOrSpectator(room: PokerRoomRecord, guestId: string): boolean {
    if (this.findSeatIndex(room, guestId) !== null) return true;
    if (room.spectators.has(guestId)) return true;
    for (const gid of room.sockets.values()) {
      if (gid === guestId) return true;
    }
    return false;
  }

  private clearStepTimer(room: PokerRoomRecord): void {
    if (room.stepTimer) {
      clearTimeout(room.stepTimer);
      room.stepTimer = null;
    }
    room.turnDeadlineAt = null;
  }

  listPublicRooms(viewerGuestId?: string): PublicPokerRoomSummary[] {
    const out: PublicPokerRoomSummary[] = [];
    for (const room of this.rooms.values()) {
      const humanCount = room.seats.filter((s) => !s.isBot && s.guestId !== null).length;
      const botCount = room.seats.filter((s) => s.isBot).length;
      const viewerInRoom = Boolean(viewerGuestId && this.findSeatIndex(room, viewerGuestId) !== null);
      out.push({
        code: room.code,
        highRoller: room.highRoller,
        smallBlind: room.table.smallBlind,
        bigBlind: room.table.bigBlind,
        handNumber: room.table.handNumber,
        pot: room.table.pot,
        street: room.table.street,
        humanCount,
        botCount,
        maxSeats: room.seats.length,
        spectatorCount: room.spectators.size,
        viewerInRoom,
        canTakeBotSeat: botCount > 0,
        seats: room.seats.map((s) => ({
          seat: s.seat,
          name: s.name,
          isBot: s.isBot,
          connected: s.connected,
        })),
      });
    }
    return out.sort((a, b) => b.humanCount - a.humanCount || b.handNumber - a.handNumber);
  }

  private projectRoom(room: PokerRoomRecord, viewerGuestId: string): ClientPokerRoomState {
    const viewerSeat = this.findSeatIndex(room, viewerGuestId);
    return {
      code: room.code,
      hostGuestId: room.hostGuestId,
      viewerGuestId,
      viewerSeat,
      highRoller: room.highRoller,
      seats: room.seats.map((s) => ({ ...s })) as [
        PokerRoomSeat,
        PokerRoomSeat,
        PokerRoomSeat,
        PokerRoomSeat,
      ],
      table: sanitizePokerTableForViewer(room.table, viewerSeat),
      turnDeadlineAt: room.turnDeadlineAt,
      turnDurationMs: room.turnDurationMs,
      music: { ...room.music },
      watch: { ...room.watch },
      voiceParticipants: Array.from(room.voicePeers.values()).map((v) => ({ ...v })),
      whiteboardStrokes: room.whiteboardStrokes.map((st) => ({
        ...st,
        points: st.points.map((pt) => [pt[0], pt[1]] as [number, number]),
      })),
    };
  }

  updateGuestNameAcrossRooms(guestId: string, rawName: string): void {
    const clean = this.cleanName(rawName, 'Player');
    for (const room of this.rooms.values()) {
      let changed = false;
      for (const s of room.seats) {
        if (!s.isBot && s.guestId === guestId && s.name !== clean) {
          s.name = clean;
          const tp = room.table.players[s.seat];
          if (tp) tp.name = clean;
          changed = true;
        }
      }
      if (changed) {
        this.broadcastRoom(room);
      }
    }
  }

  broadcastChat(code: string, sender: GuestSession, rawText: string): boolean {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return false;
    const text = rawText.trim().slice(0, 200);
    if (!text) return false;
    const senderSeat = this.findSeatIndex(room, sender.guestId);
    const payload = JSON.stringify({
      type: 'chat_message',
      id: Date.now() + Math.floor(Math.random() * 1000),
      senderName: sender.name,
      senderSeat,
      isBot: false,
      text,
      timestamp: Date.now(),
    });
    for (const ws of room.sockets.keys()) {
      if (ws.readyState !== 1) continue;
      try {
        ws.send(payload);
      } catch {
        // ignore closed socket
      }
    }
    return true;
  }

  private broadcastSystemChat(room: PokerRoomRecord, text: string): void {
    const payload = JSON.stringify({
      type: 'chat_message',
      id: Date.now() + Math.floor(Math.random() * 1000),
      senderName: 'Table Referee',
      senderSeat: null,
      isBot: true,
      text,
      timestamp: Date.now(),
    });
    for (const ws of room.sockets.keys()) {
      if (ws.readyState !== 1) continue;
      try {
        ws.send(payload);
      } catch {
        // ignore closed socket
      }
    }
  }

  private broadcastRoom(room: PokerRoomRecord): void {
    for (const [ws, guestId] of room.sockets.entries()) {
      if (ws.readyState !== 1) continue;
      try {
        ws.send(
          JSON.stringify({
            type: 'poker_state',
            room: this.projectRoom(room, guestId),
          }),
        );
      } catch {
        // ignore broken pipe
      }
    }
  }

  private broadcastJson(room: PokerRoomRecord, payload: Record<string, unknown>): void {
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

  private scheduleStep(room: PokerRoomRecord): void {
    this.clearStepTimer(room);
    if (!this.rooms.has(room.code)) return;
    if (room.table.street === 'showdown') return;

    if (room.table.isAllInRunout) {
      room.stepTimer = setTimeout(() => {
        room.stepTimer = null;
        if (!this.rooms.has(room.code)) return;
        if (room.table.street === 'showdown' || !room.table.isAllInRunout) return;
        room.table = advancePokerRunoutStreet(room.table);
        room.updatedAt = Date.now();
        this.scheduleStep(room);
        this.broadcastRoom(room);
      }, this.runoutDelayMs);
      room.stepTimer.unref?.();
      return;
    }

    const actionSeat = room.table.actionSeat;
    if (actionSeat === null) return;
    const actor = room.table.players[actionSeat];
    if (!actor) return;

    // Human turn: enforce server-authoritative 20s shot clock (6s if disconnected) + AFK bot takeover
    if (!actor.isBot) {
      const seatMeta = room.seats[actionSeat];
      const timeoutMs =
        seatMeta && !seatMeta.connected
          ? this.disconnectedTurnTimeoutMs
          : this.humanTurnTimeoutMs;
      room.turnDurationMs = timeoutMs;
      room.turnDeadlineAt = Date.now() + timeoutMs;

      room.stepTimer = setTimeout(() => {
        room.stepTimer = null;
        room.turnDeadlineAt = null;
        if (!this.rooms.has(room.code)) return;
        if (
          room.table.street === 'showdown' ||
          room.table.isAllInRunout ||
          room.table.actionSeat !== actionSeat
        ) {
          return;
        }
        const currentActor = room.table.players[actionSeat];
        if (!currentActor || currentActor.isBot) return;

        const legal = getLegalPokerActions(room.table, actionSeat);
        const afkAction: PokerAction = legal.canCheck ? { kind: 'check' } : { kind: 'fold' };
        room.table = applyPokerAction(room.table, actionSeat, afkAction, '⏱ AFK auto-action');

        const meta = room.seats[actionSeat];
        if (meta && !meta.isBot) {
          meta.afkStrikes = (meta.afkStrikes ?? 0) + 1;
          if (meta.afkStrikes >= 2 || !meta.connected) {
            const oldName = meta.name;
            const botName = DEFAULT_POKER_BOT_NAMES[actionSeat] ?? `Bot ${actionSeat + 1}`;
            meta.isBot = true;
            meta.guestId = null;
            meta.connected = false;
            meta.afkStrikes = 0;
            meta.name = botName;
            const tp = room.table.players[actionSeat];
            if (tp) {
              tp.isBot = true;
              tp.name = botName;
            }
            this.broadcastSystemChat(
              room,
              `🤖 ${oldName} was AFK and replaced by ${botName} (seat freed!)`,
            );
          } else {
            this.broadcastSystemChat(
              room,
              `⏱ ${meta.name} timed out — auto-${afkAction.kind === 'check' ? 'checked' : 'folded'} (1/2 AFK)`,
            );
          }
        }

        room.updatedAt = Date.now();
        this.scheduleStep(room);
        this.broadcastRoom(room);
      }, timeoutMs);
      room.stepTimer.unref?.();
      return;
    }

    const humanPlayers = room.table.players.filter((p) => !p.isBot);
    const allHumansFolded = humanPlayers.length > 0 && humanPlayers.every((p) => p.folded);
    const delay = allHumansFolded ? this.foldedBotDelayMs : this.botDelayMs;

    room.stepTimer = setTimeout(() => {
      room.stepTimer = null;
      if (!this.rooms.has(room.code)) return;
      if (
        room.table.street === 'showdown' ||
        room.table.isAllInRunout ||
        room.table.actionSeat !== actionSeat
      ) {
        return;
      }
      const currentActor = room.table.players[actionSeat];
      if (!currentActor || !currentActor.isBot) return;

      const { action, banter } = choosePokerBotAction(room.table, actionSeat);
      room.table = applyPokerAction(room.table, actionSeat, action, banter);
      room.updatedAt = Date.now();
      this.scheduleStep(room);
      this.broadcastRoom(room);
    }, delay);
    room.stepTimer.unref?.();
  }

  createRoom(input: {
    hostGuestId: string;
    hostName?: string;
    highRoller?: boolean;
  }): ClientPokerRoomState {
    const code = this.generateCode();
    const highRoller = Boolean(input.highRoller);
    const hostName = this.cleanName(input.hostName, 'Host');
    const now = Date.now();

    const seatCount = 8;
    const table = createInitialPokerTable({
      playerName: hostName,
      startingChips: highRoller ? 10000 : 2000,
      smallBlind: highRoller ? 100 : 25,
      bigBlind: highRoller ? 200 : 50,
      seatCount,
    });

    const seats: PokerRoomSeat[] = table.players.map((tp) => ({
      seat: tp.seat,
      guestId: tp.seat === 0 ? input.hostGuestId : null,
      name: tp.seat === 0 ? hostName : tp.name,
      isBot: tp.seat !== 0,
      connected: tp.seat === 0,
    }));

    const room: PokerRoomRecord = {
      code,
      hostGuestId: input.hostGuestId,
      highRoller,
      seats,
      table,
      turnDeadlineAt: null,
      turnDurationMs: this.humanTurnTimeoutMs,
      music: createEmptyMusicState(),
      watch: createEmptyWatchState(),
      voicePeers: new Map(),
      whiteboardStrokes: [],
      spectators: new Set(),
      sockets: new Map(),
      stepTimer: null,
      createdAt: now,
      updatedAt: now,
    };

    this.rooms.set(code, room);
    this.scheduleStep(room);
    return this.projectRoom(room, input.hostGuestId);
  }

  getRoomState(code: string, viewerGuestId: string): ClientPokerRoomState | null {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return null;
    return this.projectRoom(room, viewerGuestId);
  }

  joinRoom(
    code: string,
    guestId: string,
    name?: string,
  ): { ok: true; room: ClientPokerRoomState } | { ok: false; error: string } {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) {
      return { ok: false, error: 'Poker room not found.' };
    }

    const cleanName = this.cleanName(name, 'Guest');
    const existingSeat = this.findSeatIndex(room, guestId);
    if (existingSeat !== null) {
      room.seats[existingSeat]!.connected = true;
      room.seats[existingSeat]!.afkStrikes = 0;
      room.seats[existingSeat]!.name = cleanName;
      room.table.players[existingSeat]!.name = cleanName;
      room.updatedAt = Date.now();
      if (room.table.actionSeat === existingSeat) {
        this.scheduleStep(room);
      }
      this.broadcastRoom(room);
      return { ok: true, room: this.projectRoom(room, guestId) };
    }

    // Take the first AI bot seat
    const openBotSeat = room.seats.find((s) => s.seat !== 0 && s.isBot);
    if (openBotSeat) {
      openBotSeat.guestId = guestId;
      openBotSeat.name = cleanName;
      openBotSeat.isBot = false;
      openBotSeat.connected = true;
      openBotSeat.afkStrikes = 0;

      const tablePlayer = room.table.players[openBotSeat.seat]!;
      tablePlayer.name = cleanName;
      tablePlayer.isBot = false;

      room.spectators.delete(guestId);
      room.updatedAt = Date.now();

      // If the bot timer was waiting on this exact seat, replace it with the 20s human shot clock
      if (room.table.actionSeat === openBotSeat.seat) {
        this.scheduleStep(room);
      }

      this.broadcastRoom(room);
      return { ok: true, room: this.projectRoom(room, guestId) };
    }

    // All 4 seats are human -> join as spectator
    room.spectators.add(guestId);
    room.updatedAt = Date.now();
    return { ok: true, room: this.projectRoom(room, guestId) };
  }

  applyAction(
    code: string,
    guestId: string,
    action: PokerAction,
  ): { ok: true; room: ClientPokerRoomState } | { ok: false; error: string } {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return { ok: false, error: 'Poker room not found.' };

    const seat = this.findSeatIndex(room, guestId);
    if (seat === null) {
      return { ok: false, error: 'You are not seated at this poker table.' };
    }
    if (room.table.street === 'showdown' || room.table.isAllInRunout) {
      return { ok: false, error: 'Hand is not accepting betting actions right now.' };
    }
    if (room.table.actionSeat !== seat) {
      return { ok: false, error: 'It is not your turn to act.' };
    }

    const nextTable = applyPokerAction(room.table, seat, action);
    if (nextTable === room.table) {
      return { ok: false, error: 'Illegal poker action.' };
    }

    if (room.seats[seat]) {
      room.seats[seat]!.afkStrikes = 0;
    }
    room.table = nextTable;
    room.updatedAt = Date.now();
    this.scheduleStep(room);
    this.broadcastRoom(room);
    return { ok: true, room: this.projectRoom(room, guestId) };
  }

  nextHand(
    code: string,
    guestId: string,
  ): { ok: true; room: ClientPokerRoomState } | { ok: false; error: string } {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return { ok: false, error: 'Poker room not found.' };

    const seat = this.findSeatIndex(room, guestId);
    if (seat === null) {
      return { ok: false, error: 'Only seated players can deal the next hand.' };
    }
    if (room.table.street !== 'showdown') {
      return { ok: false, error: 'Current hand is still in progress.' };
    }

    room.table = startNextPokerHand(room.table, undefined, { autoRebuyBots: true });
    room.updatedAt = Date.now();
    this.scheduleStep(room);
    this.broadcastRoom(room);
    return { ok: true, room: this.projectRoom(room, guestId) };
  }

  rebuy(
    code: string,
    guestId: string,
  ): { ok: true; room: ClientPokerRoomState } | { ok: false; error: string } {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return { ok: false, error: 'Poker room not found.' };

    const seat = this.findSeatIndex(room, guestId);
    if (seat === null) {
      return { ok: false, error: 'Only seated players can rebuy.' };
    }
    if (room.table.street !== 'showdown') {
      return { ok: false, error: 'Wait until showdown to rebuy chips.' };
    }
    const player = room.table.players[seat]!;
    if (player.chips >= room.table.bigBlind) {
      return { ok: false, error: 'You still have enough chips to play.' };
    }

    player.chips = room.table.startingChips;
    room.table = startNextPokerHand(room.table, undefined, { autoRebuyBots: true });
    room.updatedAt = Date.now();
    this.scheduleStep(room);
    this.broadcastRoom(room);
    return { ok: true, room: this.projectRoom(room, guestId) };
  }

  toggleStakes(
    code: string,
    guestId: string,
  ): { ok: true; room: ClientPokerRoomState } | { ok: false; error: string } {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return { ok: false, error: 'Poker room not found.' };

    const seat = this.findSeatIndex(room, guestId);
    if (seat === null) {
      return { ok: false, error: 'Only seated players can toggle stakes.' };
    }

    const hostSeat = this.findSeatIndex(room, room.hostGuestId);
    const hostPresent = hostSeat !== null && Boolean(room.seats[hostSeat]?.connected);
    if (hostPresent && guestId !== room.hostGuestId) {
      return { ok: false, error: 'Only the table host can change stakes.' };
    }

    room.highRoller = !room.highRoller;
    const nextTable = createInitialPokerTable({
      playerName: room.seats[0]!.name,
      startingChips: room.highRoller ? 10000 : 2000,
      smallBlind: room.highRoller ? 100 : 25,
      bigBlind: room.highRoller ? 200 : 50,
      seatCount: room.seats.length,
    });

    // Preserve all seated humans in their exact seats
    for (let i = 0; i < room.seats.length; i += 1) {
      const seatInfo = room.seats[i]!;
      const tp = nextTable.players[i]!;
      tp.name = seatInfo.name;
      tp.isBot = seatInfo.isBot;
    }

    room.table = nextTable;
    room.updatedAt = Date.now();
    this.scheduleStep(room);
    this.broadcastRoom(room);
    return { ok: true, room: this.projectRoom(room, guestId) };
  }

  /** PokerNow-style Host Custom Rules Sync (Starting Stack, Blinds, 4-8 Seats) */
  updateConfig(
    code: string,
    guestId: string,
    input: { startingChips?: number; smallBlind?: number; bigBlind?: number; seatCount?: number },
  ): { ok: true; room: ClientPokerRoomState } | { ok: false; error: string } {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return { ok: false, error: 'Poker room not found.' };
    const hostSeat = this.findSeatIndex(room, room.hostGuestId);
    const hostPresent = hostSeat !== null && Boolean(room.seats[hostSeat]?.connected);
    if (hostPresent && guestId !== room.hostGuestId) {
      return { ok: false, error: 'Only the table host can update custom poker rules.' };
    }
    const seatCount = Math.max(2, Math.min(8, Math.round(input.seatCount ?? room.seats.length)));
    const startingChips = Math.max(100, Math.min(1000000, Math.round(input.startingChips ?? room.table.startingChips)));
    const smallBlind = Math.max(5, Math.min(50000, Math.round(input.smallBlind ?? room.table.smallBlind)));
    const bigBlind = Math.max(smallBlind * 2, Math.min(100000, Math.round(input.bigBlind ?? room.table.bigBlind)));
    room.highRoller = bigBlind >= 100;

    const nextTable = createInitialPokerTable({
      playerName: room.seats[0]?.name || 'Host',
      startingChips,
      smallBlind,
      bigBlind,
      seatCount,
    });
    const nextSeats: PokerRoomSeat[] = nextTable.players.map((tp, i) => {
      const prev = room.seats[i];
      if (prev && !prev.isBot) {
        tp.name = prev.name;
        tp.isBot = false;
        return { ...prev, seat: tp.seat };
      }
      return { seat: tp.seat, guestId: null, name: tp.name, isBot: true, connected: false };
    });
    room.seats = nextSeats;
    room.table = nextTable;
    room.updatedAt = Date.now();
    this.scheduleStep(room);
    this.broadcastRoom(room);
    return { ok: true, room: this.projectRoom(room, guestId) };
  }

  /** PokerNow-style Bomb Pot: everyone antes 5×BB straight to the Flop! */
  startBombPot(
    code: string,
    guestId: string,
  ): { ok: true; room: ClientPokerRoomState } | { ok: false; error: string } {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return { ok: false, error: 'Poker room not found.' };
    if (this.findSeatIndex(room, guestId) === null) {
      return { ok: false, error: 'Only seated players can trigger a Bomb Pot.' };
    }
    room.table = startBombPotHand(room.table, 5);
    room.updatedAt = Date.now();
    this.scheduleStep(room);
    this.broadcastRoom(room);
    return { ok: true, room: this.projectRoom(room, guestId) };
  }

  attachSocket(code: string, socket: WebSocket, guest: GuestSession): boolean {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return false;

    room.sockets.set(socket, guest.guestId);
    const seatIdx = this.findSeatIndex(room, guest.guestId);
    if (seatIdx !== null) {
      room.seats[seatIdx]!.connected = true;
    } else {
      room.spectators.add(guest.guestId);
    }
    room.updatedAt = Date.now();

    if (socket.readyState === 1) {
      try {
        socket.send(
          JSON.stringify({
            type: 'poker_state',
            room: this.projectRoom(room, guest.guestId),
          }),
        );
      } catch {
        // ignore
      }
    }

    if (seatIdx !== null) {
      this.broadcastRoom(room);
    }
    return true;
  }

  detachSocket(code: string, socket: WebSocket): void {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return;

    const guestId = room.sockets.get(socket);
    room.sockets.delete(socket);
    if (!guestId) return;

    let stillConnected = false;
    for (const gid of room.sockets.values()) {
      if (gid === guestId) {
        stillConnected = true;
        break;
      }
    }

    if (!stillConnected) {
      let changed = false;
      const seatIdx = this.findSeatIndex(room, guestId);
      if (seatIdx !== null && room.seats[seatIdx]?.connected) {
        room.seats[seatIdx]!.connected = false;
        changed = true;
        if (
          room.table.actionSeat === seatIdx &&
          room.table.street !== 'showdown' &&
          !room.table.isAllInRunout
        ) {
          this.scheduleStep(room);
        }
      }
      if (room.voicePeers.delete(guestId)) {
        this.broadcastJson(room, { type: 'voice_peer_left', guestId });
        changed = true;
      }
      if (changed) {
        room.updatedAt = Date.now();
        this.broadcastRoom(room);
      }
    }
  }

  // =========================================================================
  // Shared Music, Watch Together, Voice, Whiteboard & Chaos Relay
  // =========================================================================

  setMusic(
    code: string,
    actor: GuestSession,
    input: {
      url?: string;
      presetId?: AmbientPresetId;
      title?: string;
      source?: 'tab_stream';
    },
  ): { ok: boolean; error?: string } {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return { ok: false, error: 'Poker room not found.' };
    if (!this.isMemberOrSpectator(room, actor.guestId)) {
      return { ok: false, error: 'Connect to the poker room first.' };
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
      return { ok: true };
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
      return { ok: true };
    }

    if (typeof input.url === 'string' && input.url.trim().length > 0) {
      const parsed = parseMusicUrl(input.url);
      if (!parsed) {
        return {
          ok: false,
          error:
            'Paste an https:// Spotify, Spotify Jam, SoundCloud, or YouTube link — or stream your music tab directly.',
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
      return { ok: true };
    }

    return { ok: false, error: 'Provide a Spotify/SoundCloud/YouTube URL or choose a station.' };
  }

  controlMusic(
    code: string,
    actor: GuestSession,
    command: 'play' | 'pause' | 'seek' | 'stop',
    positionSec?: number,
  ): { ok: boolean; error?: string } {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return { ok: false, error: 'Poker room not found.' };
    if (!this.isMemberOrSpectator(room, actor.guestId)) {
      return { ok: false, error: 'Connect to the poker room first.' };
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
        positionSec:
          positionSec !== undefined && Number.isFinite(positionSec)
            ? Math.max(0, positionSec)
            : livePos,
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
      const target =
        positionSec !== undefined && Number.isFinite(positionSec) ? Math.max(0, positionSec) : 0;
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
    return { ok: true };
  }

  relayMusicSignal(
    code: string,
    fromGuest: GuestSession,
    toGuestId: string,
    signal: unknown,
  ): boolean {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room || !this.isMemberOrSpectator(room, fromGuest.guestId)) return false;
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

  requestMusicStream(code: string, listener: GuestSession): boolean {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room || room.music.source !== 'tab_stream' || !room.music.djGuestId) return false;
    if (room.music.djGuestId === listener.guestId) return false;
    return this.relayMusicSignal(code, listener, room.music.djGuestId, { kind: 'request_stream' });
  }

  setWatch(
    code: string,
    actor: GuestSession,
    input: { url?: string; source?: 'screen_share'; title?: string },
  ): { ok: boolean; error?: string } {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return { ok: false, error: 'Poker room not found.' };
    if (!this.isMemberOrSpectator(room, actor.guestId)) {
      return { ok: false, error: 'Connect to the poker room first.' };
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
      return { ok: true };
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
      return { ok: true };
    }

    return { ok: false, error: 'Provide a YouTube link or start a Screen Share.' };
  }

  controlWatch(
    code: string,
    actor: GuestSession,
    command: 'play' | 'pause' | 'seek' | 'stop',
    positionSec?: number,
  ): { ok: boolean; error?: string } {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return { ok: false, error: 'Poker room not found.' };
    if (!this.isMemberOrSpectator(room, actor.guestId)) {
      return { ok: false, error: 'Connect to the poker room first.' };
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
        positionSec:
          positionSec !== undefined && Number.isFinite(positionSec)
            ? Math.max(0, positionSec)
            : livePos,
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
      const target =
        positionSec !== undefined && Number.isFinite(positionSec) ? Math.max(0, positionSec) : 0;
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
    return { ok: true };
  }

  relayWatchSignal(
    code: string,
    fromGuest: GuestSession,
    toGuestId: string,
    signal: unknown,
  ): boolean {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room || !this.isMemberOrSpectator(room, fromGuest.guestId)) return false;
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
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room || room.watch.source !== 'screen_share' || !room.watch.hostGuestId) return false;
    if (room.watch.hostGuestId === viewer.guestId) return false;
    return this.relayWatchSignal(code, viewer, room.watch.hostGuestId, { kind: 'request_stream' });
  }

  joinVoice(code: string, guest: GuestSession, muted = false): boolean {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room || !this.isMemberOrSpectator(room, guest.guestId)) return false;
    const rawSeat = this.findSeatIndex(room, guest.guestId);
    room.voicePeers.set(guest.guestId, {
      guestId: guest.guestId,
      name: guest.name,
      seat: rawSeat !== null ? ((rawSeat % 4) as 0 | 1 | 2 | 3) : null,
      muted,
    });
    room.updatedAt = Date.now();
    this.broadcastRoom(room);
    return true;
  }

  leaveVoice(code: string, guest: GuestSession): boolean {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return false;
    if (room.voicePeers.delete(guest.guestId)) {
      this.broadcastJson(room, { type: 'voice_peer_left', guestId: guest.guestId });
      room.updatedAt = Date.now();
      this.broadcastRoom(room);
    }
    return true;
  }

  setVoiceMute(code: string, guest: GuestSession, muted: boolean): boolean {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return false;
    const existing = room.voicePeers.get(guest.guestId);
    if (!existing) return false;
    existing.muted = muted;
    room.updatedAt = Date.now();
    this.broadcastRoom(room);
    return true;
  }

  relayVoiceSignal(
    code: string,
    fromGuest: GuestSession,
    toGuestId: string,
    signal: unknown,
  ): boolean {
    const room = this.rooms.get(code.trim().toUpperCase());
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
          // ignore
        }
      }
    }
    return delivered;
  }

  relayVoiceAudio(
    code: string,
    fromGuest: GuestSession,
    data: string,
    sampleRate = 16000,
  ): boolean {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return false;
    if (!room.voicePeers.has(fromGuest.guestId)) return false;
    if (!data || data.length > 16000) return false;

    const sr = Number.isFinite(sampleRate)
      ? Math.min(48000, Math.max(8000, Math.round(sampleRate)))
      : 16000;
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
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room || !this.isMemberOrSpectator(room, session.guestId)) return false;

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

  clearWhiteboard(code: string, session: GuestSession): boolean {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room || !this.isMemberOrSpectator(room, session.guestId)) return false;
    room.whiteboardStrokes = [];
    room.updatedAt = Date.now();
    this.broadcastJson(room, {
      type: 'whiteboard_clear',
      byGuestId: session.guestId,
      byName: session.name,
    });
    return true;
  }

  relayChaosEvent(code: string, session: GuestSession, event: unknown): boolean {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room || !this.isMemberOrSpectator(room, session.guestId)) return false;
    const fromSeat = this.findSeatIndex(room, session.guestId);
    this.broadcastJson(room, {
      type: 'chaos_event',
      fromGuestId: session.guestId,
      fromSeat,
      event,
    });
    return true;
  }

  private pruneIdleRooms(): void {
    const cutoff = Date.now() - this.idleTtlMs;
    for (const [code, room] of this.rooms.entries()) {
      if (room.sockets.size === 0 && room.updatedAt < cutoff) {
        this.clearStepTimer(room);
        this.rooms.delete(code);
      }
    }
  }

  dispose(): void {
    clearInterval(this.gcTimer);
    for (const room of this.rooms.values()) {
      this.clearStepTimer(room);
      for (const ws of room.sockets.keys()) {
        try {
          ws.close(1001, 'Server shutting down');
        } catch {
          // ignore
        }
      }
      room.sockets.clear();
    }
    this.rooms.clear();
  }
}
