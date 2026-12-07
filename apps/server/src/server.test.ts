import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import WebSocket from 'ws';
import type { ClientRoomState } from '@mahjongnow/engine';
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
          reject(new Error('Timed out waiting for WebSocket message'));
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

describe('MahjongNOW Server API & Privacy Guarantees', () => {
  let app: FastifyInstance | null = null;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = null;
    }
  });

  it('issues opaque HttpOnly guest session cookie and recovers seat on reload', async () => {
    const built = await buildServer({ roomManagerOptions: { botDelayMs: 5000 } });
    app = built.app;

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'solo', name: 'Alice' },
    });
    expect(createRes.statusCode).toBe(201);
    const cookie = extractSessionCookie(createRes.headers['set-cookie']);
    const created = createRes.json<ClientRoomState>();

    expect(created.mode).toBe('solo');
    expect(created.viewerSeat).toBe(0);
    expect(created.seats[0].name).toBe('Alice');
    expect(created.seats[1].kind).toBe('bot');
    expect(created.hand).not.toBeNull();
    expect(created.hand!.players[0].concealed).toHaveLength(14);
    expect(created.hand!.players[1].concealed).toBeNull();

    // Refresh: GET /api/rooms/:code with same cookie recovers seat and exact hand
    const reloadRes = await app.inject({
      method: 'GET',
      url: `/api/rooms/${created.roomCode}`,
      headers: { cookie },
    });
    expect(reloadRes.statusCode).toBe(200);
    const reloaded = reloadRes.json<ClientRoomState>();
    expect(reloaded.viewerSeat).toBe(0);
    expect(reloaded.hand!.players[0].concealed).toEqual(created.hand!.players[0].concealed);
  });

  it('allows two guests to join a private table, enforces concealed hand privacy, and blocks duplicate action retries', async () => {
    const built = await buildServer({ roomManagerOptions: { botDelayMs: 5000 } });
    app = built.app;

    // Host creates private table
    const hostCreate = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'private', name: 'HostPlayer' },
    });
    const hostCookie = extractSessionCookie(hostCreate.headers['set-cookie']);
    const hostRoom = hostCreate.json<ClientRoomState>();
    expect(hostRoom.status).toBe('lobby');
    expect(hostRoom.viewerSeat).toBe(0);

    // Guest 2 opens invite link -> sees lobby & open seats
    const guestInspect = await app.inject({
      method: 'GET',
      url: `/api/rooms/${hostRoom.roomCode}`,
    });
    const guestCookie = extractSessionCookie(guestInspect.headers['set-cookie']);
    const guestInspectState = guestInspect.json<ClientRoomState>();
    expect(guestInspectState.viewerSeat).toBeNull();
    expect(guestInspectState.canJoin).toBe(true);

    // Guest 2 joins seat 1
    const guestJoin = await app.inject({
      method: 'POST',
      url: `/api/rooms/${hostRoom.roomCode}/join`,
      headers: { cookie: guestCookie },
      payload: { name: 'FriendPlayer' },
    });
    expect(guestJoin.statusCode).toBe(200);
    const guestJoinedState = guestJoin.json<ClientRoomState>();
    expect(guestJoinedState.viewerSeat).toBe(1);
    expect(guestJoinedState.seats[1].name).toBe('FriendPlayer');

    // Host starts the private table -> seats 2 and 3 become bots
    const startRes = await app.inject({
      method: 'POST',
      url: `/api/rooms/${hostRoom.roomCode}/start`,
      headers: { cookie: hostCookie },
    });
    expect(startRes.statusCode).toBe(200);
    const hostStarted = startRes.json<ClientRoomState>();
    expect(hostStarted.status).toBe('playing');
    expect(hostStarted.seats[2].kind).toBe('bot');
    expect(hostStarted.seats[3].kind).toBe('bot');

    // Check concealed hand privacy for both players!
    const guestStartedRes = await app.inject({
      method: 'GET',
      url: `/api/rooms/${hostRoom.roomCode}`,
      headers: { cookie: guestCookie },
    });
    const guestStarted = guestStartedRes.json<ClientRoomState>();

    expect(hostStarted.hand!.players[0].concealed).toHaveLength(14);
    expect(hostStarted.hand!.players[1].concealed).toBeNull();

    expect(guestStarted.hand!.players[0].concealed).toBeNull();
    expect(guestStarted.hand!.players[1].concealed).toHaveLength(13);

    // Guest 2 cannot act on Host's turn
    const illegalAct = await app.inject({
      method: 'POST',
      url: `/api/rooms/${hostRoom.roomCode}/action`,
      headers: { cookie: guestCookie },
      payload: {
        action: { type: 'discard', tileId: guestStarted.hand!.players[1].concealed![0]!.id },
      },
    });
    expect(illegalAct.statusCode).toBe(400);

    // Host discards a tile with an actionId, then retries the exact same actionId -> idempotent (no double discard)
    const firstTileId = hostStarted.hand!.players[0].concealed![0]!.id;
    const discard1 = await app.inject({
      method: 'POST',
      url: `/api/rooms/${hostRoom.roomCode}/action`,
      headers: { cookie: hostCookie },
      payload: {
        action: { type: 'discard', tileId: firstTileId },
        actionId: 'act-1',
        expectedVersion: hostStarted.hand!.version,
      },
    });
    expect(discard1.statusCode).toBe(200);
    const afterDiscard1 = discard1.json<ClientRoomState>();
    expect(afterDiscard1.hand!.players[0].discards).toHaveLength(1);

    // Retry with same actionId
    const discardRetry = await app.inject({
      method: 'POST',
      url: `/api/rooms/${hostRoom.roomCode}/action`,
      headers: { cookie: hostCookie },
      payload: {
        action: { type: 'discard', tileId: firstTileId },
        actionId: 'act-1',
        expectedVersion: hostStarted.hand!.version,
      },
    });
    expect(discardRetry.statusCode).toBe(200);
    const afterRetry = discardRetry.json<ClientRoomState>();
    expect(afterRetry.hand!.players[0].discards).toHaveLength(1);

    // A third stranger opening the invite link sees hand already started
    const strangerJoin = await app.inject({
      method: 'POST',
      url: `/api/rooms/${hostRoom.roomCode}/join`,
      payload: { name: 'LateArrival' },
    });
    expect(strangerJoin.statusCode).toBe(409);
    expect(strangerJoin.json<{ reason: string }>().reason).toBe('started');
  });

  it('supports Vercel cross-origin CORS and header-based session recovery', async () => {
    const built = await buildServer({ roomManagerOptions: { botDelayMs: 5000 } });
    app = built.app;

    const preflight = await app.inject({
      method: 'OPTIONS',
      url: '/api/rooms',
      headers: { origin: 'https://mahjongnow.vercel.app' },
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('https://mahjongnow.vercel.app');
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: { origin: 'https://mahjongnow.vercel.app' },
      payload: { mode: 'solo', name: 'VercelGuest' },
    });
    expect(createRes.statusCode).toBe(201);
    const tokenHeader = createRes.headers['x-mahjongnow-session'] as string;
    expect(tokenHeader).toBeTruthy();
    const room = createRes.json<ClientRoomState>();

    // Simulate a browser blocking third-party cookies by sending only the session header
    const reloadRes = await app.inject({
      method: 'GET',
      url: `/api/rooms/${room.roomCode}`,
      headers: {
        origin: 'https://mahjongnow.vercel.app',
        'x-mahjongnow-session': tokenHeader,
      },
    });
    expect(reloadRes.statusCode).toBe(200);
    expect(reloadRes.json<ClientRoomState>().viewerSeat).toBe(0);
  });

  it('validates and syncs shared table music (SoundCloud / YouTube / Ambient) and voice presence', async () => {
    const built = await buildServer({ roomManagerOptions: { botDelayMs: 5000 } });
    app = built.app;

    const host = built.sessions.create('DJHost');
    const guest = built.sessions.create('VoiceFriend');
    const created = built.rooms.createRoom(host, 'private');
    built.rooms.joinRoom(created.roomCode, guest);

    // Rejects untrusted / non-HTTPS URLs
    const badMusic = built.rooms.setRoomMusic(created.roomCode, host, {
      url: 'javascript:alert(1)',
    });
    expect(badMusic.ok).toBe(false);

    // Accepts valid SoundCloud URL and syncs across room
    const scMusic = built.rooms.setRoomMusic(created.roomCode, host, {
      url: 'https://soundcloud.com/lofi-girl/late-night-mahjong',
    });
    expect(scMusic.ok).toBe(true);
    expect(scMusic.state?.music.source).toBe('soundcloud');
    expect(scMusic.state?.music.isPlaying).toBe(true);

    const guestView = built.rooms.getRoomState(created.roomCode, guest)!;
    expect(guestView.music.url).toBe('https://soundcloud.com/lofi-girl/late-night-mahjong');
    expect(guestView.music.updatedBy).toBe('DJHost');

    // Pause syncs cleanly
    const paused = built.rooms.controlRoomMusic(created.roomCode, host, 'pause', 42);
    expect(paused.ok).toBe(true);
    expect(paused.state?.music.isPlaying).toBe(false);
    expect(paused.state?.music.positionSec).toBe(42);

    // Accepts Spotify track, Spotify Jam, and Live Tab DJ stream
    const spTrack = built.rooms.setRoomMusic(created.roomCode, host, {
      url: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc',
    });
    expect(spTrack.ok).toBe(true);
    expect(spTrack.state?.music.source).toBe('spotify');

    const spJam = built.rooms.setRoomMusic(created.roomCode, host, {
      url: 'https://spotify.link/abc123jam',
    });
    expect(spJam.ok).toBe(true);
    expect(spJam.state?.music.source).toBe('spotify_jam');

    const tabStream = built.rooms.setRoomMusic(created.roomCode, host, {
      source: 'tab_stream',
    });
    expect(tabStream.ok).toBe(true);
    expect(tabStream.state?.music.source).toBe('tab_stream');
    expect(tabStream.state?.music.djGuestId).toBe(host.guestId);

    // Watch Together (YouTube + Live Screen Share) & Table Chat
    const ytWatch = built.rooms.setRoomWatch(created.roomCode, host, {
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    expect(ytWatch.ok).toBe(true);
    expect(ytWatch.state?.watch.source).toBe('youtube');

    const screenWatch = built.rooms.setRoomWatch(created.roomCode, host, {
      source: 'screen_share',
      title: 'Match Stream',
    });
    expect(screenWatch.ok).toBe(true);
    expect(screenWatch.state?.watch.source).toBe('screen_share');
    expect(screenWatch.state?.watch.hostGuestId).toBe(host.guestId);

    built.rooms.addChatMessage(created.roomCode, host, 'Good luck everyone!');
    expect(built.rooms.getRoomState(created.roomCode, guest)!.chatMessages).toHaveLength(1);

    // Voice presence join / mute / leave
    built.rooms.joinVoice(created.roomCode, host, false);
    built.rooms.joinVoice(created.roomCode, guest, true);
    const voiceView = built.rooms.getRoomState(created.roomCode, host)!;
    expect(voiceView.voiceParticipants).toHaveLength(2);
    expect(voiceView.voiceParticipants.find((v) => v.guestId === guest.guestId)?.muted).toBe(true);

    built.rooms.leaveVoice(created.roomCode, guest);
    expect(built.rooms.getRoomState(created.roomCode, host)!.voiceParticipants).toHaveLength(1);
  });

  it('creates rooms in Riichi, MCR, HK New 18, and ORAMA 18 modes and allows host lobby switching', async () => {
    const built = await buildServer({ roomManagerOptions: { botDelayMs: 5000 } });
    app = built.app;

    const riichiRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'solo', name: 'RiichiPro', rulesetId: 'riichi' },
    });
    expect(riichiRes.statusCode).toBe(201);
    const riichiRoom = riichiRes.json<ClientRoomState>();
    expect(riichiRoom.rulesetId).toBe('riichi');
    expect(riichiRoom.seats[0].score).toBe(25000);
    expect(riichiRoom.hand!.doraIndicators).toHaveLength(1);
    expect(riichiRoom.hand!.wallRemaining).toBe(69);

    const privRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'private', name: 'BatamHost', rulesetId: 'mcr' },
    });
    const hostCookie = extractSessionCookie(privRes.headers['set-cookie']);
    const privRoom = privRes.json<ClientRoomState>();
    expect(privRoom.rulesetId).toBe('mcr');
    expect(privRoom.seats[0].score).toBe(500);

    // Host switches lobby ruleset to Indonesia ORAMA 18
    const switchRes = await app.inject({
      method: 'PATCH',
      url: `/api/rooms/${privRoom.roomCode}/ruleset`,
      headers: { cookie: hostCookie },
      payload: { rulesetId: 'orama-18' },
    });
    expect(switchRes.statusCode).toBe(200);
    const switched = switchRes.json<ClientRoomState>();
    expect(switched.rulesetId).toBe('orama-18');
    expect(switched.roundTargetHands).toBe(8);
    expect(switched.seats[0].score).toBe(0);
  });

  it('delivers ICE/TURN config, live WebSocket + HTTP fallback chat, ping/pong, VR coffee splash, and full 2-peer WebRTC voice signaling + reconnect', async () => {
    const built = await buildServer({
      roomManagerOptions: { botDelayMs: 5000, voiceGraceMs: 120 },
    });
    app = built.app;
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    const wsBase = address.replace(/^http/, 'ws');

    // 1. Verify /api/ice-servers returns fast verified STUN servers
    const iceRes = await app.inject({ method: 'GET', url: '/api/ice-servers' });
    expect(iceRes.statusCode).toBe(200);
    const iceJson = iceRes.json<{ iceServers: { urls: string }[] }>();
    expect(iceJson.iceServers.some((s) => s.urls.startsWith('stun:'))).toBe(true);

    // 2. Create room as Host & join as Friend
    const hostCreate = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'private', name: 'Mex' },
    });
    const hostToken = hostCreate.headers['x-mahjongnow-session'] as string;
    const hostRoom = hostCreate.json<ClientRoomState>();

    const friendJoin = await app.inject({
      method: 'POST',
      url: `/api/rooms/${hostRoom.roomCode}/join`,
      payload: { name: 'Dendi' },
    });
    const friendToken = friendJoin.headers['x-mahjongnow-session'] as string;
    const friendRoom = friendJoin.json<ClientRoomState>();

    // 3. Connect BOTH clients via real WebSocket using cross-origin wsToken
    const wsA = await openWs(`${wsBase}/ws?room=${hostRoom.roomCode}&wsToken=${encodeURIComponent(hostToken)}`);
    const wsB = await openWs(`${wsBase}/ws?room=${hostRoom.roomCode}&wsToken=${encodeURIComponent(friendToken)}`);
    const readA = createWsReader(wsA);
    const readB = createWsReader(wsB);

    try {
      // Heartbeat ping -> pong
      wsA.send(JSON.stringify({ type: 'ping' }));
      const pong = await readA.waitFor((m) => m.type === 'pong');
      expect(typeof pong.ts).toBe('number');

      // Live Chat via WebSocket
      wsA.send(JSON.stringify({ type: 'chat_send', text: 'yo testing live chat!' }));
      const chatOnB = await readB.waitFor(
        (m) =>
          m.type === 'room_state' &&
          Array.isArray((m.state as ClientRoomState).chatMessages) &&
          (m.state as ClientRoomState).chatMessages.some((c) => c.text === 'yo testing live chat!'),
      );
      expect((chatOnB.state as ClientRoomState).chatMessages).toHaveLength(1);

      // Live Chat via HTTP fallback -> broadcasts live to Host's WebSocket!
      const httpChatRes = await app.inject({
        method: 'POST',
        url: `/api/rooms/${hostRoom.roomCode}/chat`,
        headers: { 'x-mahjongnow-session': friendToken },
        payload: { text: 'http fallback works too!' },
      });
      expect(httpChatRes.statusCode).toBe(200);
      const chatOnA = await readA.waitFor(
        (m) =>
          m.type === 'room_state' &&
          (m.state as ClientRoomState).chatMessages.some(
            (c) => c.text === 'http fallback works too!',
          ),
      );
      expect((chatOnA.state as ClientRoomState).chatMessages).toHaveLength(2);

      // VR Chaos Coffee Splash event broadcasts live
      wsB.send(JSON.stringify({ type: 'chaos_send', chaosKind: 'coffee', targetSeat: 0 }));
      const coffeeEv = await readA.waitFor(
        (m) => m.type === 'chaos_event' && m.kind === 'coffee',
      );
      expect(coffeeEv.targetSeat).toBe(0);

      // Full 2-peer WebRTC Voice Chat signaling (join -> offer -> answer -> ice -> nudge -> mute -> drop -> rejoin!)
      wsA.send(JSON.stringify({ type: 'voice_join', muted: false }));
      wsB.send(JSON.stringify({ type: 'voice_join', muted: false }));

      await readA.waitFor(
        (m) =>
          m.type === 'room_state' && (m.state as ClientRoomState).voiceParticipants.length === 2,
      );
      await readB.waitFor(
        (m) =>
          m.type === 'room_state' && (m.state as ClientRoomState).voiceParticipants.length === 2,
      );

      // Offer A -> B
      wsA.send(
        JSON.stringify({
          type: 'voice_signal',
          toGuestId: friendRoom.viewerGuestId,
          signal: { kind: 'offer', sdp: { type: 'offer', sdp: 'v=0 fake-offer' } },
        }),
      );
      const offerOnB = await readB.waitFor(
        (m) =>
          m.type === 'voice_signal' &&
          (m.signal as { kind?: string }).kind === 'offer',
      );
      expect(offerOnB.fromGuestId).toBe(hostRoom.viewerGuestId);

      // Answer B -> A
      wsB.send(
        JSON.stringify({
          type: 'voice_signal',
          toGuestId: hostRoom.viewerGuestId,
          signal: { kind: 'answer', sdp: { type: 'answer', sdp: 'v=0 fake-answer' } },
        }),
      );
      const answerOnA = await readA.waitFor(
        (m) =>
          m.type === 'voice_signal' &&
          (m.signal as { kind?: string }).kind === 'answer',
      );
      expect(answerOnA.fromGuestId).toBe(friendRoom.viewerGuestId);

      // Nudge recovery signal B -> A
      wsB.send(
        JSON.stringify({
          type: 'voice_signal',
          toGuestId: hostRoom.viewerGuestId,
          signal: { kind: 'nudge' },
        }),
      );
      const nudgeOnA = await readA.waitFor(
        (m) =>
          m.type === 'voice_signal' &&
          (m.signal as { kind?: string }).kind === 'nudge',
      );
      expect(nudgeOnA.fromGuestId).toBe(friendRoom.viewerGuestId);

      // Built-in 16kHz µ-law WebSocket Voice Audio Relay delivers speech packets from A -> B (and NOT back to A!)
      wsA.send(JSON.stringify({ type: 'voice_audio', data: 'f39/f39/f39/', sr: 16000 }));
      const audioOnB = await readB.waitFor((m) => m.type === 'voice_audio');
      expect(audioOnB.fromGuestId).toBe(hostRoom.viewerGuestId);
      expect(audioOnB.data).toBe('f39/f39/f39/');
      expect(audioOnB.sr).toBe(16000);

      // Mute toggle
      wsA.send(JSON.stringify({ type: 'voice_mute', muted: true }));
      const mutedOnB = await readB.waitFor(
        (m) =>
          m.type === 'room_state' &&
          (m.state as ClientRoomState).voiceParticipants.some(
            (p) => p.guestId === hostRoom.viewerGuestId && p.muted === true,
          ),
      );
      expect(mutedOnB.type).toBe('room_state');

      // Disconnect Friend -> Host receives voice_peer_left, Friend reconnects & rejoins voice cleanly!
      wsB.close();
      const leftMsg = await readA.waitFor((m) => m.type === 'voice_peer_left');
      expect(leftMsg.guestId).toBe(friendRoom.viewerGuestId);

      const wsB2 = await openWs(`${wsBase}/ws?room=${hostRoom.roomCode}&wsToken=${encodeURIComponent(friendToken)}`);
      const readB2 = createWsReader(wsB2);
      try {
        wsB2.send(JSON.stringify({ type: 'voice_join', muted: false }));
        await readA.waitFor(
          (m) =>
            m.type === 'room_state' && (m.state as ClientRoomState).voiceParticipants.length === 2,
        );
        wsA.send(
          JSON.stringify({
            type: 'voice_signal',
            toGuestId: friendRoom.viewerGuestId,
            signal: { kind: 'offer', sdp: { type: 'offer', sdp: 'v=0 rejoin-offer' } },
          }),
        );
        const rejoinOffer = await readB2.waitFor(
          (m) =>
            m.type === 'voice_signal' &&
            (m.signal as { kind?: string }).kind === 'offer',
        );
        expect(rejoinOffer.fromGuestId).toBe(hostRoom.viewerGuestId);
      } finally {
        wsB2.close();
      }
    } finally {
      wsA.close();
      wsB.close();
    }
  });

  it('syncs VR avatar drip, tracks chaosStats, blocks unseated outsiders, and handles malformed % SoundCloud URLs safely', async () => {
    const built = await buildServer({ roomManagerOptions: { botDelayMs: 5000 } });
    app = built.app;
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    const wsBase = address.replace(/^http/, 'ws');

    const hostCreate = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'private', name: 'DripHost' },
    });
    const hostToken = hostCreate.headers['x-mahjongnow-session'] as string;
    const hostRoom = hostCreate.json<ClientRoomState>();

    // Update avatar drip via PATCH /api/session
    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/api/session',
      headers: { 'x-mahjongnow-session': hostToken },
      payload: {
        avatarStyle: { hat: 'dragon_tile', face: 'clown', shirtHex: '#2563eb' },
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json<{ avatarStyle: { hat: string } }>().avatarStyle.hat).toBe('dragon_tile');

    // Verify room seat reflects updated avatarStyle
    const checkRoom = await app.inject({
      method: 'GET',
      url: `/api/rooms/${hostRoom.roomCode}`,
      headers: { 'x-mahjongnow-session': hostToken },
    });
    expect(checkRoom.json<ClientRoomState>().seats[0].avatarStyle?.hat).toBe('dragon_tile');

    // Malformed % in SoundCloud URL does NOT crash!
    const hostSession = built.sessions.getByToken(hostToken)!;
    const badPercent = built.rooms.setRoomMusic(hostRoom.roomCode, hostSession, {
      url: 'https://soundcloud.com/dj/100%25-track-%E0%A4%A',
    });
    expect(badPercent.ok).toBe(true);

    // Outsider (unseated stranger) is blocked from hijacking music/chat/watch!
    const outsider = built.sessions.create('Troll');
    const hijackMusic = built.rooms.setRoomMusic(hostRoom.roomCode, outsider, {
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    expect(hijackMusic.ok).toBe(false);
    expect(built.rooms.addChatMessage(hostRoom.roomCode, outsider, 'spam').ok).toBe(false);

    // Seated friend joins & tests expanded VR Chaos 2.5 events (table_flip, parry, stinger) + chaosStats tracking
    const friendJoin = await app.inject({
      method: 'POST',
      url: `/api/rooms/${hostRoom.roomCode}/join`,
      payload: { name: 'SlapFriend' },
    });
    const friendToken = friendJoin.headers['x-mahjongnow-session'] as string;

    const wsA = await openWs(`${wsBase}/ws?room=${hostRoom.roomCode}&wsToken=${encodeURIComponent(hostToken)}`);
    const wsB = await openWs(`${wsBase}/ws?room=${hostRoom.roomCode}&wsToken=${encodeURIComponent(friendToken)}`);
    const readA = createWsReader(wsA);
    const readB = createWsReader(wsB);

    try {
      wsA.send(JSON.stringify({ type: 'chaos_send', chaosKind: 'plunger', targetSeat: 1 }));
      const plungerEv = await readB.waitFor((m) => m.type === 'chaos_event' && m.kind === 'plunger');
      expect(plungerEv.targetSeat).toBe(1);

      wsB.send(JSON.stringify({ type: 'chaos_send', chaosKind: 'parry', targetSeat: 0 }));
      const parryEv = await readA.waitFor((m) => m.type === 'chaos_event' && m.kind === 'parry');
      expect(parryEv.targetSeat).toBe(0);

      wsA.send(JSON.stringify({ type: 'chaos_send', chaosKind: 'table_flip', targetSeat: null }));
      const flipEv = await readB.waitFor((m) => m.type === 'chaos_event' && m.kind === 'table_flip');
      expect(flipEv.kind).toBe('table_flip');

      wsA.send(JSON.stringify({ type: 'chaos_send', chaosKind: 'stinger', stingerId: 'airhorn' }));
      const stingerEv = await readB.waitFor((m) => m.type === 'chaos_event' && m.kind === 'stinger');
      expect(stingerEv.stingerId).toBe('airhorn');

      const statsRoom = built.rooms.getRoomState(hostRoom.roomCode, hostSession)!;
      const hostStats = statsRoom.chaosStats.find((s) => s.seat === 0)!;
      const friendStats = statsRoom.chaosStats.find((s) => s.seat === 1)!;
      expect(hostStats.hitsDealt).toBeGreaterThanOrEqual(1);
      expect(hostStats.tableFlips).toBe(1);
      expect(friendStats.hitsTaken).toBeGreaterThanOrEqual(1);
      expect(friendStats.parries).toBe(1);
    } finally {
      wsA.close();
      wsB.close();
    }
  });

  it('recovers from stale cookies via live session header, lets connected unseated spectators chat & hot-swap bots, and runs Cage Match + Raids + Seeded Replay', async () => {
    const built = await buildServer({
      roomManagerOptions: { botDelayMs: 5000, voiceGraceMs: 1500 },
    });
    app = built.app;
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    const wsBase = address.replace(/^http/, 'ws');

    // 1. Create a seeded private room and start with 1 human + 3 bots
    const hostCreate = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'private', name: 'HostAce', rulesetId: 'sg-my', seed: 'TESTSEED88' },
    });
    const hostToken = hostCreate.headers['x-mahjongnow-session'] as string;
    const hostRoom = hostCreate.json<ClientRoomState>();
    expect(hostRoom.rulesetId).toBe('sg-my');

    // Stale cookie MUST NOT override a live x-mahjongnow-session header!
    const staleCookieCheck = await app.inject({
      method: 'GET',
      url: '/api/session',
      headers: {
        cookie: 'mahjongnow_sid=dead_stale_cookie_token',
        'x-mahjongnow-session': hostToken,
      },
    });
    expect(staleCookieCheck.statusCode).toBe(200);
    expect(staleCookieCheck.json<{ guestId: string }>().guestId).toBe(hostRoom.viewerGuestId);

    // Start private game (seats 1, 2, 3 filled by persona bots!)
    const startedRes = await app.inject({
      method: 'POST',
      url: `/api/rooms/${hostRoom.roomCode}/start`,
      headers: { 'x-mahjongnow-session': hostToken },
    });
    expect(startedRes.statusCode).toBe(200);
    const startedRoom = startedRes.json<ClientRoomState>();
    expect(startedRoom.hand?.handSeed).toBe('TESTSEED88');

    // 2. 5th Friend opens room mid-hand as connected Spectator -> CAN chat + trigger raid + Hot-Swap into a bot seat!
    const specSessRes = await app.inject({ method: 'GET', url: '/api/session' });
    const specToken = specSessRes.headers['x-mahjongnow-session'] as string;

    // Before connecting WS, outsider HTTP chat MUST fail with 403!
    const blockedChat = await app.inject({
      method: 'POST',
      url: `/api/rooms/${hostRoom.roomCode}/chat`,
      headers: { 'x-mahjongnow-session': specToken },
      payload: { text: 'unconnected outsider' },
    });
    expect(blockedChat.statusCode).toBe(403);

    // Once connected to the room WS, spectator CAN chat and voice-join cleanly!
    const wsHost = await openWs(`${wsBase}/ws?room=${hostRoom.roomCode}&wsToken=${encodeURIComponent(hostToken)}`);
    const wsSpec = await openWs(`${wsBase}/ws?room=${hostRoom.roomCode}&wsToken=${encodeURIComponent(specToken)}`);
    const readHost = createWsReader(wsHost);
    const readSpec = createWsReader(wsSpec);

    try {
      wsSpec.send(JSON.stringify({ type: 'chat_send', text: 'spectator cheering from the rail!' }));
      const specChatOnHost = await readHost.waitFor(
        (m) =>
          m.type === 'room_state' &&
          (m.state as ClientRoomState).chatMessages.some(
            (c) => c.text === 'spectator cheering from the rail!',
          ),
      );
      expect(specChatOnHost.type).toBe('room_state');

      // Spectator hot-swaps into a Bot seat mid-hand!
      const takeSeatRes = await app.inject({
        method: 'POST',
        url: `/api/rooms/${hostRoom.roomCode}/take-seat`,
        headers: { 'x-mahjongnow-session': specToken },
        payload: { name: 'SubPlayer' },
      });
      expect(takeSeatRes.statusCode).toBe(200);
      const takenRoom = takeSeatRes.json<ClientRoomState>();
      expect(takenRoom.viewerSeat).not.toBeNull();
      expect(takenRoom.seats[takenRoom.viewerSeat!].name).toBe('SubPlayer');

      // Parlor Police Raid trigger + raid_hide syncs over WS!
      wsHost.send(JSON.stringify({ type: 'raid_trigger', raidKind: 'police_raid' }));
      const raidState = await readSpec.waitFor(
        (m) => m.type === 'room_state' && (m.state as ClientRoomState).activeRaid?.kind === 'police_raid',
      );
      expect((raidState.state as ClientRoomState).activeRaid?.kind).toBe('police_raid');

      wsHost.send(JSON.stringify({ type: 'raid_hide' }));
      const hiddenState = await readSpec.waitFor(
        (m) =>
          m.type === 'room_state' &&
          ((m.state as ClientRoomState).activeRaid?.hiddenSeats.includes(0) ?? false),
      );
      expect((hiddenState.state as ClientRoomState).activeRaid?.hiddenSeats).toContain(0);
    } finally {
      wsHost.close();
      wsSpec.close();
    }

    // 3. Zero-Player AI Chaos Cage Match (4 persona bots live immediately, viewer spectates!)
    const cageRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'cage', rulesetId: 'tw-16', botSpeed: 'turbo' },
    });
    expect(cageRes.statusCode).toBe(201);
    const cageRoom = cageRes.json<ClientRoomState>();
    expect(cageRoom.mode).toBe('cage');
    expect(cageRoom.status).toBe('playing');
    expect(cageRoom.viewerSeat).toBeNull();
    expect(cageRoom.seats[0].kind).toBe('bot');
    expect(cageRoom.seats[1].kind).toBe('bot');
    expect(cageRoom.seats[2].kind).toBe('bot');
    expect(cageRoom.seats[3].kind).toBe('bot');
    expect(cageRoom.hand?.players[0].concealedCount).toBe(17);
  });

  it('syncs shared back-wall whiteboard strokes, live seat presence, and throttles bot chaos banter spam', async () => {
    const built = await buildServer({ roomManagerOptions: { botDelayMs: 5000 } });
    app = built.app;
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    const wsBase = address.replace(/^http/, 'ws');

    const hostCreate = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'private', name: 'BoardHost' },
    });
    const hostToken = hostCreate.headers['x-mahjongnow-session'] as string;
    const hostRoom = hostCreate.json<ClientRoomState>();

    const friendJoin = await app.inject({
      method: 'POST',
      url: `/api/rooms/${hostRoom.roomCode}/join`,
      payload: { name: 'BoardFriend' },
    });
    const friendToken = friendJoin.headers['x-mahjongnow-session'] as string;

    const wsA = await openWs(`${wsBase}/ws?room=${hostRoom.roomCode}&wsToken=${encodeURIComponent(hostToken)}`);
    const wsB = await openWs(`${wsBase}/ws?room=${hostRoom.roomCode}&wsToken=${encodeURIComponent(friendToken)}`);
    const readA = createWsReader(wsA);
    const readB = createWsReader(wsB);

    try {
      // 1. Drawing a stroke on the back-wall whiteboard broadcasts live and persists in room state
      wsA.send(
        JSON.stringify({
          type: 'whiteboard_stroke',
          stroke: {
            id: 'stroke-1',
            color: '#e03a2d',
            width: 6,
            points: [
              [0.12, 0.25],
              [0.45, 0.62],
            ],
          },
        }),
      );
      const wbMsgOnB = await readB.waitFor((m) => m.type === 'whiteboard_stroke');
      const stroke = wbMsgOnB.stroke as { id: string; color: string; name: string; points: [number, number][] };
      expect(stroke.id).toBe('stroke-1');
      expect(stroke.color).toBe('#e03a2d');
      expect(stroke.name).toBe('BoardHost');
      expect(stroke.points).toHaveLength(2);

      const persistedRes = await app.inject({
        method: 'GET',
        url: `/api/rooms/${hostRoom.roomCode}`,
        headers: { 'x-mahjongnow-session': friendToken },
      });
      const persistedRoom = persistedRes.json<ClientRoomState>();
      expect(persistedRoom.whiteboardStrokes?.length).toBe(1);
      expect(persistedRoom.whiteboardStrokes?.[0]?.id).toBe('stroke-1');

      // 2. Clearing the whiteboard wipes stored strokes & broadcasts whiteboard_clear
      wsB.send(JSON.stringify({ type: 'whiteboard_clear' }));
      const clearOnA = await readA.waitFor((m) => m.type === 'whiteboard_clear');
      expect(clearOnA.byName).toBe('BoardFriend');

      const clearedRes = await app.inject({
        method: 'GET',
        url: `/api/rooms/${hostRoom.roomCode}`,
        headers: { 'x-mahjongnow-session': hostToken },
      });
      expect(clearedRes.json<ClientRoomState>().whiteboardStrokes).toEqual([]);

      // 3. Live peer presence relays grabbing_prop / aiming / drawing to other peers in the room
      wsA.send(
        JSON.stringify({
          type: 'seat_presence',
          activity: 'grabbing_prop',
          detail: 'Holding 🥧 Cream Pie',
          holdingProp: 'pie',
          aimTargetSeat: 1,
          lookX: 0.35,
          lookY: 0.15,
        }),
      );
      const presOnB = await readB.waitFor((m) => m.type === 'seat_presence');
      const pres = presOnB.presence as {
        guestId: string;
        activity: string;
        holdingProp: string | null;
        aimTargetSeat: number | null;
      };
      expect(pres.guestId).toBe(hostRoom.viewerGuestId);
      expect(pres.activity).toBe('grabbing_prop');
      expect(pres.holdingProp).toBe('pie');
      expect(pres.aimTargetSeat).toBe(1);
    } finally {
      wsA.close();
      wsB.close();
    }

    // 4. Rapidly pelting a bot in solo mode does NOT spam duplicate chat messages back-to-back
    const soloRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'solo', name: 'SpamTester' },
    });
    const soloToken = soloRes.headers['x-mahjongnow-session'] as string;
    const soloRoom = soloRes.json<ClientRoomState>();
    const soloSession = built.sessions.getByToken(soloToken)!;
    for (let i = 0; i < 6; i += 1) {
      built.rooms.broadcastChaosEvent(soloRoom.roomCode, soloSession, {
        kind: 'pie',
        targetSeat: 1,
      });
    }
    const afterPelting = built.rooms.getRoomState(soloRoom.roomCode, soloSession)!;
    const botMsgs = afterPelting.chatMessages.filter((m) => m.seat === 1);
    expect(botMsgs.length).toBeLessThanOrEqual(1);

    // 5. HTTP fallbacks for whiteboard stroke & clear work even with zero open WS!
    const httpStrokeRes = await app.inject({
      method: 'POST',
      url: `/api/rooms/${soloRoom.roomCode}/whiteboard/stroke`,
      headers: { 'x-mahjongnow-session': soloToken },
      payload: {
        stroke: {
          id: 'http-stroke-1',
          color: '#2563eb',
          width: 8,
          points: [
            [0.2, 0.3],
            [0.7, 0.8],
          ],
        },
      },
    });
    expect(httpStrokeRes.statusCode).toBe(200);
    const afterHttpStroke = built.rooms.getRoomState(soloRoom.roomCode, soloSession)!;
    expect(afterHttpStroke.whiteboardStrokes?.some((s) => s.id === 'http-stroke-1')).toBe(true);

    const httpClearRes = await app.inject({
      method: 'POST',
      url: `/api/rooms/${soloRoom.roomCode}/whiteboard/clear`,
      headers: { 'x-mahjongnow-session': soloToken },
    });
    expect(httpClearRes.statusCode).toBe(200);
    expect(built.rooms.getRoomState(soloRoom.roomCode, soloSession)!.whiteboardStrokes).toEqual([]);

    // 6. YouTube music URL validation accepts real video links & rejects broken non-video YouTube URLs
    const goodYt = built.rooms.setRoomMusic(soloRoom.roomCode, soloSession, {
      url: 'https://www.youtube.com/watch?v=bu7nU9Mhpyo',
      title: '周杰倫 Jay Chou — 告白氣球',
    });
    expect(goodYt.ok).toBe(true);
    expect(goodYt.state?.music.source).toBe('youtube');

    const badYt = built.rooms.setRoomMusic(soloRoom.roomCode, soloSession, {
      url: 'https://www.youtube.com/feed/subscriptions',
    });
    expect(badYt.ok).toBe(false);
  });

  it('syncs VR Parlor 4.0 gun/scold/roaming presence, starts default music paused, allows spectator watch signals, and blocks solo take-seat hijack', async () => {
    const built = await buildServer({ roomManagerOptions: { botDelayMs: 5000 } });
    app = built.app;
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    const wsBase = address.replace(/^http/, 'ws');

    // 1. Default room music starts paused (prevents fake-playing UI before user clicks play)
    const soloRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'solo', name: 'SoloOwner' },
    });
    const soloRoom = soloRes.json<ClientRoomState>();
    expect(soloRoom.music.isPlaying).toBe(false);

    // 2. Outsider cannot hijack a bot seat in someone else's Solo table!
    const intruderRes = await app.inject({ method: 'GET', url: '/api/session' });
    const intruderToken = intruderRes.headers['x-mahjongnow-session'] as string;
    const hijackRes = await app.inject({
      method: 'POST',
      url: `/api/rooms/${soloRoom.roomCode}/take-seat`,
      headers: { 'x-mahjongnow-session': intruderToken },
      payload: { name: 'Hijacker' },
    });
    expect(hijackRes.statusCode).toBeGreaterThanOrEqual(400);

    // 3. Private room with 2 players + 1 connected spectator -> VR 4.0 gun/scold/roaming + spectator watch_signal!
    const hostRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'private', name: 'ParlorHost' },
    });
    const hostToken = hostRes.headers['x-mahjongnow-session'] as string;
    const hostRoom = hostRes.json<ClientRoomState>();

    const friendRes = await app.inject({
      method: 'POST',
      url: `/api/rooms/${hostRoom.roomCode}/join`,
      payload: { name: 'ParlorFriend' },
    });
    const friendToken = friendRes.headers['x-mahjongnow-session'] as string;

    await app.inject({
      method: 'POST',
      url: `/api/rooms/${hostRoom.roomCode}/start`,
      headers: { 'x-mahjongnow-session': hostToken },
    });

    const specRes = await app.inject({ method: 'GET', url: '/api/session' });
    const specToken = specRes.headers['x-mahjongnow-session'] as string;

    const wsA = await openWs(`${wsBase}/ws?room=${hostRoom.roomCode}&wsToken=${encodeURIComponent(hostToken)}`);
    const wsB = await openWs(`${wsBase}/ws?room=${hostRoom.roomCode}&wsToken=${encodeURIComponent(friendToken)}`);
    const wsSpec = await openWs(`${wsBase}/ws?room=${hostRoom.roomCode}&wsToken=${encodeURIComponent(specToken)}`);
    const readA = createWsReader(wsA);
    const readB = createWsReader(wsB);

    try {
      // VR 4.0 Cartoon Revolver shot & Bleeped Scold Rant sync cleanly
      wsA.send(
        JSON.stringify({
          type: 'chaos_send',
          chaosKind: 'pop_gun',
          targetSeat: 1,
        }),
      );
      const gunEv = await readB.waitFor((m) => m.type === 'chaos_event' && m.kind === 'pop_gun');
      expect(gunEv.targetSeat).toBe(1);

      wsA.send(
        JSON.stringify({
          type: 'chaos_send',
          chaosKind: 'scold_rant',
          targetSeat: 1,
          rantText: '🤬 DIU!! #@!$%!!',
        }),
      );
      const rantEv = await readB.waitFor((m) => m.type === 'chaos_event' && m.kind === 'scold_rant');
      expect(rantEv.rantText).toBe('🤬 DIU!! #@!$%!!');

      // VR 4.0 360° Freeroam coordinates + emote sync cleanly via seat_presence
      wsA.send(
        JSON.stringify({
          type: 'seat_presence',
          activity: 'roaming',
          detail: 'Standing on table!!',
          roamX: 2.5,
          roamY: 1.85,
          roamZ: -3.2,
          roamRotY: 1.57,
          emote: 'dance',
        }),
      );
      const roamPres = await readB.waitFor(
        (m) =>
          m.type === 'seat_presence' &&
          (m.presence as { activity?: string }).activity === 'roaming',
      );
      const p = roamPres.presence as {
        roamX?: number;
        roamY?: number;
        roamZ?: number;
        emote?: string;
      };
      expect(p.roamX).toBe(2.5);
      expect(p.roamY).toBe(1.85);
      expect(p.roamZ).toBe(-3.2);
      expect(p.emote).toBe('dance');

      // Connected spectator can relay watch_signal to screen-share host!
      wsSpec.send(
        JSON.stringify({
          type: 'watch_signal',
          toGuestId: hostRoom.viewerGuestId,
          signal: { kind: 'request_stream' },
        }),
      );
      const watchSigOnHost = await readA.waitFor(
        (m) =>
          m.type === 'watch_signal' &&
          (m.signal as { kind?: string }).kind === 'request_stream',
      );
      expect(watchSigOnHost.type).toBe('watch_signal');
    } finally {
      wsA.close();
      wsB.close();
      wsSpec.close();
    }
  });

  it('syncs Table Joker, Hot Potato Bomb raid pass, Parlor Roulette (no live chamber leak), and Tenpai Bluff Call', async () => {
    const built = await buildServer({ roomManagerOptions: { botDelayMs: 5000 } });
    app = built.app;
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    const wsBase = address.replace(/^http/, 'ws');

    const soloRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'solo', name: 'ArcadeTester', rulesetId: 'hk-136-v1' },
    });
    expect(soloRes.statusCode).toBe(201);
    const token = soloRes.headers['x-mahjongnow-session'] as string;
    const initialState = soloRes.json<ClientRoomState>();

    // 1. Balatro-style Table Joker is dealt every hand
    expect(initialState.tableJoker).toBeTruthy();
    expect(initialState.tableJoker?.bonusPoints).toBeGreaterThan(0);
    expect(initialState.tableJoker?.awardedToSeat).toBeNull();

    const ws = await openWs(`${wsBase}/ws?room=${initialState.roomCode}&wsToken=${encodeURIComponent(token)}`);
    const reader = createWsReader(ws);

    try {
      // 2. Fall Guys Hot Potato Bomb raid starts on an opponent & bot auto-passes it cleanly!
      ws.send(JSON.stringify({ type: 'raid_trigger', raidKind: 'hot_bomb' }));
      const bombStarted = await reader.waitFor(
        (m) =>
          m.type === 'room_state' &&
          (m.state as ClientRoomState).activeRaid?.kind === 'hot_bomb',
      );
      const bombState = bombStarted.state as ClientRoomState;
      expect([1, 2, 3]).toContain(bombState.activeRaid?.bombHolderSeat);

      const bombTossEv = await reader.waitFor(
        (m) => m.type === 'chaos_event' && m.kind === 'hot_bomb_toss',
        3500,
      );
      expect(bombTossEv.kind).toBe('hot_bomb_toss');

      // 3. Liar's Bar / Buckshot Parlor Roulette starts & resolves pulls without ever exposing rouletteLiveIndex!
      ws.send(JSON.stringify({ type: 'roulette_start' }));
      const rStarted = await reader.waitFor(
        (m) => m.type === 'room_state' && Boolean((m.state as ClientRoomState).roulette),
      );
      const rObj = (rStarted.state as ClientRoomState).roulette as unknown as Record<string, unknown>;
      expect(rObj.chambersTotal).toBe(6);
      expect(rObj.currentIndex).toBe(0);
      expect(rObj.turnSeat).toBe(0);
      expect(rObj.rouletteLiveIndex).toBeUndefined();

      ws.send(JSON.stringify({ type: 'roulette_pull', rouletteTarget: 'self' }));
      const rOutcome = await reader.waitFor(
        (m) =>
          m.type === 'chaos_event' &&
          (m.kind === 'roulette_click' || m.kind === 'roulette_boom'),
      );
      expect(rOutcome.type).toBe('chaos_event');

      // 4. Mario Kart Blue Shell & Golden Cat broadcast cleanly over chaos_send
      ws.send(JSON.stringify({ type: 'chaos_send', chaosKind: 'blue_shell', targetSeat: 2 }));
      const blueEv = await reader.waitFor((m) => m.type === 'chaos_event' && m.kind === 'blue_shell');
      expect(blueEv.targetSeat).toBe(2);

      // 5. Bluff Call enforces turn >= 4 guard cleanly and leaks zero opponent tiles
      const earlyBluff = built.rooms.callTenpaiBluff(
        initialState.roomCode,
        built.sessions.getByToken(token)!,
        1,
        'tenpai',
      );
      expect(earlyBluff).toBe(false);
    } finally {
      ws.close();
    }
  });

  it('persists Parlor Chips, enforces 24h Tea Break Ad anti-skip/cooldown, Cashier packs, Daily puzzle, Leaderboard & Stake gating', async () => {
    const built = await buildServer({
      roomManagerOptions: { botDelayMs: 5000 },
      sessionStoreOptions: { minAdWatchMs: 40 },
    });
    app = built.app;

    // 1. New session starts with 2,500 chips and 0 RP (Tier 1 Tea Regular)
    const sessionRes = await app.inject({ method: 'GET', url: '/api/session' });
    expect(sessionRes.statusCode).toBe(200);
    const token = sessionRes.headers['x-mahjongnow-session'] as string;
    const sessionData = sessionRes.json<{
      guestId: string;
      wallet: { balance: number; rankPoints: number; tier: { id: string } };
    }>();
    expect(sessionData.wallet.balance).toBe(2500);
    expect(sessionData.wallet.rankPoints).toBe(0);
    expect(sessionData.wallet.tier.id).toBe('tea_regular');

    // 2. GET /api/wallet returns packs, stake tiers, stamps & demo mode
    const walletRes = await app.inject({
      method: 'GET',
      url: '/api/wallet',
      headers: { 'x-mahjongnow-session': token },
    });
    expect(walletRes.statusCode).toBe(200);
    const walletJson = walletRes.json<{
      checkoutMode: string;
      packs: Array<{ id: string }>;
      stakeTiers: Array<{ id: string }>;
    }>();
    expect(walletJson.checkoutMode).toBe('demo');
    expect(walletJson.packs.length).toBe(4);
    expect(walletJson.stakeTiers.length).toBe(4);

    // 3. 24h Rewarded Tea Break Ad: start -> early claim rejected -> after watch claimed -> 2nd start returns 429!
    const adStart = await app.inject({
      method: 'POST',
      url: '/api/wallet/ad/start',
      headers: { 'x-mahjongnow-session': token },
    });
    expect(adStart.statusCode).toBe(200);
    const { adSessionId } = adStart.json<{ adSessionId: string }>();

    const earlyClaim = await app.inject({
      method: 'POST',
      url: '/api/wallet/ad/claim',
      headers: { 'x-mahjongnow-session': token },
      payload: { adSessionId },
    });
    expect(earlyClaim.statusCode).toBe(400);

    await new Promise((r) => setTimeout(r, 60));
    const validClaim = await app.inject({
      method: 'POST',
      url: '/api/wallet/ad/claim',
      headers: { 'x-mahjongnow-session': token },
      payload: { adSessionId },
    });
    expect(validClaim.statusCode).toBe(200);
    expect(validClaim.json<{ wallet: { balance: number } }>().wallet.balance).toBe(4000);

    const repeatStart = await app.inject({
      method: 'POST',
      url: '/api/wallet/ad/start',
      headers: { 'x-mahjongnow-session': token },
    });
    expect(repeatStart.statusCode).toBe(429);

    // 4. Cashier Cage demo checkout adds exact pack chips & unlocks cosmetics
    const buyRes = await app.inject({
      method: 'POST',
      url: '/api/wallet/checkout',
      headers: { 'x-mahjongnow-session': token },
      payload: { packId: 'rosewood_box' },
    });
    expect(buyRes.statusCode).toBe(200);
    const buyJson = buyRes.json<{
      wallet: { balance: number; unlockedCosmetics: string[] };
    }>();
    expect(buyJson.wallet.balance).toBe(22000);
    expect(buyJson.wallet.unlockedCosmetics).toContain('felt_rosewood');

    // 5. Daily puzzle reward grants +200 chips once per UTC day and is idempotent on repeat
    const daily1 = await app.inject({
      method: 'POST',
      url: '/api/wallet/daily-reward',
      headers: { 'x-mahjongnow-session': token },
      payload: { grade: 'optimal' },
    });
    expect(daily1.statusCode).toBe(200);
    expect(daily1.json<{ chips: number; wallet: { balance: number } }>().chips).toBe(200);
    expect(daily1.json<{ wallet: { balance: number } }>().wallet.balance).toBe(22200);

    const daily2 = await app.inject({
      method: 'POST',
      url: '/api/wallet/daily-reward',
      headers: { 'x-mahjongnow-session': token },
      payload: { grade: 'optimal' },
    });
    expect(daily2.statusCode).toBe(200);
    expect(daily2.json<{ alreadyClaimed?: boolean; chips: number }>().alreadyClaimed).toBe(true);
    expect(daily2.json<{ chips: number }>().chips).toBe(0);

    // 6. Leaderboard includes player alongside Kowloon Legends
    const lbRes = await app.inject({
      method: 'GET',
      url: '/api/leaderboard',
      headers: { 'x-mahjongnow-session': token },
    });
    expect(lbRes.statusCode).toBe(200);
    const lbJson = lbRes.json<{ entries: Array<{ guestId: string; isViewer?: boolean }> }>();
    expect(lbJson.entries.some((e) => e.guestId === sessionData.guestId && e.isViewer)).toBe(true);

    // 7. Private room economy endpoint enforces Seal gating (Tea Regular cannot enter TST VIP even with 22,200 chips)
    const roomCreate = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: { 'x-mahjongnow-session': token },
      payload: { mode: 'private', name: 'WalletTester' },
    });
    const room = roomCreate.json<ClientRoomState>();
    const vipTry = await app.inject({
      method: 'PATCH',
      url: `/api/rooms/${room.roomCode}/economy`,
      headers: { 'x-mahjongnow-session': token },
      payload: { stakeTier: 'tst_vip' },
    });
    expect(vipTry.statusCode).toBe(400);

    const chaosToggle = await app.inject({
      method: 'PATCH',
      url: `/api/rooms/${room.roomCode}/economy`,
      headers: { 'x-mahjongnow-session': token },
      payload: { integrityMode: 'backroom_chaos', stakeTier: 'street' },
    });
    expect(chaosToggle.statusCode).toBe(200);
    expect(chaosToggle.json<ClientRoomState>().integrityMode).toBe('backroom_chaos');
    expect(chaosToggle.json<ClientRoomState>().stakeTier).toBe('street');
  });

  it('detects Indonesia geo-locale (id-en vs en-zh), enforces turn shot clock + ORAMA extensions, and guards dice control', async () => {
    const built = await buildServer({
      roomManagerOptions: { botDelayMs: 5000 },
    });
    app = built.app;
    const server = app;
    // 1. Geo-locale detection via proxy headers
    const indoSession = await server.inject({
      method: 'GET',
      url: '/api/session',
      headers: { 'x-vercel-ip-country': 'ID' },
    });
    expect(indoSession.statusCode).toBe(200);
    const indoData = indoSession.json<{ wsToken: string; detectedCountry: string; suggestedLocale: string }>();
    expect(indoData.detectedCountry).toBe('ID');
    expect(indoData.suggestedLocale).toBe('id-en');

    const hkSession = await server.inject({
      method: 'GET',
      url: '/api/session',
      headers: { 'x-vercel-ip-country': 'HK' },
    });
    expect(hkSession.json<{ suggestedLocale: string }>().suggestedLocale).toBe('en-zh');

    // 2. Create PB ORAMA 108 room with 8s Pemula shot clock & request +15s extension
    const createOrama = await server.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: { 'x-mahjongnow-session': indoData.wsToken },
      payload: {
        mode: 'solo',
        rulesetId: 'orama-18',
        oramaLevel: 'pemula',
        turnTimerPreset: 'orama_beginner',
        stakeTier: 'street',
      },
    });
    expect(createOrama.statusCode).toBe(201);
    const oramaRoom = createOrama.json<ClientRoomState>();
    expect(oramaRoom.turnTimerPreset).toBe('orama_beginner');
    expect(oramaRoom.oramaLevel).toBe('pemula');
    expect(oramaRoom.hand?.turnDeadlineAt).toBeTruthy();
    expect(oramaRoom.hand?.jokerIndicator).toBeTruthy();
    expect(oramaRoom.hand?.jokerTileKind).toBeTruthy();
    expect(oramaRoom.hand?.players[0].extensionsLeft).toBe(2);

    const prevDeadline = oramaRoom.hand!.turnDeadlineAt!;
    const extendRes = await server.inject({
      method: 'POST',
      url: `/api/rooms/${oramaRoom.roomCode}/extend-turn`,
      headers: { 'x-mahjongnow-session': indoData.wsToken },
    });
    expect(extendRes.statusCode).toBe(200);
    const extendedRoom = extendRes.json<ClientRoomState>();
    expect(extendedRoom.hand?.players[0].extensionsLeft).toBe(1);
    expect(extendedRoom.hand!.turnDeadlineAt!).toBeGreaterThan(prevDeadline + 10_000);

    // 3. Dice Throw: Street Free table allows controlled dice [6, 6, 6]
    const controlledDiceRes = await server.inject({
      method: 'POST',
      url: `/api/rooms/${oramaRoom.roomCode}/dice`,
      headers: { 'x-mahjongnow-session': indoData.wsToken },
      payload: { diceCount: 3, controlledDice: [6, 6, 6], power: 0.9, style: 'slam', material: 'gold' },
    });
    expect(controlledDiceRes.statusCode).toBe(200);
    const controlledData = controlledDiceRes.json<{ roll: { dice: number[]; sum: number; isControlled?: boolean } }>();
    expect(controlledData.roll.dice).toEqual([6, 6, 6]);
    expect(controlledData.roll.sum).toBe(18);
    expect(controlledData.roll.isControlled).toBe(true);

    // 4. Dice Throw on Ranked Stakes (mong_kok + parlor_stakes): controlledDice MUST be ignored (fair RNG!)
    const rankedRes = await server.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: { 'x-mahjongnow-session': indoData.wsToken },
      payload: { mode: 'solo', rulesetId: 'hk-136-v1', stakeTier: 'mong_kok', integrityMode: 'parlor_stakes' },
    });
    const rankedRoom = rankedRes.json<ClientRoomState>();
    const fairDiceRes = await server.inject({
      method: 'POST',
      url: `/api/rooms/${rankedRoom.roomCode}/dice`,
      headers: { 'x-mahjongnow-session': indoData.wsToken },
      payload: { diceCount: 3, controlledDice: [6, 6, 6] },
    });
    expect(fairDiceRes.statusCode).toBe(200);
    expect(fairDiceRes.json<{ roll: { isControlled?: boolean } }>().roll.isControlled).toBe(false);
  });

  it('lists active public rooms via GET /api/rooms for live Join/Spectate, respects isPublic toggle, and leaks no hidden hands', async () => {
    const built = await buildServer({ roomManagerOptions: { botDelayMs: 5000 } });
    app = built.app;

    // Host A opens a public private-mode room (waiting in lobby)
    const hostA = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'private', name: 'TonHost', rulesetId: 'hk-136-v1', stakeTier: 'street' },
    });
    expect(hostA.statusCode).toBe(201);
    const hostAToken = hostA.headers['x-mahjongnow-session'] as string;
    const lobbyRoom = hostA.json<ClientRoomState>();
    expect(lobbyRoom.isPublic).toBe(true);

    // Host B starts a public solo match (spectatable, NOT hijackable)
    const hostB = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'solo', name: 'SoloPlayer', rulesetId: 'orama-18', stakeTier: 'street' },
    });
    const soloRoom = hostB.json<ClientRoomState>();

    // Host C opens a hidden invite-only room
    const hostC = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { mode: 'private', name: 'SecretHost', isPublic: false },
    });
    const hiddenRoom = hostC.json<ClientRoomState>();
    expect(hiddenRoom.isPublic).toBe(false);

    // Outsider browser lists GET /api/rooms
    const viewerSession = await app.inject({ method: 'GET', url: '/api/session' });
    const viewerToken = viewerSession.headers['x-mahjongnow-session'] as string;
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/rooms',
      headers: { 'x-mahjongnow-session': viewerToken },
    });
    expect(listRes.statusCode).toBe(200);
    const body = listRes.json<{
      rooms: Array<{
        roomCode: string;
        status: string;
        canJoinSeat: boolean;
        canTakeBotSeat: boolean;
        humanCount: number;
        emptySeatCount: number;
        hand?: unknown;
      }>;
    }>();

    const codes = body.rooms.map((r) => r.roomCode);
    expect(codes).toContain(lobbyRoom.roomCode);
    expect(codes).toContain(soloRoom.roomCode);
    expect(codes).not.toContain(hiddenRoom.roomCode);

    const listedLobby = body.rooms.find((r) => r.roomCode === lobbyRoom.roomCode)!;
    expect(listedLobby.canJoinSeat).toBe(true);
    expect(listedLobby.canTakeBotSeat).toBe(false);
    expect(listedLobby.emptySeatCount).toBe(3);
    expect(listedLobby.hand).toBeUndefined();

    const listedSolo = body.rooms.find((r) => r.roomCode === soloRoom.roomCode)!;
    expect(listedSolo.canJoinSeat).toBe(false);
    expect(listedSolo.canTakeBotSeat).toBe(false);
    expect(listedSolo.hand).toBeUndefined();

    // Host A starts the table (bots fill open seats) -> viewer now sees canTakeBotSeat = true!
    await app.inject({
      method: 'POST',
      url: `/api/rooms/${lobbyRoom.roomCode}/start`,
      headers: { 'x-mahjongnow-session': hostAToken },
    });
    const listAfterStart = await app.inject({
      method: 'GET',
      url: '/api/rooms',
      headers: { 'x-mahjongnow-session': viewerToken },
    });
    const startedListed = listAfterStart
      .json<{ rooms: Array<{ roomCode: string; status: string; canTakeBotSeat: boolean }> }>()
      .rooms.find((r) => r.roomCode === lobbyRoom.roomCode)!;
    expect(startedListed.status).toBe('playing');
    expect(startedListed.canTakeBotSeat).toBe(true);

    // Host A hides the room -> disappears from GET /api/rooms
    const hideRes = await app.inject({
      method: 'PATCH',
      url: `/api/rooms/${lobbyRoom.roomCode}/settings`,
      headers: { 'x-mahjongnow-session': hostAToken },
      payload: { isPublic: false },
    });
    expect(hideRes.statusCode).toBe(200);
    expect(hideRes.json<ClientRoomState>().isPublic).toBe(false);

    const listAfterHide = await app.inject({
      method: 'GET',
      url: '/api/rooms',
      headers: { 'x-mahjongnow-session': viewerToken },
    });
    expect(
      listAfterHide.json<{ rooms: Array<{ roomCode: string }> }>().rooms.map((r) => r.roomCode),
    ).not.toContain(lobbyRoom.roomCode);

    // Anti-spam cooldown enforcement: repeating same prop, exceeding 3-prop burst, or spamming reactions is blocked!
    const hostASession = built.sessions.getByToken(hostAToken)!;
    expect(
      built.rooms.broadcastChaosEvent(lobbyRoom.roomCode, hostASession, { kind: 'slipper', targetSeat: 1 }),
    ).toBe(true);
    // Immediate repeat of same prop blocked by 6s per-prop cooldown
    expect(
      built.rooms.broadcastChaosEvent(lobbyRoom.roomCode, hostASession, { kind: 'slipper', targetSeat: 1 }),
    ).toBe(false);
    // 2nd & 3rd distinct props succeed within 12s burst cap, 4th distinct prop is blocked!
    expect(
      built.rooms.broadcastChaosEvent(lobbyRoom.roomCode, hostASession, { kind: 'tomato', targetSeat: 1 }),
    ).toBe(true);
    expect(
      built.rooms.broadcastChaosEvent(lobbyRoom.roomCode, hostASession, { kind: 'duck', targetSeat: 1 }),
    ).toBe(true);
    expect(
      built.rooms.broadcastChaosEvent(lobbyRoom.roomCode, hostASession, { kind: 'coffee', targetSeat: 1 }),
    ).toBe(false);
    // Reaction anti-spam cooldown (3.5s)
    expect(built.rooms.broadcastReaction(lobbyRoom.roomCode, hostASession, '茶', 'Tea')).toBe(true);
    expect(built.rooms.broadcastReaction(lobbyRoom.roomCode, hostASession, '妙', 'Sharp')).toBe(false);
  });
});
