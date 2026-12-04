import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  SEAT_WINDS,
  WINDS,
  applyAction,
  chooseBotAction,
  createInitialHand,
  expirePendingClaim,
  projectClientHandState,
} from '@mahjongnow/engine';
import type {
  ClientRoomState,
  HandState,
  PlayerAction,
  RoomMode,
  RoomStatus,
  SeatIndex,
  SeatParticipant,
  WindCode,
} from '@mahjongnow/engine';
import type { GuestSession } from './sessions.js';

const BOT_NAMES = ['Bot Mei', 'Bot Kenji', 'Bot Siu', 'Bot Lin'];
const STARTING_SCORE = 1000;
const RULESET_NAME = 'Hong Kong 136-Tile (v1 · 0 Min Fan)';

interface SeatSlot {
  seat: SeatIndex;
  kind: 'human' | 'bot' | 'empty';
  guestId: string | null;
  name: string;
  isHost: boolean;
  score: number;
}

interface RoomRecord {
  code: string;
  mode: RoomMode;
  status: RoomStatus;
  hostGuestId: string;
  seats: Record<SeatIndex, SeatSlot>;
  hand: HandState | null;
  handCount: number;
  prevalentWindIndex: number;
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
    this.botDelayMs = options.botDelayMs ?? 620;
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

  createRoom(host: GuestSession, mode: RoomMode): ClientRoomState {
    let code = generateRoomCode();
    while (this.rooms.has(code)) {
      code = generateRoomCode();
    }

    const now = Date.now();
    const seats: Record<SeatIndex, SeatSlot> = {
      0: {
        seat: 0,
        kind: 'human',
        guestId: host.guestId,
        name: host.name,
        isHost: true,
        score: STARTING_SCORE,
      },
      1: {
        seat: 1,
        kind: mode === 'solo' ? 'bot' : 'empty',
        guestId: null,
        name: mode === 'solo' ? BOT_NAMES[0]! : 'Open Seat',
        isHost: false,
        score: STARTING_SCORE,
      },
      2: {
        seat: 2,
        kind: mode === 'solo' ? 'bot' : 'empty',
        guestId: null,
        name: mode === 'solo' ? BOT_NAMES[1]! : 'Open Seat',
        isHost: false,
        score: STARTING_SCORE,
      },
      3: {
        seat: 3,
        kind: mode === 'solo' ? 'bot' : 'empty',
        guestId: null,
        name: mode === 'solo' ? BOT_NAMES[2]! : 'Open Seat',
        isHost: false,
        score: STARTING_SCORE,
      },
    };

    const room: RoomRecord = {
      code,
      mode,
      status: mode === 'solo' ? 'playing' : 'lobby',
      hostGuestId: host.guestId,
      seats,
      hand: null,
      handCount: 0,
      prevalentWindIndex: 0,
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
      score: STARTING_SCORE,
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
    let botIdx = 0;
    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      if (room.seats[s].kind === 'empty') {
        room.seats[s] = {
          seat: s,
          kind: 'bot',
          guestId: null,
          name: BOT_NAMES[botIdx % BOT_NAMES.length]!,
          isHost: false,
          score: STARTING_SCORE,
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
      handNumber: room.handCount,
      prevalentWind,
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
        }, Math.min(360, this.botDelayMs));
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
    if (room.sockets.delete(ws)) {
      this.broadcastRoom(room);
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

    return {
      roomCode: room.code,
      mode: room.mode,
      status: room.status,
      rulesetId: 'hk-136-v1',
      rulesetName: RULESET_NAME,
      seats,
      viewerSeat,
      viewerIsHost: room.hostGuestId === viewer.guestId,
      viewerGuestId: viewer.guestId,
      viewerName: viewer.name,
      hand: room.hand ? projectClientHandState(room.hand, viewerSeat) : null,
      invitePath: `/room/${room.code}`,
      canJoin,
      joinBlockedReason,
    };
  }
}
