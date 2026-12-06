import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isValidRulesetId } from '@mahjongnow/engine';
import type {
  AmbientPresetId,
  BotSpeedMode,
  PartyModifiers,
  PlayerAction,
  RoomMode,
  RulesetId,
  SeatActivityKind,
  SeatIndex,
  TileKind,
  VrAvatarStyle,
} from '@mahjongnow/engine';
import { RoomManager } from './rooms.js';
import type { RoomManagerOptions, ServerChaosKind } from './rooms.js';
import { SessionStore } from './sessions.js';
import type { GuestSession } from './sessions.js';

export const SESSION_COOKIE_NAME = 'mahjongnow_sid';
export const SESSION_HEADER_NAME = 'x-mahjongnow-session';

export interface BuildServerOptions {
  roomManagerOptions?: RoomManagerOptions;
  serveStaticDir?: string;
  corsOrigins?: string[];
}

function parseAllowedOrigins(explicit?: string[]): string[] {
  if (explicit) return explicit;
  const raw = process.env.CORS_ORIGIN ?? '';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function isOriginAllowed(origin: string | undefined, allowed: string[]): boolean {
  if (!origin) return false;
  if (allowed.length === 0) {
    // Allow *.vercel.app and localhost by default when CORS_ORIGIN is not locked down
    return (
      origin.endsWith('.vercel.app') ||
      origin.startsWith('http://localhost:') ||
      origin.startsWith('http://127.0.0.1:')
    );
  }
  return allowed.includes('*') || allowed.includes(origin);
}

function isHttpsRequest(request: FastifyRequest): boolean {
  const fwd = request.headers['x-forwarded-proto'];
  if (typeof fwd === 'string' && fwd.split(',')[0]?.trim() === 'https') {
    return true;
  }
  return request.protocol === 'https' || process.env.NODE_ENV === 'production';
}

function setSessionCookie(request: FastifyRequest, reply: FastifyReply, token: string): void {
  const secure = isHttpsRequest(request);
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    path: '/',
    maxAge: 60 * 60 * 24 * 30, // 30 days
  });
}

