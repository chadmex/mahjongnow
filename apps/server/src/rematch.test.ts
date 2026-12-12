import { afterEach, beforeEach, expect, it } from 'vitest';
import type WebSocket from 'ws';
import { RoomManager } from './rooms.js';
import { SessionStore } from './sessions.js';

const sessions = new SessionStore();
const host = sessions.create('East');
const peer = sessions.create('South');
const spectator = sessions.create('Observer');
let rooms: RoomManager;
let code: string;

beforeEach(() => {
  rooms = new RoomManager();
  code = rooms.createRoom(host, 'private').roomCode;
  rooms.joinRoom(code, peer);
});
afterEach(() => rooms.dispose());

function finishMatch() {
  rooms.startPrivateRoom(code, host);
  // Isolate voting from scoring and bot pacing with an end-of-match fixture.
  const room = rooms['rooms'].get(code)!;
  room.status = 'hand_over';
  room.matchComplete = true;
  room.hand!.phase = 'finished';
  room.hand!.result = {
    type: 'draw', reason: 'wall_exhausted', summary: 'Draw',
    scoreDeltas: { 0: 0, 1: 0, 2: 0, 3: 0 },
  };
}

it('cannot deal through the next-hand route before the host starts', () => {
  expect(rooms.startNextHand(code, peer).ok).toBe(false);
  expect(rooms.startNextHand(code, host).ok).toBe(false);
  expect(rooms.getRoomState(code, host)?.status).toBe('lobby');
  expect(rooms.startPrivateRoom(code, host).ok).toBe(true);
  expect(rooms.startNextHand(code, peer).duplicate).toBe(true);
});

it('requires all human votes, excludes spectators and honors a withdrawn vote', () => {
  finishMatch();
  expect(rooms.toggleRematchVote(code, spectator, { ready: true }).ok).toBe(false);
  rooms.toggleRematchVote(code, host, { ready: true, doubleStakes: true });
  expect(rooms.startNextHand(code, host).ok).toBe(false);
  rooms.toggleRematchVote(code, host, { ready: false });
  rooms.toggleRematchVote(code, peer, { ready: true, doubleStakes: true });
  const waiting = rooms.getRoomState(code, host)!;
  expect(waiting.rematchState?.readyGuestIds).toEqual([peer.guestId]);
  expect(waiting.rematchState?.doubleStakesGuestIds).toEqual([peer.guestId]);
  const next = rooms.toggleRematchVote(code, host, { ready: true }).state!;
  expect(next.status).toBe('playing');
  expect(next.stakeMultiplier).toBe(1);
  expect(next.rematchState).toBeNull();
});

it('doubles the next match only on unanimous explicit double votes', () => {
  finishMatch();
  rooms.toggleRematchVote(code, host, { ready: true, doubleStakes: true });
  const next = rooms.toggleRematchVote(code, peer, { ready: true, doubleStakes: true }).state!;
  expect(next.stakeMultiplier).toBe(2);
  expect(next.status).toBe('playing');
});

it('withdraws a ready vote only when the last tab leaves', () => {
  finishMatch();
  const first = { readyState: 1, send() {} } as unknown as WebSocket;
  const second = { readyState: 1, send() {} } as unknown as WebSocket;
  rooms.attachSocket(code, first, host);
  rooms.attachSocket(code, second, host);
  rooms.toggleRematchVote(code, host, { ready: true, doubleStakes: true });
  rooms.detachSocket(code, first);
  expect(rooms.getRoomState(code, peer)?.rematchState?.readyGuestIds).toEqual([host.guestId]);
  rooms.detachSocket(code, second);
  const waiting = rooms.toggleRematchVote(code, peer, { ready: true }).state!;
  expect(waiting.rematchState?.readyGuestIds).toEqual([peer.guestId]);
  expect(waiting.rematchState?.doubleStakesGuestIds).toEqual([]);
});
