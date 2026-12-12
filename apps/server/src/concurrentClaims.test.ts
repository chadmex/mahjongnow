import { afterEach, beforeEach, expect, it } from 'vitest';
import { RoomManager } from './rooms.js';
import { SessionStore } from './sessions.js';

const sessions = new SessionStore();
const east = sessions.create('East');
const south = sessions.create('South');
const west = sessions.create('West');
const north = sessions.create('North');
let rooms: RoomManager;
let code: string;
let expectedVersion: number;

beforeEach(() => {
  rooms = new RoomManager();
  code = rooms.createRoom(east, 'private', 'hk-136-v1', {
    seed: 'claim-6', turnTimerPreset: 'off',
  }).roomCode;
  for (const guest of [south, west, north]) rooms.joinRoom(code, guest);
  rooms.startPrivateRoom(code, east);
  // South can chow and West can pong the same tile.
  const discard = rooms.submitAction(code, east, { type: 'discard', tileId: 82 });
  expectedVersion = discard.state!.hand!.version;
  expect(rooms.submitAction(code, south, { type: 'pass' }, { expectedVersion }).ok).toBe(true);
});

afterEach(() => rooms.dispose());

it('accepts a simultaneous pong after another player passed on the same snapshot', () => {
  const options = { expectedVersion, actionId: 'west-pong' };
  const result = rooms.submitAction(code, west, { type: 'pong' }, options);
  expect(result.ok).toBe(true);
  expect(result.state?.hand).toMatchObject({ phase: 'discard', activeSeat: 2 });
  expect(rooms.submitAction(code, west, { type: 'pong' }, options).duplicate).toBe(true);
  expect(rooms.submitAction(code, west, { type: 'pass' }, { expectedVersion }).ok).toBe(false);
});

it('rejects stale, future, duplicate-seat and illegal responses without consuming the claim', () => {
  for (const version of [expectedVersion - 1, expectedVersion + 2, expectedVersion + 0.5]) {
    expect(rooms.submitAction(code, west, { type: 'pong' }, { expectedVersion: version }).ok).toBe(false);
  }
  expect(rooms.submitAction(code, south, { type: 'pass' }, { expectedVersion }).ok).toBe(false);
  expect(rooms.submitAction(code, north, { type: 'pass' }, { expectedVersion }).ok).toBe(false);
  expect(rooms.submitAction(code, west, { type: 'win_ron' }, { expectedVersion }).ok).toBe(false);
  const result = rooms.submitAction(code, west, { type: 'pass' }, { expectedVersion });
  expect(result.ok).toBe(true);
  expect(result.state?.hand).toMatchObject({ phase: 'discard', activeSeat: 1 });
});
