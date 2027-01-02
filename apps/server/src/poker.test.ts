import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import WebSocket from 'ws';
import {
  createInitialPokerTable,
  makeSeededRng,
  sanitizePokerTableForViewer,
} from '@mahjongnow/engine/poker';
import type { ClientPokerRoomState } from './pokerRoomStore.js';
import { SESSION_COOKIE_NAME, buildServer } from './server.js';

function createWsReader(ws: WebSocket) {
  const queue: Record<string, unknown>[] = [];
  const waiters: Array<{
    pred: (msg: Record<string, unknown>) => boolean;
    resolve: (msg: Record<string, unknown>) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
    const idx = waiters.findIndex((w) => w.pred(msg));
    if (idx !== -1) {
      const w = waiters.splice(idx, 1)[0]!;
      clearTimeout(w.timer);
      w.resolve(msg);
    } else {
      queue.push(msg);
    }
  });

  return {
    waitFor(
      pred: (msg: Record<string, unknown>) => boolean,
      timeoutMs = 3000,
    ): Promise<Record<string, unknown>> {
      const qIdx = queue.findIndex(pred);
      if (qIdx !== -1) {
        return Promise.resolve(queue.splice(qIdx, 1)[0]!);
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const i = waiters.findIndex((w) => w.resolve === resolve);
          if (i !== -1) waiters.splice(i, 1);
          reject(new Error('Timed out waiting for Poker WebSocket message'));
        }, timeoutMs);
        waiters.push({ pred, resolve, reject, timer });
      });
    },
  };
}

function openWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function extractSessionCookie(setCookieHeader: string | string[] | undefined): string {
  const raw = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!raw) throw new Error('Expected Set-Cookie header');
  const firstPart = raw.split(';')[0]!;
  expect(firstPart.startsWith(`${SESSION_COOKIE_NAME}=`)).toBe(true);
  return firstPart;
}

