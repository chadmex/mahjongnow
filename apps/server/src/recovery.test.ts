import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type WebSocket from 'ws';
import { RoomManager } from './rooms.js';
import { SessionStore } from './sessions.js';

const sessions = new SessionStore();
const host = sessions.create('East');
const peer = sessions.create('South');
const watcher = sessions.create('Observer');
const socket = () => ({ readyState: 1, send: vi.fn() }) as unknown as WebSocket;
let rooms: RoomManager;
let code: string;
let owner: WebSocket;
let other: WebSocket;

beforeEach(() => {
  vi.useFakeTimers();
  rooms = new RoomManager({ botDelayMs: 60000 });
  code = rooms.createRoom(host, 'private', 'hk-136-v1', { turnTimerPreset: 'off' }).roomCode;
  rooms.attachSocket(code, owner = socket(), host);
  rooms.joinRoom(code, peer);
  rooms.attachSocket(code, other = socket(), peer);
});
afterEach(() => {
  rooms.dispose();
  vi.useRealTimers();
});

it('starts the idle window when the final connection leaves a quiet table', () => {
  vi.advanceTimersByTime(60000);
  rooms.detachSocket(code, owner);
  rooms.detachSocket(code, other);
  expect(rooms.pruneIdleRooms(30000)).toBe(0);
  vi.advanceTimersByTime(30001);
  expect(rooms.pruneIdleRooms(30000)).toBe(1);
});

it('retains control across multiple tabs and a brief disconnect', () => {
  const tab = socket();
  rooms.attachSocket(code, tab, host);
  rooms.detachSocket(code, owner);
  vi.advanceTimersByTime(20000);
  rooms.detachSocket(code, tab);
  vi.advanceTimersByTime(14000);
  rooms.attachSocket(code, socket(), host);
  vi.advanceTimersByTime(20000);
  expect(rooms.getRoomState(code, host)?.viewerIsHost).toBe(true);
});

it('lets a seated successor start and preserves the returning owner?s seat', () => {
  rooms.detachSocket(code, owner);
  vi.advanceTimersByTime(15000);
  expect(rooms.startPrivateRoom(code, host).ok).toBe(false);
  expect(rooms.startPrivateRoom(code, peer).ok).toBe(true);
  rooms.attachSocket(code, socket(), host);
  const state = rooms.getRoomState(code, host)!;
  expect(state.viewerSeat).toBe(0);
  expect(state.viewerIsHost).toBe(false);
  expect(state.seats[1].isHost).toBe(true);
  vi.advanceTimersByTime(3000);
  expect(rooms.getRoomState(code, host)?.hand?.version).toBe(state.hand?.version);
});

it('advances an untimed hand after the active host drops', () => {
  const hand = rooms.startPrivateRoom(code, host).state!.hand!;
  expect(hand.activeSeat).toBe(0);
  rooms.detachSocket(code, owner);
  vi.advanceTimersByTime(16500);
  const state = rooms.getRoomState(code, peer)!;
  expect(state.viewerIsHost).toBe(true);
  expect(state.hand!.version).toBeGreaterThan(hand.version);
});

it('never promotes spectators or auto-plays untimed turns for them', () => {
  const hand = rooms.startPrivateRoom(code, host).state!.hand!;
  rooms.attachSocket(code, socket(), watcher);
  rooms.detachSocket(code, owner);
  rooms.detachSocket(code, other);
  vi.advanceTimersByTime(30000);
  expect(rooms.getRoomState(code, watcher)?.viewerIsHost).toBe(false);
  expect(rooms.getRoomState(code, watcher)?.hand?.version).toBe(hand.version);
  rooms.attachSocket(code, socket(), peer);
  expect(rooms.getRoomState(code, peer)?.viewerIsHost).toBe(true);
});

it('pauses a solo hand on the last owner disconnect even with a spectator watching', () => {
  const solo = rooms.createRoom(host, 'solo', 'hk-136-v1', { turnTimerPreset: 'standard' });
  const tab = socket();
  rooms.attachSocket(solo.roomCode, tab, host);
  rooms.attachSocket(solo.roomCode, socket(), watcher);
  rooms.detachSocket(solo.roomCode, tab);
  vi.advanceTimersByTime(90000);
  const state = rooms.getRoomState(solo.roomCode, host)!;
  expect(state.hand?.version).toBe(solo.hand?.version);
  expect(state.hand?.turnDeadlineAt).toBeNull();
  rooms.attachSocket(solo.roomCode, socket(), host);
  expect(rooms.getRoomState(solo.roomCode, host)?.hand?.turnDeadlineAt).toBeGreaterThan(Date.now());
});

it('rejects spectator rule changes before applying any part of a mixed patch', () => {
  const solo = rooms.createRoom(host, 'solo');
  rooms.attachSocket(solo.roomCode, socket(), watcher);
  const patch = rooms.updateRoomSettings(solo.roomCode, watcher, {
    turnTimerPreset: 'blitz', botSpeed: 'turbo', partyModifiers: { blitzClock: true },
  });
  expect(patch.ok).toBe(false);
  const after = rooms.getRoomState(solo.roomCode, host)!;
  expect(after.botSpeed).toBe(solo.botSpeed);
  expect(after.turnTimerPreset).toBe(solo.turnTimerPreset);
  expect(after.partyModifiers).toEqual(solo.partyModifiers);
});

it('keeps the shot clock running after an ORAMA tier update changes the hand version', () => {
  const id = rooms.createRoom(host, 'private', 'orama-18', { turnTimerPreset: 'standard' }).roomCode;
  const hand = rooms.startPrivateRoom(id, host).state!.hand!;
  rooms.updateRoomSettings(id, host, { oramaLevel: 'pemula' });
  vi.advanceTimersByTime(hand.turnDeadlineAt! - Date.now() + 151);
  expect(rooms.getRoomState(id, host)?.hand?.version).toBeGreaterThan(hand.version + 1);
});

it('shows a late guest their own rack after taking a bot seat and reconnecting', () => {
  rooms.startPrivateRoom(code, host);
  const tab = socket();
  rooms.attachSocket(code, tab, watcher);
  const watching = rooms.getRoomState(code, watcher)!;
  expect(watching.viewerSeat).toBeNull();
  expect(watching.canTakeOverBotSeats).toContain(2);
  expect(watching.hand!.players[2].concealed).toBeNull();
  rooms.takeOverBotSeat(code, watcher, 2);
  const tiles = rooms.getRoomState(code, watcher)!.hand!.players[2].concealed;
  expect(tiles).toHaveLength(13);
  rooms.detachSocket(code, tab);
  rooms.attachSocket(code, socket(), watcher);
  const resumed = rooms.getRoomState(code, watcher)!;
  expect(resumed.viewerSeat).toBe(2);
  expect(resumed.hand!.players[2].concealed).toEqual(tiles);
  expect(resumed.hand!.players[1].concealed).toBeNull();
  expect(rooms.getRoomState(code, peer)!.hand!.players[2].concealed).toBeNull();
});
