import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { ClientRoomState } from '@mahjongnow/engine';
import { SESSION_COOKIE_NAME, buildServer } from './server.js';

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
});
