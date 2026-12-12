import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import WebSocket from 'ws';
import { buildServer } from './server.js';
import type { ClientRoomState } from '@mahjongnow/engine';

let dir: string;
let server: Awaited<ReturnType<typeof buildServer>>;
async function boot() {
  server = await buildServer({
    sessionStoreOptions: { storePath: join(dir, 'store.json') },
    roomManagerOptions: { botDelayMs: 60000 },
  });
  return server;
}
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'mahjong-test-')); });
afterEach(async () => {
  await server.app.close();
  rmSync(dir, { recursive: true, force: true });
});

it('restores the same seats, concealed hands and action receipts across a real restart', async () => {
  const { rooms, sessions, app } = await boot();
  const host = sessions.create('East');
  const peer = sessions.create('South');
  const code = rooms.createRoom(host, 'private').roomCode;
  rooms.joinRoom(code, peer);
  const hand = rooms.startPrivateRoom(code, host).state!.hand!;
  const discard = hand.legalActions.find(a => a.action.type === 'discard')!.action;
  const before = rooms.submitAction(code, host, discard, { actionId: 'move' }).state!;
  rooms.joinVoice(code, peer);
  await app.close();

  const next = await boot();
  const restored = next.sessions.getByToken(host.token)!;
  expect(restored.guestId).toBe(host.guestId);
  const state = next.rooms.getRoomState(code, restored)!;
  expect(state.hand!.players).toEqual(before.hand!.players);
  expect(state.hand!.version).toBe(before.hand!.version);
  expect(state.voiceParticipants).toHaveLength(0);
  expect(next.rooms.submitAction(code, restored, discard, { actionId: 'move' }).duplicate).toBe(true);
  const url = await next.app.listen({ host: '127.0.0.1', port: 0 });
  const client = new WebSocket(url.replace('http:', 'ws:') + '/ws?room=' + code + '&wsToken=' + peer.token);
  try {
    const [raw] = await once(client, 'message');
    const view = JSON.parse(raw.toString()).state as ClientRoomState;
    expect(view.viewerSeat).toBe(1);
    expect(view.seats[1].connected).toBe(true);
    expect(view.hand!.players[0].concealed ?? []).toHaveLength(0);
  } finally {
    client.terminate();
  }
});

it('filters expired and malformed records while preserving healthy lobbies and solo games', async () => {
  const { rooms, sessions, app } = await boot();
  const host = sessions.create();
  const lobby = rooms.createRoom(host, 'private');
  const solo = rooms.createRoom(host, 'solo', 'hk-136-v1', { turnTimerPreset: 'standard' });
  const old = rooms.createRoom(host, 'private');
  rooms.createRoom(host, 'cage');
  await app.close();
  const path = join(dir, 'store.json');
  const data = JSON.parse(readFileSync(path, 'utf8'));
  expect(data.rooms).toHaveLength(3);
  data.rooms[2].updatedAt -= 7300000;
  data.rooms.unshift(null, { code: 'ABCDEF' });
  writeFileSync(path, JSON.stringify(data));
  const next = await boot();
  expect(next.rooms.getRoomState(old.roomCode, host)).toBeNull();
  expect(next.rooms.getRoomState(lobby.roomCode, host)?.viewerIsHost).toBe(true);
  expect(next.rooms.getRoomState(solo.roomCode, host)?.hand?.turnDeadlineAt).toBeNull();
  const socket = { readyState: 1, send() {}, close() {} } as unknown as WebSocket;
  next.rooms.attachSocket(solo.roomCode, socket, next.sessions.create('Observer'));
  expect(next.rooms.getRoomState(solo.roomCode, host)?.hand?.turnDeadlineAt).toBeNull();
  next.rooms.attachSocket(solo.roomCode, socket, host);
  expect(next.rooms.getRoomState(solo.roomCode, host)?.hand?.turnDeadlineAt).toBeGreaterThan(Date.now());
});

it('resumes a paused table when a connected observer takes over a bot', async () => {
  const { rooms, sessions, app } = await boot();
  const host = sessions.create();
  const code = rooms.createRoom(host, 'private', 'hk-136-v1', { turnTimerPreset: 'standard' }).roomCode;
  rooms.startPrivateRoom(code, host);
  await app.close();
  const next = await boot();
  const guest = next.sessions.create('New player');
  const socket = { readyState: 1, send() {}, close() {} } as unknown as WebSocket;
  next.rooms.attachSocket(code, socket, guest);
  expect(next.rooms.getRoomState(code, guest)?.hand?.turnDeadlineAt).toBeNull();
  const result = next.rooms.takeOverBotSeat(code, guest, 1);
  expect(result.state?.viewerSeat).toBe(1);
  expect(result.state?.hand?.turnDeadlineAt).toBeGreaterThan(Date.now());
});

it('returns only a saved seat summary and treats expired or unrelated rooms identically', async () => {
  const { app, rooms, sessions } = await boot();
  const guest = sessions.create('Owner');
  const peer = sessions.create('Other');
  const code = rooms.createRoom(guest, 'private', 'hk-136-v1', { isPublic: false }).roomCode;
  async function resume(token: string) {
    const result = await app.inject({
      method: 'GET', url: '/api/resume/' + code,
      headers: { 'x-mahjongnow-session': token },
    });
    expect(result.statusCode).toBe(200);
    expect(result.headers['cache-control']).toBe('private, no-store');
    return result.json();
  }
  expect(await resume(guest.token)).toEqual({ resume: { code } });
  rooms.startPrivateRoom(code, guest);
  expect(await resume(guest.token)).toEqual({ resume: { code, hand: 1 } });
  expect(await resume(peer.token)).toEqual({ resume: null });
  rooms.pruneIdleRooms(-1);
  expect(await resume(guest.token)).toEqual({ resume: null });
});