export async function buildServer(options: BuildServerOptions = {}): Promise<{
  app: FastifyInstance;
  sessions: SessionStore;
  rooms: RoomManager;
}> {
  const app = Fastify({ logger: false, trustProxy: true });
  const sessions = new SessionStore();
  const rooms = new RoomManager({
    ...options.roomManagerOptions,
    lookupGuestName: (guestId) => sessions.getByGuestId(guestId)?.name ?? null,
  });
  const allowedOrigins = parseAllowedOrigins(options.corsOrigins);
  const sessionGcTimer = setInterval(() => {
    sessions.pruneStale(24 * 60 * 60 * 1000);
  }, 30 * 60 * 1000);
  sessionGcTimer.unref?.();

  await app.register(cookie);
  await app.register(websocket, { options: { maxPayload: 65536 } });

  // Clean CORS with credentials support for Vercel frontend -> Render/Railway game server
  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && isOriginAllowed(origin, allowedOrigins)) {
      reply.header('Access-Control-Allow-Origin', origin);
      reply.header('Vary', 'Origin');
      reply.header('Access-Control-Allow-Credentials', 'true');
      reply.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
      reply.header(
        'Access-Control-Allow-Headers',
        `Content-Type, ${SESSION_HEADER_NAME}`,
      );
      reply.header('Access-Control-Expose-Headers', SESSION_HEADER_NAME);
    }

    if (request.method === 'OPTIONS') {
      return reply.code(204).send();
    }
  });

  function resolveSession(request: FastifyRequest, reply: FastifyReply): GuestSession {
    const cookieToken = request.cookies[SESSION_COOKIE_NAME];
    const headerToken =
      typeof request.headers[SESSION_HEADER_NAME] === 'string'
        ? request.headers[SESSION_HEADER_NAME]
        : undefined;
    // Always prefer whichever token resolves to a LIVE session so a stale cookie NEVER overrides a valid header token!
    const existing =
      (headerToken ? sessions.getByToken(headerToken) : null) ??
      (cookieToken ? sessions.getByToken(cookieToken) : null);
    const { session, isNew } = existing
      ? { session: existing, isNew: false }
      : sessions.getOrCreate(headerToken ?? cookieToken);
    if (isNew || cookieToken !== session.token) {
      setSessionCookie(request, reply, session.token);
    }
    // Expose opaque token header for browsers that block cross-site cookies (iOS Safari ITP / private tabs)
    reply.header(SESSION_HEADER_NAME, session.token);
    return session;
  }

  // Health check
  app.get('/api/health', async () => ({ ok: true, service: 'mahjongnow' }));

  // WebRTC ICE/TURN server config (supports ICE_SERVERS_JSON or METERED_DOMAIN/METERED_API_KEY env overrides,
  // with STUN + OpenRelay TURN port 80/443 UDP+TCP+TLS fallback for 4G/Symmetric NAT!)
  app.get('/api/ice-servers', async () => {
    const customJson = process.env.ICE_SERVERS_JSON?.trim();
    if (customJson) {
      try {
        const parsed = JSON.parse(customJson) as unknown;
        if (Array.isArray(parsed) && parsed.length > 0) {
          return { iceServers: parsed };
        }
      } catch {
        // fall through to default servers
      }
    }

    const meteredDomain = process.env.METERED_DOMAIN?.trim();
    const meteredKey = process.env.METERED_API_KEY?.trim();
    if (meteredDomain && meteredKey) {
      try {
        const res = await fetch(
          `https://${encodeURIComponent(meteredDomain)}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredKey)}`,
          { signal: AbortSignal.timeout(4000) },
        );
        if (res.ok) {
          const data = (await res.json()) as unknown;
          if (Array.isArray(data) && data.length > 0) {
            return { iceServers: data };
          }
        }
      } catch {
        // fall through to public openrelay fallback
      }
    }

    return {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
      ],
    };
  });

  // Guest session endpoints
  app.get('/api/session', async (request, reply) => {
    const session = resolveSession(request, reply);
    return {
      guestId: session.guestId,
      name: session.name,
      avatarStyle: session.avatarStyle,
      wsToken: session.token,
    };
  });

  app.patch<{ Body: { name?: string; avatarStyle?: VrAvatarStyle } }>('/api/session', async (request, reply) => {
    const session = resolveSession(request, reply);
    if (typeof request.body?.name === 'string') {
      sessions.updateName(session.token, request.body.name);
    }
    if (request.body?.avatarStyle) {
      sessions.updateAvatarStyle(session.token, request.body.avatarStyle);
    }
    rooms.updateGuestNameAcrossRooms(session);
    return {
      guestId: session.guestId,
      name: session.name,
      avatarStyle: session.avatarStyle,
      wsToken: session.token,
    };
  });

  // Create room (solo, private, or zero-player AI Chaos Cage Match) with selectable ruleset & optional wall seed
  app.post<{
    Body: {
      mode?: RoomMode;
      name?: string;
      rulesetId?: RulesetId;
      seed?: string;
      botSpeed?: BotSpeedMode;
      partyModifiers?: PartyModifiers;
    };
  }>('/api/rooms', async (request, reply) => {
    const session = resolveSession(request, reply);
    if (typeof request.body?.name === 'string' && request.body.name.trim().length > 0) {
      sessions.updateName(session.token, request.body.name);
    }
    const mode: RoomMode =
      request.body?.mode === 'private'
        ? 'private'
        : request.body?.mode === 'cage'
          ? 'cage'
          : 'solo';
    const rulesetId: RulesetId = isValidRulesetId(request.body?.rulesetId)
      ? request.body.rulesetId
      : 'hk-136-v1';
    const state = rooms.createRoom(session, mode, rulesetId, {
      seed: typeof request.body?.seed === 'string' ? request.body.seed : undefined,
      botSpeed: request.body?.botSpeed,
      partyModifiers: request.body?.partyModifiers,
    });
    return reply.code(201).send(state);
  });

  // 5th-Friend Spectator Bot Hot-Swap: take over any bot seat mid-match!
  app.post<{ Params: { code: string }; Body: { seat?: SeatIndex; name?: string } }>(
    '/api/rooms/:code/take-seat',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      if (typeof request.body?.name === 'string' && request.body.name.trim().length > 0) {
        sessions.updateName(session.token, request.body.name);
      }
      const preferredSeat =
        request.body?.seat !== undefined && [0, 1, 2, 3].includes(request.body.seat)
          ? request.body.seat
          : undefined;
      const result = rooms.takeOverBotSeat(request.params.code, session, preferredSeat);
      if (!result.ok) {
        return reply.code(409).send({ error: result.error });
      }
      return result.state;
    },
  );

  // Update Solo Bot Speed / Party Modifiers
  app.patch<{ Params: { code: string }; Body: { botSpeed?: BotSpeedMode; partyModifiers?: PartyModifiers } }>(
    '/api/rooms/:code/settings',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      const res = rooms.updateRoomSettings(request.params.code, session, {
        botSpeed: request.body?.botSpeed,
        partyModifiers: request.body?.partyModifiers,
      });
      if (!res.ok) {
        return reply.code(400).send({ error: res.error });
      }
      return res.state;
    },
  );

  // Switch ruleset in a private lobby before the hand starts
  app.patch<{ Params: { code: string }; Body: { rulesetId?: RulesetId } }>(
    '/api/rooms/:code/ruleset',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      if (!isValidRulesetId(request.body?.rulesetId)) {
        return reply.code(400).send({ error: 'Invalid ruleset ID.' });
      }
      const res = rooms.setRoomRuleset(request.params.code, session, request.body.rulesetId);
      if (!res.ok) {
        return reply.code(400).send({ error: res.error });
      }
      return res.state;
    },
  );

  // Get room state
  app.get<{ Params: { code: string } }>('/api/rooms/:code', async (request, reply) => {
    const session = resolveSession(request, reply);
    const state = rooms.getRoomState(request.params.code, session);
    if (!state) {
      return reply.code(404).send({
        error: 'Table not found. The invite code may be invalid or expired.',
        reason: 'not_found',
      });
    }
    return state;
  });

  // Join private room as guest
  app.post<{ Params: { code: string }; Body: { seat?: SeatIndex; name?: string } }>(
    '/api/rooms/:code/join',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      if (typeof request.body?.name === 'string' && request.body.name.trim().length > 0) {
        sessions.updateName(session.token, request.body.name);
      }
      const preferredSeat =
        request.body?.seat !== undefined &&
        [0, 1, 2, 3].includes(request.body.seat)
          ? request.body.seat
          : undefined;

      const result = rooms.joinRoom(request.params.code, session, preferredSeat);
      if (!result.ok) {
        const status = result.reason === 'not_found' ? 404 : 409;
        return reply.code(status).send({
          error: result.error,
          reason: result.reason,
          state: result.state ?? null,
        });
      }
      return result.state;
    },
  );

  // Start private table (fills open seats with bots)
  app.post<{ Params: { code: string } }>('/api/rooms/:code/start', async (request, reply) => {
    const session = resolveSession(request, reply);
    const result = rooms.startPrivateRoom(request.params.code, session);
    if (!result.ok) {
      return reply.code(400).send({ error: result.error });
    }
    return result.state;
  });

  // Deal next hand after win or exhaustive draw
  app.post<{ Params: { code: string } }>('/api/rooms/:code/next-hand', async (request, reply) => {
    const session = resolveSession(request, reply);
    const result = rooms.startNextHand(request.params.code, session);
    if (!result.ok) {
      return reply.code(400).send({ error: result.error });
    }
    return result.state;
  });

  // Submit gameplay action (REST fallback + idempotent)
  app.post<{
    Params: { code: string };
    Body: { action: PlayerAction; actionId?: string; expectedVersion?: number };
  }>('/api/rooms/:code/action', async (request, reply) => {
    const session = resolveSession(request, reply);
    if (!request.body?.action || typeof request.body.action.type !== 'string') {
      return reply.code(400).send({ error: 'Missing action payload.' });
    }
    const result = rooms.submitAction(request.params.code, session, request.body.action, {
      actionId: request.body.actionId,
      expectedVersion: request.body.expectedVersion,
    });
    if (!result.ok) {
      return reply.code(400).send({ error: result.error, state: result.state ?? null });
    }
    return result.state;
  });

  // HTTP fallback for Live Table Chat (guarantees chat delivers even during momentary mobile 4G WS reconnects!)
  app.post<{ Params: { code: string }; Body: { text?: string } }>(
    '/api/rooms/:code/chat',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      const text = typeof request.body?.text === 'string' ? request.body.text.trim() : '';
      if (!text) {
        return reply.code(400).send({ error: 'Message cannot be empty.' });
      }
      const chatRes = rooms.addChatMessage(request.params.code, session, text);
      if (!chatRes.ok) {
        if (chatRes.reason === 'not_found') {
          return reply.code(404).send({ error: 'Table not found.' });
        }
        if (chatRes.reason === 'forbidden') {
          return reply.code(403).send({ error: 'Connect to the table first to chat.' });
        }
        return reply.code(400).send({ error: 'Message cannot be empty.' });
      }
      const state = rooms.getRoomState(request.params.code, session);
      return state ?? { ok: true };
    },
  );

  // HTTP fallback for Quick Reactions
  app.post<{ Params: { code: string }; Body: { emoji?: string; label?: string } }>(
    '/api/rooms/:code/react',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      const ok = rooms.broadcastReaction(
        request.params.code,
        session,
        typeof request.body?.emoji === 'string' ? request.body.emoji : '',
        typeof request.body?.label === 'string' ? request.body.label : '',
      );
      if (!ok) {
        return reply.code(400).send({ error: 'Could not send reaction.' });
      }
      return { ok: true };
    },
  );

  // HTTP fallbacks for Shared Parlor Whiteboard (syncs even during momentary WS reconnects!)
  app.post<{
    Params: { code: string };
    Body: {
      stroke?: {
        id?: string;
        color?: string;
        width?: number;
        points?: unknown;
        stamp?: string;
      };
    };
  }>('/api/rooms/:code/whiteboard/stroke', async (request, reply) => {
    const session = resolveSession(request, reply);
    const s = request.body?.stroke;
    if (!s || !Array.isArray(s.points)) {
      return reply.code(400).send({ error: 'Invalid whiteboard stroke.' });
    }
    const pts: [number, number][] = [];
    for (const pt of s.points.slice(0, 140)) {
      if (Array.isArray(pt) && pt.length >= 2) {
        const x = Number(pt[0]);
        const y = Number(pt[1]);
        if (Number.isFinite(x) && Number.isFinite(y)) {
          pts.push([x, y]);
        }
      }
    }
    const ok = rooms.addWhiteboardStroke(request.params.code, session, {
      id: typeof s.id === 'string' ? s.id : undefined,
      color: typeof s.color === 'string' ? s.color : '#18181b',
      width: typeof s.width === 'number' ? s.width : 5,
      points: pts,
      stamp: typeof s.stamp === 'string' ? s.stamp : undefined,
    });
    if (!ok) {
      return reply.code(400).send({ error: 'Could not save whiteboard stroke.' });
    }
    return { ok: true };
  });

  app.post<{ Params: { code: string } }>(
    '/api/rooms/:code/whiteboard/clear',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      const ok = rooms.clearWhiteboard(request.params.code, session);
      if (!ok) {
        return reply.code(400).send({ error: 'Could not clear whiteboard.' });
      }
      return { ok: true };
    },
  );

  // Real-time WebSocket connection scoped to room + authenticated by HttpOnly cookie (or cross-origin wsToken)
  app.get<{ Querystring: { room?: string; wsToken?: string } }>(
    '/ws',
    { websocket: true },
    (socket, request) => {
      const roomCode = request.query?.room?.trim().toUpperCase();
      const queryToken = request.query?.wsToken?.trim();
      const cookieToken = request.cookies[SESSION_COOKIE_NAME];
      // Prefer whichever token resolves to a LIVE session so a stale cookie NEVER breaks WS auth!
      const session =
        (queryToken ? sessions.getByToken(queryToken) : null) ??
        (cookieToken ? sessions.getByToken(cookieToken) : null);

      if (!roomCode) {
        socket.send(JSON.stringify({ type: 'error', error: 'Missing room code.' }));
        socket.close(1008, 'Missing room code');
        return;
      }

      if (!session) {
        socket.send(JSON.stringify({ type: 'error', error: 'Guest session missing. Refresh to initialize.' }));
        socket.close(1008, 'Missing session');
        return;
      }

      const attached = rooms.attachSocket(roomCode, socket, session);
      if (!attached) {
        socket.send(JSON.stringify({ type: 'error', error: 'Room not found.', reason: 'not_found' }));
        socket.close(1008, 'Room not found');
        return;
      }

      // Lightweight per-socket sliding-window rate limiter (protects Render from message floods!)
      const rateBuckets = new Map<string, { count: number; resetAt: number }>();
      const checkRate = (bucket: string, limitPerSec: number): boolean => {
        const now = Date.now();
        const cur = rateBuckets.get(bucket);
        if (!cur || now >= cur.resetAt) {
          rateBuckets.set(bucket, { count: 1, resetAt: now + 1000 });
          return true;
        }
        if (cur.count >= limitPerSec) return false;
        cur.count += 1;
        return true;
      };

      socket.on('message', (rawData: Buffer | ArrayBuffer | Buffer[]) => {
        try {
          const parsed = JSON.parse(rawData.toString()) as {
            type?: string;
            action?: PlayerAction;
            actionId?: string;
            expectedVersion?: number;
            url?: string;
            presetId?: AmbientPresetId;
            title?: string;
            source?: 'tab_stream' | 'screen_share';
            command?: 'play' | 'pause' | 'seek' | 'stop';
            positionSec?: number;
            muted?: boolean;
            toGuestId?: string;
            signal?: unknown;
            data?: string;
            sr?: number;
            text?: string;
            emoji?: string;
            label?: string;
            chaosKind?: ServerChaosKind;
            targetSeat?: SeatIndex | null;
            tileKind?: TileKind;
            stingerId?: string;
            comboCount?: number;
            rantText?: string;
            originPos?: [number, number, number];
            avatarStyle?: VrAvatarStyle;
            raidKind?: 'police_raid' | 'blackout' | 'musical_chairs' | 'hot_bomb';
            rouletteTarget?: SeatIndex | 'self';
            bluffClaim?: 'tenpai' | 'bluff';
            botSpeed?: BotSpeedMode;
            stroke?: {
              id?: string;
              color?: string;
              width?: number;
              points?: unknown;
              stamp?: string;
            };
            activity?: SeatActivityKind;
            detail?: string | null;
            holdingProp?: string | null;
            aimTargetSeat?: SeatIndex | null;
            lookX?: number;
            lookY?: number;
            roamX?: number;
            roamY?: number;
            roamZ?: number;
            roamRotY?: number;
            emote?: string | null;
          };

          if (parsed.type === 'ping') {
            socket.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
            return;
          }

          if (parsed.type === 'voice_audio') {
            if (!checkRate('voice_audio', 40)) return;
            if (typeof parsed.data === 'string') {
              rooms.relayVoiceAudio(roomCode, session, parsed.data, parsed.sr);
            }
            return;
          }

          if (
            parsed.type === 'voice_signal' ||
            parsed.type === 'watch_signal' ||
            parsed.type === 'music_signal'
          ) {
            if (!checkRate('rtc_signal', 120)) return;
          } else if (
            parsed.type === 'seat_presence' ||
            parsed.type === 'whiteboard_stroke'
          ) {
            if (!checkRate('live_canvas', 45)) return;
          } else if (
            parsed.type === 'action' ||
            parsed.type === 'voice_join' ||
            parsed.type === 'voice_leave' ||
            parsed.type === 'voice_mute' ||
            parsed.type === 'chat_send'
          ) {
            if (!checkRate('critical', 32)) {
              if (parsed.type === 'action') {
                socket.send(
                  JSON.stringify({
                    type: 'action_error',
                    error: 'Slow down a moment — rate limit reached.',
                    actionId: parsed.actionId,
                  }),
                );
              }
              return;
            }
          } else if (!checkRate('general', 22)) {
            return;
          }

          if (parsed.type === 'avatar_set' && parsed.avatarStyle) {
            sessions.updateAvatarStyle(session.token, parsed.avatarStyle);
            rooms.updateGuestNameAcrossRooms(session);
            return;
          }

          if (parsed.type === 'action' && parsed.action) {
            const res = rooms.submitAction(roomCode, session, parsed.action, {
              actionId: parsed.actionId,
              expectedVersion: parsed.expectedVersion,
            });
            if (!res.ok) {
              socket.send(
                JSON.stringify({
                  type: 'action_error',
                  error: res.error,
                  actionId: parsed.actionId,
                  state: res.state ?? null,
                }),
              );
            }
            return;
          }

          if (parsed.type === 'music_set') {
            const res = rooms.setRoomMusic(roomCode, session, {
              url: parsed.url,
              presetId: parsed.presetId,
              title: parsed.title,
              source: parsed.source === 'tab_stream' ? 'tab_stream' : undefined,
            });
            if (!res.ok) {
              socket.send(JSON.stringify({ type: 'music_error', error: res.error }));
            }
            return;
          }

          if (parsed.type === 'watch_set') {
            const res = rooms.setRoomWatch(roomCode, session, {
              url: parsed.url,
              source: parsed.source === 'screen_share' ? 'screen_share' : undefined,
              title: parsed.title,
            });
            if (!res.ok) {
              socket.send(JSON.stringify({ type: 'watch_error', error: res.error }));
            }
            return;
          }

          if (parsed.type === 'watch_control' && parsed.command) {
            const res = rooms.controlRoomWatch(
              roomCode,
              session,
              parsed.command,
              parsed.positionSec,
            );
            if (!res.ok) {
              socket.send(JSON.stringify({ type: 'watch_error', error: res.error }));
            }
            return;
          }

          if (parsed.type === 'watch_stream_request') {
            rooms.requestWatchStream(roomCode, session);
            return;
          }

          if (parsed.type === 'watch_signal' && typeof parsed.toGuestId === 'string' && parsed.signal) {
            rooms.relayWatchSignal(roomCode, session, parsed.toGuestId, parsed.signal);
            return;
          }

          if (parsed.type === 'chat_send' && typeof parsed.text === 'string') {
            const chatRes = rooms.addChatMessage(roomCode, session, parsed.text);
            if (!chatRes.ok) {
              socket.send(
                JSON.stringify({
                  type: 'chat_error',
                  error:
                    chatRes.reason === 'forbidden'
                      ? 'Could not post chat — reconnect to this table first.'
                      : 'Chat message could not be sent.',
                }),
              );
            }
            return;
          }

          if (parsed.type === 'raid_trigger' && parsed.raidKind) {
            if (
              parsed.raidKind === 'police_raid' ||
              parsed.raidKind === 'blackout' ||
              parsed.raidKind === 'musical_chairs' ||
              parsed.raidKind === 'hot_bomb'
            ) {
              rooms.triggerParlorRaid(roomCode, session, parsed.raidKind);
            }
            return;
          }

          if (parsed.type === 'raid_hide') {
            rooms.submitRaidHide(roomCode, session);
            return;
          }

          if (
            parsed.type === 'raid_bomb_pass' &&
            parsed.targetSeat !== undefined &&
            parsed.targetSeat !== null
          ) {
            rooms.passRaidBomb(roomCode, session, parsed.targetSeat);
            return;
          }

          if (parsed.type === 'roulette_start') {
            rooms.startParlorRoulette(roomCode, session);
            return;
          }

          if (parsed.type === 'roulette_pull') {
            rooms.pullRouletteTrigger(
              roomCode,
              session,
              parsed.rouletteTarget !== undefined ? parsed.rouletteTarget : 'self',
            );
            return;
          }

          if (
            parsed.type === 'bluff_call' &&
            parsed.targetSeat !== undefined &&
            parsed.targetSeat !== null
          ) {
            rooms.callTenpaiBluff(
              roomCode,
              session,
              parsed.targetSeat,
              parsed.bluffClaim === 'bluff' ? 'bluff' : 'tenpai',
            );
            return;
          }

          if (parsed.type === 'loan_shark_accept') {
            rooms.acceptLoanSharkOffer(roomCode, session);
            return;
          }

          if (parsed.type === 'bot_speed_set' && parsed.botSpeed) {
            rooms.updateRoomSettings(roomCode, session, { botSpeed: parsed.botSpeed });
            return;
          }

          if (parsed.type === 'whiteboard_stroke' && parsed.stroke) {
            rooms.addWhiteboardStroke(roomCode, session, parsed.stroke);
            return;
          }

          if (parsed.type === 'whiteboard_clear') {
            rooms.clearWhiteboard(roomCode, session);
            return;
          }

          if (parsed.type === 'seat_presence') {
            rooms.broadcastPresence(roomCode, session, {
              activity: parsed.activity,
              detail: parsed.detail,
              holdingProp: parsed.holdingProp,
              aimTargetSeat: parsed.aimTargetSeat,
              lookX: parsed.lookX,
              lookY: parsed.lookY,
              roamX: parsed.roamX,
              roamY: parsed.roamY,
              roamZ: parsed.roamZ,
              roamRotY: parsed.roamRotY,
              emote: parsed.emote,
            });
            return;
          }

          if (parsed.type === 'react_send') {
            rooms.broadcastReaction(
              roomCode,
              session,
              typeof parsed.emoji === 'string' ? parsed.emoji : '',
              typeof parsed.label === 'string' ? parsed.label : '',
            );
            return;
          }

          if (parsed.type === 'chaos_send' && parsed.chaosKind) {
            rooms.broadcastChaosEvent(roomCode, session, {
              kind: parsed.chaosKind,
              targetSeat:
                parsed.targetSeat !== undefined && parsed.targetSeat !== null
                  ? parsed.targetSeat
                  : null,
              tileKind: parsed.tileKind,
              stingerId: parsed.stingerId,
              comboCount: parsed.comboCount,
              rantText: parsed.rantText,
              originPos: parsed.originPos,
            });
            return;
          }

          if (parsed.type === 'music_stream_request') {
            rooms.requestMusicStream(roomCode, session);
            return;
          }

          if (parsed.type === 'music_signal' && typeof parsed.toGuestId === 'string' && parsed.signal) {
            rooms.relayMusicSignal(roomCode, session, parsed.toGuestId, parsed.signal);
            return;
          }

          if (parsed.type === 'music_control' && parsed.command) {
            const res = rooms.controlRoomMusic(
              roomCode,
              session,
              parsed.command,
              parsed.positionSec,
            );
            if (!res.ok) {
              socket.send(JSON.stringify({ type: 'music_error', error: res.error }));
            }
            return;
          }

          if (parsed.type === 'voice_join') {
            const ok = rooms.joinVoice(roomCode, session, Boolean(parsed.muted));
            if (!ok) {
              socket.send(
                JSON.stringify({
                  type: 'voice_error',
                  error: 'Could not join voice channel — refresh or reconnect to this table.',
                }),
              );
            }
            return;
          }

          if (parsed.type === 'voice_leave') {
            rooms.leaveVoice(roomCode, session);
            return;
          }

          if (parsed.type === 'voice_mute') {
            rooms.setVoiceMute(roomCode, session, Boolean(parsed.muted));
            return;
          }

          if (parsed.type === 'voice_signal' && typeof parsed.toGuestId === 'string' && parsed.signal) {
            rooms.relayVoiceSignal(roomCode, session, parsed.toGuestId, parsed.signal);
            return;
          }
        } catch {
          socket.send(JSON.stringify({ type: 'error', error: 'Malformed WebSocket message.' }));
        }
      });

      socket.on('close', () => {
        rooms.detachSocket(roomCode, socket);
      });
    },
  );

  // Serve built web bundle when running single-server production mode
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const staticDir = options.serveStaticDir ?? path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(staticDir)) {
    await app.register(fastifyStatic, {
      root: staticDir,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/') || request.url.startsWith('/ws')) {
        return reply.code(404).send({ error: 'Not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  app.addHook('onClose', async () => {
    clearInterval(sessionGcTimer);
    rooms.dispose();
  });

  return { app, sessions, rooms };
}
