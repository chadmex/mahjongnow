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