describe('Multiplayer Poker Parlor API, Privacy Masking & Real-Time Sync', () => {
  let app: FastifyInstance | null = null;
  const openSockets: WebSocket[] = [];

  afterEach(async () => {
    while (openSockets.length > 0) {
      const ws = openSockets.pop()!;
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    if (app) {
      await app.close();
      app = null;
    }
  });

  it('sanitizePokerTableForViewer strips deck and masks opponent hole cards during play', () => {
    const raw = createInitialPokerTable({
      playerName: 'Host',
      rng: makeSeededRng(42),
    });
    expect(raw.deck.length).toBeGreaterThan(0);

    const view0 = sanitizePokerTableForViewer(raw, 0);
    expect(view0.deck).toEqual([]);
    expect(view0.players[0]!.holeCards).toHaveLength(2);
    expect(view0.players[0]!.holeCardCount).toBe(2);
    expect(view0.players[1]!.holeCards).toEqual([]);
    expect(view0.players[1]!.holeCardCount).toBe(2);
    expect(view0.players[2]!.holeCards).toEqual([]);
    expect(view0.players[3]!.holeCards).toEqual([]);

    const spectatorView = sanitizePokerTableForViewer(raw, null);
    expect(spectatorView.deck).toEqual([]);
    for (const p of spectatorView.players) {
      expect(p.holeCards).toEqual([]);
      expect(p.holeCardCount).toBe(2);
    }

    // At showdown, non-folded players reveal hole cards, folded players stay masked
    const showdownState = {
      ...raw,
      street: 'showdown' as const,
      players: raw.players.map((p) =>
        p.seat === 2 ? { ...p, folded: true } : p,
      ) as typeof raw.players,
    };
    const showdownView = sanitizePokerTableForViewer(showdownState, null);
    expect(showdownView.deck).toEqual([]);
    expect(showdownView.players[0]!.holeCards).toHaveLength(2);
    expect(showdownView.players[1]!.holeCards).toHaveLength(2);
    expect(showdownView.players[2]!.holeCards).toEqual([]);
    expect(showdownView.players[3]!.holeCards).toHaveLength(2);
  });

  it('creates a Poker room, lets a 2nd friend replace Bot 1, and enforces strict hole-card privacy', async () => {
    const built = await buildServer({
      pokerRoomStoreOptions: { botDelayMs: 60000 },
    });
    app = built.app;

    // Host creates a Street stakes poker room
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/poker/rooms',
      payload: { name: 'Alice', highRoller: false },
    });
    expect(createRes.statusCode).toBe(201);
    const hostCookie = extractSessionCookie(createRes.headers['set-cookie']);
    const created = createRes.json<{
      code: string;
      room: ClientPokerRoomState;
      wsToken: string;
    }>();

    expect(created.code).toMatch(/^[A-Z0-9]{6}$/);
    expect(created.wsToken).toBeTruthy();
    expect(created.room.viewerSeat).toBe(0);
    expect(created.room.highRoller).toBe(false);
    expect(created.room.seats[0]).toMatchObject({ seat: 0, name: 'Alice', isBot: false, connected: true });
    expect(created.room.seats[1]).toMatchObject({ seat: 1, name: 'Auntie Mei', isBot: true });
    expect(created.room.table.deck).toEqual([]);
    expect(created.room.table.players[0]!.holeCards).toHaveLength(2);
    expect(created.room.table.players[1]!.holeCards).toEqual([]);
    expect(created.room.table.players[1]!.holeCardCount).toBe(2);

    // 2nd friend joins Seat 1, replacing Auntie Mei
    const joinRes = await app.inject({
      method: 'POST',
      url: `/api/poker/rooms/${created.code}/join`,
      payload: { name: 'Bob' },
    });
    expect(joinRes.statusCode).toBe(200);
    const guestCookie = extractSessionCookie(joinRes.headers['set-cookie']);
    const joined = joinRes.json<{
      code: string;
      room: ClientPokerRoomState;
      wsToken: string;
    }>();

    expect(joined.room.viewerSeat).toBe(1);
    expect(joined.room.seats[1]).toMatchObject({ seat: 1, name: 'Bob', isBot: false, connected: true });
    expect(joined.room.table.players[1]!.name).toBe('Bob');
    expect(joined.room.table.players[1]!.isBot).toBe(false);

    // Anti-cheat privacy: Seat 1 sees own hole cards, NOT Seat 0's or deck
    expect(joined.room.table.deck).toEqual([]);
    expect(joined.room.table.players[1]!.holeCards).toHaveLength(2);
    expect(joined.room.table.players[0]!.holeCards).toEqual([]);
    expect(joined.room.table.players[0]!.holeCardCount).toBe(2);

    // Host reloads via GET /api/poker/rooms/:code and sees Bob in Seat 1, still masked
    const hostGet = await app.inject({
      method: 'GET',
      url: `/api/poker/rooms/${created.code}`,
      headers: { cookie: hostCookie },
    });
    expect(hostGet.statusCode).toBe(200);
    const hostSnap = hostGet.json<{ room: ClientPokerRoomState; wsToken: string }>();
    expect(hostSnap.room.seats[1]!.name).toBe('Bob');
    expect(hostSnap.room.table.players[0]!.holeCards).toHaveLength(2);
    expect(hostSnap.room.table.players[1]!.holeCards).toEqual([]);
    expect(hostSnap.room.table.players[1]!.holeCardCount).toBe(2);

    // Out-of-turn action is rejected (UTG is Seat 3 on Hand #1)
    const illegalRes = await app.inject({
      method: 'POST',
      url: `/api/poker/rooms/${created.code}/action`,
      headers: { cookie: guestCookie },
      payload: { action: { kind: 'call' } },
    });
    expect(illegalRes.statusCode).toBe(400);

    // Host toggles stakes to High Roller while preserving Bob in Seat 1
    const stakesRes = await app.inject({
      method: 'POST',
      url: `/api/poker/rooms/${created.code}/stakes`,
      headers: { cookie: hostCookie },
    });
    expect(stakesRes.statusCode).toBe(200);
    const highRollerRoom = stakesRes.json<{ room: ClientPokerRoomState }>().room;
    expect(highRollerRoom.highRoller).toBe(true);
    expect(highRollerRoom.table.startingChips).toBe(10000);
    expect(highRollerRoom.table.bigBlind).toBe(200);
    expect(highRollerRoom.seats[1]!.name).toBe('Bob');
    expect(highRollerRoom.table.players[1]!.name).toBe('Bob');
    expect(highRollerRoom.table.players[1]!.isBot).toBe(false);
  });

  it('plays turns via REST/WS and syncs music, voice, whiteboard, and chaos events over /ws/poker', async () => {
    const built = await buildServer({
      pokerRoomStoreOptions: { botDelayMs: 40, foldedBotDelayMs: 25, runoutDelayMs: 50 },
    });
    app = built.app;
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const wsBase = address.replace(/^http/, 'ws');

    // Host creates room
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/poker/rooms',
      payload: { name: 'Alice' },
    });
    const hostCookie = extractSessionCookie(createRes.headers['set-cookie']);
    const created = createRes.json<{ code: string; room: ClientPokerRoomState; wsToken: string }>();

    // Bob joins Seat 1
    const joinRes = await app.inject({
      method: 'POST',
      url: `/api/poker/rooms/${created.code}/join`,
      payload: { name: 'Bob' },
    });
    const joined = joinRes.json<{ code: string; room: ClientPokerRoomState; wsToken: string }>();

    // Connect both sockets to /ws/poker
    const wsHost = await openWs(
      `${wsBase}/ws/poker?room=${created.code}&wsToken=${encodeURIComponent(created.wsToken)}`,
    );
    const wsBob = await openWs(
      `${wsBase}/ws/poker?room=${created.code}&wsToken=${encodeURIComponent(joined.wsToken)}`,
    );
    openSockets.push(wsHost, wsBob);

    const hostReader = createWsReader(wsHost);
    const bobReader = createWsReader(wsBob);

    // Wait for Bot Seat 3 (Kenji Mak) to act automatically so action reaches Seat 0 (Host)
    const hostTurnMsg = await hostReader.waitFor((m) => {
      if (m.type !== 'poker_state') return false;
      const r = m.room as ClientPokerRoomState;
      return r.table.actionSeat === 0;
    }, 3000);
    const hostTurnRoom = hostTurnMsg.room as ClientPokerRoomState;
    expect(hostTurnRoom.table.actionSeat).toBe(0);
    expect(hostTurnRoom.table.players[0]!.holeCards).toHaveLength(2);
    expect(hostTurnRoom.table.players[1]!.holeCards).toEqual([]);

    // Host acts via REST (call or fold) -> Bob receives poker_state with actionSeat === 1
    const hostAct = await app.inject({
      method: 'POST',
      url: `/api/poker/rooms/${created.code}/action`,
      headers: { cookie: hostCookie },
      payload: { action: { kind: 'call' } },
    });
    expect(hostAct.statusCode).toBe(200);

    const bobTurnMsg = await bobReader.waitFor((m) => {
      if (m.type !== 'poker_state') return false;
      const r = m.room as ClientPokerRoomState;
      return r.table.actionSeat === 1;
    }, 3000);
    const bobTurnRoom = bobTurnMsg.room as ClientPokerRoomState;
    expect(bobTurnRoom.table.players[1]!.holeCards).toHaveLength(2);
    expect(bobTurnRoom.table.players[0]!.holeCards).toEqual([]);

    // Bob acts via WebSocket poker_action
    wsBob.send(JSON.stringify({ type: 'poker_action', action: { kind: 'call' } }));
    const afterBobAct = await hostReader.waitFor((m) => {
      if (m.type !== 'poker_state') return false;
      const r = m.room as ClientPokerRoomState;
      return r.table.players[1]!.actedThisStreet || r.table.street !== 'preflop';
    }, 3000);
    expect(afterBobAct.type).toBe('poker_state');

    // Music sync: Host sets ambient station -> Bob receives updated music state
    wsHost.send(JSON.stringify({ type: 'music_set', presetId: 'hk-lofi' }));
    const musicMsg = await bobReader.waitFor((m) => {
      if (m.type !== 'poker_state') return false;
      const r = m.room as ClientPokerRoomState;
      return r.music.source === 'ambient' && r.music.presetId === 'hk-lofi';
    }, 3000);
    expect((musicMsg.room as ClientPokerRoomState).music.isPlaying).toBe(true);

    // Voice sync: Host & Bob join voice, Host sends voice_audio -> Bob receives it
    wsHost.send(JSON.stringify({ type: 'voice_join', muted: false }));
    wsBob.send(JSON.stringify({ type: 'voice_join', muted: false }));
    await bobReader.waitFor((m) => {
      if (m.type !== 'poker_state') return false;
      const r = m.room as ClientPokerRoomState;
      return r.voiceParticipants.length === 2;
    }, 3000);

    wsHost.send(JSON.stringify({ type: 'voice_audio', data: 'AAAA', sr: 16000 }));
    const audioMsg = await bobReader.waitFor((m) => m.type === 'voice_audio', 3000);
    expect(audioMsg.data).toBe('AAAA');
    expect(audioMsg.sr).toBe(16000);

    // Whiteboard sync: Host draws a stroke -> Bob receives whiteboard_stroke
    wsHost.send(
      JSON.stringify({
        type: 'whiteboard_stroke',
        stroke: {
          id: 'st-1',
          color: '#f59e0b',
          width: 6,
          points: [
            [0.1, 0.2],
            [0.5, 0.6],
          ],
        },
      }),
    );
    const strokeMsg = await bobReader.waitFor((m) => m.type === 'whiteboard_stroke', 3000);
    expect((strokeMsg.stroke as { id: string; color: string }).id).toBe('st-1');
    expect((strokeMsg.stroke as { id: string; color: string }).color).toBe('#f59e0b');

    // Chaos event relay
    wsHost.send(JSON.stringify({ type: 'chaos_event', event: { kind: 'throw_chip', targetSeat: 1 } }));
    const chaosMsg = await bobReader.waitFor((m) => m.type === 'chaos_event', 3000);
    expect(chaosMsg.fromSeat).toBe(0);
    expect(chaosMsg.event).toEqual({ kind: 'throw_chip', targetSeat: 1 });
  });

  it('enforces server-authoritative human turn timeout and replaces AFK/disconnected players with bots', async () => {
    const built = await buildServer({
      pokerRoomStoreOptions: {
        botDelayMs: 25,
        foldedBotDelayMs: 15,
        runoutDelayMs: 25,
        humanTurnTimeoutMs: 120,
        disconnectedTurnTimeoutMs: 80,
      },
    });
    app = built.app;
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const wsBase = address.replace(/^http/, 'ws');

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/poker/rooms',
      payload: { name: 'HostPlayer' },
    });
    const created = createRes.json<{ code: string; room: ClientPokerRoomState; wsToken: string }>();

    const joinRes = await app.inject({
      method: 'POST',
      url: `/api/poker/rooms/${created.code}/join`,
      payload: { name: 'AfkFriend' },
    });
    const joined = joinRes.json<{ code: string; room: ClientPokerRoomState; wsToken: string }>();
    expect(joined.room.seats[1]!.isBot).toBe(false);

    const wsHost = await openWs(
      `${wsBase}/ws/poker?room=${created.code}&wsToken=${encodeURIComponent(created.wsToken)}`,
    );
    openSockets.push(wsHost);
    const hostReader = createWsReader(wsHost);

    // Connect AfkFriend then immediately disconnect them so their seat goes offline
    const wsAfk = await openWs(
      `${wsBase}/ws/poker?room=${created.code}&wsToken=${encodeURIComponent(joined.wsToken)}`,
    );
    wsAfk.close();

    // Without either human acting, the server shot clock must keep advancing the hand
    // and replace the disconnected AfkFriend (Seat 1) back with a Bot!
    const convertedState = await hostReader.waitFor((m) => {
      if (m.type !== 'poker_state') return false;
      const r = m.room as ClientPokerRoomState;
      return r.seats[1]?.isBot === true;
    }, 3000);
    const roomAfter = convertedState.room as ClientPokerRoomState;
    expect(roomAfter.seats[1]!.isBot).toBe(true);
    expect(roomAfter.seats[1]!.guestId).toBeNull();
    expect(roomAfter.table.players[1]!.isBot).toBe(true);
  });
});
