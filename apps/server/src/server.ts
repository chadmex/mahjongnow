import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { EmailCodes, normalizeEmail, configuredSender, type CodeSender } from './emailAuth.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  PARLOR_STAMPS,
  SHOP_CHIP_PACKS,
  STAKE_TIERS,
  getShopPackById,
  isValidRulesetId,
  isValidStakeTierId,
  isValidTurnTimerPreset,
} from '@mahjongnow/engine';
import type {
  AmbientPresetId,
  BotSpeedMode,
  DiceMaterialId,
  DiceThrowStyle,
  LocalePair,
  MatchIntegrityMode,
  OramaSkillLevel,
  PartyModifiers,
  PlayerAction,
  RoomMode,
  RulesetId,
  SeatActivityKind,
  SeatIndex,
  StakeTierId,
  TileKind,
  TurnTimerPreset,
  VrAvatarStyle,
} from '@mahjongnow/engine';
import type { PokerAction } from '@mahjongnow/engine/poker';
import { PokerRoomStore } from './pokerRoomStore.js';
import type { PokerRoomStoreOptions } from './pokerRoomStore.js';
import { RoomManager } from './rooms.js';
import type { RoomManagerOptions, ServerChaosKind } from './rooms.js';
import { SessionStore } from './sessions.js';
import type { GuestSession, SessionStoreOptions } from './sessions.js';

export const SESSION_COOKIE_NAME = 'mahjongnow_sid';
export const SESSION_HEADER_NAME = 'x-mahjongnow-session';

export interface BuildServerOptions {
  roomManagerOptions?: RoomManagerOptions;
  pokerRoomStoreOptions?: PokerRoomStoreOptions;
  sessionStoreOptions?: SessionStoreOptions;
  serveStaticDir?: string;
  corsOrigins?: string[];
  sendEmailCode?: CodeSender;
  previewInboxHash?: string;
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
  if (allowed.length) return allowed.includes(origin);
  return origin === 'https://mahjongnow.vercel.app' ||
    (process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1):[0-9]+$/.test(origin));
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
  pokerRooms: PokerRoomStore;
}> {
  const app = Fastify({ logger: false, trustProxy: true });
  const sessions = new SessionStore(options.sessionStoreOptions);
  const pokerRooms = new PokerRoomStore(options.pokerRoomStoreOptions);
  const rooms = new RoomManager({
    ...options.roomManagerOptions,
    onRoomChange: () => sessions.scheduleSave(),
    lookupGuestName: (guestId) => sessions.getByGuestId(guestId)?.name ?? null,
    lookupPlayerWallet: (guestId) => sessions.getWalletSummary(guestId),
    lookupSeatWalletBadge: (targetGuestId, viewerGuestId) =>
      sessions.getSeatWalletBadge(targetGuestId, viewerGuestId),
    settlePlayerHand: (guestId, input) => sessions.settleHandForPlayer(guestId, input),
  });
  rooms.restoreRooms(sessions.bindRooms(() => rooms.snapshotRooms()));
  const allowedOrigins = parseAllowedOrigins(options.corsOrigins);
  const sender = options.sendEmailCode ?? configuredSender();
  const previewHash = options.previewInboxHash ?? (options.sendEmailCode ? undefined :
    process.env.MAHJONG_PREVIEW_INBOX_SHA256?.trim());
  const testSender = !options.sendEmailCode && /@resend\.dev>?$/i.test(process.env.MAHJONG_EMAIL_FROM?.trim() ?? '');
  const codes = sender && (!testSender || previewHash) ? new EmailCodes(sender) : null;
  // 30-day session retention so persistent chips, Kowloon Seals & Nemesis ledgers survive across weeks!
  const sessionGcTimer = setInterval(() => {
    sessions.pruneStale(30 * 24 * 60 * 60 * 1000);
  }, 60 * 60 * 1000);
  sessionGcTimer.unref?.();

  await app.register(cookie);
  await app.register(websocket, { options: { maxPayload: 65536 } });

  // Clean CORS with credentials support for Vercel frontend -> Render/Railway game server
  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && (request.url.startsWith('/api/') || request.url.startsWith('/ws')) &&
        origin !== `${request.protocol}://${request.host}` && !isOriginAllowed(origin, allowedOrigins)) {
      return reply.code(403).send({ error: 'Origin not allowed.' });
    }
    if (request.url.startsWith('/api/')) reply.header('Cache-Control', 'private, no-store');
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
      reply.header('Access-Control-Max-Age', '86400');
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

  const detectVisitorGeo = (request: FastifyRequest): { country: string | null; suggestedLocale: LocalePair } => {
    const rawCountry =
      (request.headers['x-vercel-ip-country'] as string | undefined) ||
      (request.headers['cf-ipcountry'] as string | undefined) ||
      (request.headers['fly-client-country'] as string | undefined) ||
      (request.headers['x-country-code'] as string | undefined) ||
      null;
    const country = rawCountry ? rawCountry.trim().toUpperCase().slice(0, 2) : null;
    const acceptLang = String(request.headers['accept-language'] ?? '').toLowerCase();
    const isIndonesia = country === 'ID' || (!country && /\bid\b|id-id/.test(acceptLang));
    return {
      country,
      suggestedLocale: isIndonesia ? 'id-en' : 'en-zh',
    };
  };

  function publishIdentity(reply: FastifyReply, request: FastifyRequest, account: GuestSession) {
    setSessionCookie(request, reply, account.token);
    reply.header(SESSION_HEADER_NAME, account.token);
    return { ok: true, guestId: account.guestId };
  }

  // Require the credential already issued to the browser, even when cookies are blocked.
  function authSession(request: FastifyRequest) {
    const token = request.headers[SESSION_HEADER_NAME];
    return typeof token === 'string' ? sessions.getByToken(token) : null;
  }

  app.post<{ Body: { email?: unknown } }>('/api/auth/code', async (request, reply) => {
    if (!codes) return reply.code(503).send({ error: 'Email sign-in is not configured.' });
    const guest = authSession(request);
    if (!guest || sessions.emailFor(guest.guestId)) return reply.code(401).send({ error: 'Refresh and try again.' });
    const email = normalizeEmail(request.body?.email);
    if (!email) return reply.code(400).send({ error: 'Enter a valid email address.' });
    if (previewHash && createHash('sha256').update(email).digest('hex') !== previewHash) {
      return reply.code(403).send({ error: 'Use the Gmail address that received the first MahjongNOW test email. Other addresses are disabled in this preview.' });
    }
    try {
      if (!await codes.issue(guest.token, email, request.ip)) {
        return reply.code(429).send({ error: 'Too many codes requested. Please wait before trying again.' });
      }
      return { ok: true };
    } catch {
      return reply.code(503).send({ error: 'Could not send the code. Try again in a minute.' });
    }
  });

  app.post<{ Body: { email?: unknown; code?: unknown } }>('/api/auth/verify', async (request, reply) => {
    const guest = authSession(request);
    const email = normalizeEmail(request.body?.email);
    if (!codes || !guest || !email || sessions.emailFor(guest.guestId) ||
        !codes.consume(guest.token, email, request.body?.code)) {
      return reply.code(400).send({ error: 'Code incorrect or expired. Check your latest email or request a new code.' });
    }
    const account = sessions.signInVerified(guest, email);
    if (!account) return reply.code(503).send({ error: 'Could not save your account. Please try again later.' });
    rooms.disconnectGuest(account.guestId);
    return publishIdentity(reply, request, account);
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const account = authSession(request);
    if (!account || !sessions.emailFor(account.guestId)) return reply.code(401).send({ error: 'Refresh and try again.' });
    const guest = sessions.signOut(account);
    if (!guest) return reply.code(503).send({ error: 'Sign-out failed. Please retry.' });
    rooms.disconnectGuest(account.guestId);
    return publishIdentity(reply, request, guest);
  });

  // Guest session endpoints
  app.get('/api/session', async (request, reply) => {
    const session = resolveSession(request, reply);
    const geo = detectVisitorGeo(request);
    return {
      guestId: session.guestId,
      name: session.name,
      avatarStyle: session.avatarStyle,
      wsToken: session.token,
      wallet: sessions.getWalletSummary(session.guestId),
      email: sessions.emailFor(session.guestId),
      emailLoginEnabled: Boolean(codes),
      emailPreview: Boolean(codes && previewHash),
      detectedCountry: geo.country,
      suggestedLocale: geo.suggestedLocale,
      liveRoomCount: rooms.listPublicRooms(session.guestId).length,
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
    pokerRooms.updateGuestNameAcrossRooms(session.guestId, session.name);
    return {
      guestId: session.guestId,
      name: session.name,
      avatarStyle: session.avatarStyle,
      wsToken: session.token,
      wallet: sessions.getWalletSummary(session.guestId),
    };
  });

  // =========================================================================
  // Parlor Bankroll, 24h Tea Break Ad Refill, Cashier Cage & Leaderboard APIs
  // =========================================================================
  app.get('/api/wallet', async (request, reply) => {
    const session = resolveSession(request, reply);
    const hasStripe = Boolean(process.env.STRIPE_SECRET_KEY?.trim());
    return {
      wallet: sessions.getWalletSummary(session.guestId),
      packs: SHOP_CHIP_PACKS,
      stakeTiers: STAKE_TIERS,
      stamps: PARLOR_STAMPS,
      checkoutMode: hasStripe ? 'stripe' : 'demo',
    };
  });

  app.post('/api/wallet/ad/start', async (request, reply) => {
    const session = resolveSession(request, reply);
    const res = sessions.startAdReplenish(session.token);
    if (!res.ok) {
      return reply.code(res.nextAdReplenishAt ? 429 : 400).send(res);
    }
    return res;
  });

  app.post<{ Body: { adSessionId?: string } }>('/api/wallet/ad/claim', async (request, reply) => {
    const session = resolveSession(request, reply);
    const adSessionId =
      typeof request.body?.adSessionId === 'string' ? request.body.adSessionId.trim() : '';
    if (!adSessionId) {
      return reply.code(400).send({ error: 'Missing adSessionId.' });
    }
    const res = sessions.claimAdReplenish(session.token, adSessionId);
    if (!res.ok) {
      return reply.code(res.nextAdReplenishAt ? 429 : 400).send(res);
    }
    rooms.broadcastWalletRefresh(session.guestId);
    return res;
  });

  app.post<{ Body: { packId?: string; returnUrl?: string } }>(
    '/api/wallet/checkout',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      const packId = typeof request.body?.packId === 'string' ? request.body.packId.trim() : '';
      const pack = getShopPackById(packId);
      if (!pack) {
        return reply.code(400).send({ error: 'Unknown chip rack selected.' });
      }

      const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
      if (stripeKey) {
        try {
          const originHeader = request.headers.origin;
          const baseReturn =
            typeof request.body?.returnUrl === 'string' && /^https?:\/\//i.test(request.body.returnUrl)
              ? request.body.returnUrl.replace(/\/+$/, '')
              : originHeader && /^https?:\/\//i.test(originHeader)
                ? originHeader.replace(/\/+$/, '')
                : `${isHttpsRequest(request) ? 'https' : 'http'}://${request.headers.host ?? 'localhost:5173'}`;

          const params = new URLSearchParams();
          params.set('mode', 'payment');
          params.set('payment_method_types[0]', 'card');
          params.set('line_items[0][price_data][currency]', 'usd');
          params.set('line_items[0][price_data][unit_amount]', String(pack.priceUsdCents));
          params.set(
            'line_items[0][price_data][product_data][name]',
            `MahjongNOW ${pack.name} (${pack.chips.toLocaleString()} Parlor Chips)`,
          );
          params.set('line_items[0][quantity]', '1');
          params.set('metadata[packId]', pack.id);
          params.set('metadata[guestId]', session.guestId);
          params.set('success_url', `${baseReturn}/?checkout_success=1&session_id={CHECKOUT_SESSION_ID}`);
          params.set('cancel_url', `${baseReturn}/?checkout_cancel=1`);

          const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${stripeKey}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: params.toString(),
          });
          const data = (await stripeRes.json()) as { url?: string; id?: string; error?: { message?: string } };
          if (!stripeRes.ok || !data.url) {
            return reply.code(502).send({
              error: data.error?.message ?? 'Unable to create Stripe checkout session.',
            });
          }
          return { mode: 'stripe', checkoutUrl: data.url, checkoutId: data.id };
        } catch {
          return reply.code(502).send({ error: 'Payment gateway temporarily unreachable.' });
        }
      }

      // Demo Cashier Mode (clearly labeled in UI when STRIPE_SECRET_KEY is not configured)
      const granted = sessions.grantPurchasedPack(session.token, pack.id);
      if (!granted.ok) {
        return reply.code(400).send({ error: granted.error });
      }
      rooms.broadcastWalletRefresh(session.guestId);
      return {
        mode: 'demo',
        wallet: granted.wallet,
        pack: granted.pack,
      };
    },
  );

  app.post<{ Body: { sessionId?: string } }>('/api/wallet/stripe/verify', async (request, reply) => {
    const session = resolveSession(request, reply);
    const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
    const sessionId = typeof request.body?.sessionId === 'string' ? request.body.sessionId.trim() : '';
    if (!stripeKey) {
      return reply.code(400).send({ error: 'Stripe verification is not enabled on this server.' });
    }
    if (!sessionId || !/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) {
      return reply.code(400).send({ error: 'Invalid Stripe checkout session ID.' });
    }
    try {
      const res = await fetch(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
        {
          headers: { Authorization: `Bearer ${stripeKey}` },
        },
      );
      const data = (await res.json()) as {
        payment_status?: string;
        metadata?: { packId?: string; guestId?: string };
      };
      if (!res.ok || data.payment_status !== 'paid') {
        return reply.code(402).send({ error: 'Checkout session is not marked paid yet.' });
      }
      const packId = data.metadata?.packId;
      if (!packId) {
        return reply.code(400).send({ error: 'Checkout metadata missing chip rack ID.' });
      }
      const granted = sessions.grantPurchasedPack(session.token, packId, sessionId);
      if (!granted.ok) {
        return reply.code(400).send({ error: granted.error });
      }
      rooms.broadcastWalletRefresh(session.guestId);
      return granted;
    } catch {
      return reply.code(502).send({ error: 'Failed to verify payment with Stripe.' });
    }
  });

  app.post<{ Body: { grade?: 'optimal' | 'runner_up' } }>(
    '/api/wallet/daily-reward',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      const grade = request.body?.grade === 'runner_up' ? 'runner_up' : 'optimal';
      const res = sessions.claimDailyPuzzleReward(session.token, grade);
      if (!res.ok) {
        return reply.code(400).send(res);
      }
      rooms.broadcastWalletRefresh(session.guestId);
      return res;
    },
  );

  app.patch<{ Body: { stampId?: string | null } }>('/api/wallet/stamp', async (request, reply) => {
    const session = resolveSession(request, reply);
    const stampId =
      request.body?.stampId === null
        ? null
        : typeof request.body?.stampId === 'string'
          ? request.body.stampId
          : null;
    const wallet = sessions.setPinnedStamp(session.token, stampId);
    if (!wallet) return reply.code(400).send({ error: 'Session not found.' });
    rooms.broadcastWalletRefresh(session.guestId);
    return { wallet };
  });

  app.get('/api/leaderboard', async (request, reply) => {
    const session = resolveSession(request, reply);
    return {
      entries: sessions.getLeaderboard(session.guestId),
      viewerWallet: sessions.getWalletSummary(session.guestId),
    };
  });

  // List active public rooms (Live Tables directory for Join / Bot Hot-Swap / Spectate)
  app.get('/api/rooms', async (request, reply) => {
    const session = resolveSession(request, reply);
    return {
      rooms: rooms.listPublicRooms(session.guestId),
      serverNow: Date.now(),
    };
  });

  // Create room (solo, private, or zero-player AI Cage Match) with ruleset, stake tier & integrity mode
  app.post<{
    Body: {
      mode?: RoomMode;
      name?: string;
      rulesetId?: RulesetId;
      seed?: string;
      botSpeed?: BotSpeedMode;
      turnTimerPreset?: TurnTimerPreset;
      oramaLevel?: OramaSkillLevel;
      partyModifiers?: PartyModifiers;
      stakeTier?: StakeTierId;
      integrityMode?: MatchIntegrityMode;
      isPublic?: boolean;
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
    const stakeTier: StakeTierId | undefined = isValidStakeTierId(request.body?.stakeTier)
      ? request.body.stakeTier
      : undefined;
    const integrityMode: MatchIntegrityMode | undefined =
      request.body?.integrityMode === 'backroom_chaos'
        ? 'backroom_chaos'
        : request.body?.integrityMode === 'parlor_stakes'
          ? 'parlor_stakes'
          : undefined;
    const turnTimerPreset: TurnTimerPreset | undefined = isValidTurnTimerPreset(
      request.body?.turnTimerPreset,
    )
      ? request.body.turnTimerPreset
      : undefined;
    const oramaLevel: OramaSkillLevel | undefined =
      request.body?.oramaLevel === 'pemula'
        ? 'pemula'
        : request.body?.oramaLevel === 'kejuaraan'
          ? 'kejuaraan'
          : undefined;
    const state = rooms.createRoom(session, mode, rulesetId, {
      seed: typeof request.body?.seed === 'string' ? request.body.seed : undefined,
      botSpeed: request.body?.botSpeed,
      turnTimerPreset,
      oramaLevel,
      partyModifiers: request.body?.partyModifiers,
      stakeTier,
      integrityMode,
      isPublic: typeof request.body?.isPublic === 'boolean' ? request.body.isPublic : undefined,
    });
    return reply.code(201).send(state);
  });

  // Update stake tier & integrity mode (Parlor Stakes vs Backroom Chaos) in private lobby
  app.patch<{
    Params: { code: string };
    Body: { stakeTier?: StakeTierId; integrityMode?: MatchIntegrityMode };
  }>('/api/rooms/:code/economy', async (request, reply) => {
    const session = resolveSession(request, reply);
    const res = rooms.setRoomEconomyConfig(request.params.code, session, {
      stakeTier: request.body?.stakeTier,
      integrityMode: request.body?.integrityMode,
    });
    if (!res.ok) {
      return reply.code(400).send({ error: res.error });
    }
    return res.state;
  });

  // Match-End 1-Click Rematch & Double Stakes (加底 ×2) vote
  app.post<{
    Params: { code: string };
    Body: { ready?: boolean; doubleStakes?: boolean };
  }>('/api/rooms/:code/rematch-vote', async (request, reply) => {
    const session = resolveSession(request, reply);
    const res = rooms.toggleRematchVote(request.params.code, session, {
      ready: Boolean(request.body?.ready ?? true),
      doubleStakes: Boolean(request.body?.doubleStakes),
    });
    if (!res.ok) {
      return reply.code(400).send({ error: res.error });
    }
    return res.state;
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

  // Update Solo Bot Speed / Turn Shot Clock / ORAMA Tier / Party Modifiers
  app.patch<{
    Params: { code: string };
    Body: {
      botSpeed?: BotSpeedMode;
      turnTimerPreset?: TurnTimerPreset;
      oramaLevel?: OramaSkillLevel;
      partyModifiers?: PartyModifiers;
      isPublic?: boolean;
    };
  }>(
    '/api/rooms/:code/settings',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      const res = rooms.updateRoomSettings(request.params.code, session, {
        botSpeed: request.body?.botSpeed,
        turnTimerPreset: request.body?.turnTimerPreset,
        oramaLevel: request.body?.oramaLevel,
        partyModifiers: request.body?.partyModifiers,
        isPublic: typeof request.body?.isPublic === 'boolean' ? request.body.isPublic : undefined,
      });
      if (!res.ok) {
        return reply.code(400).send({ error: res.error });
      }
      return res.state;
    },
  );

  // PB ORAMA 108 BAB III.5: Request +15s Thinking Extension
  app.post<{ Params: { code: string } }>(
    '/api/rooms/:code/extend-turn',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      const res = rooms.requestTurnExtension(request.params.code, session);
      if (!res.ok) {
        return reply.code(400).send({ error: res.error });
      }
      return res.state;
    },
  );

  // Interactive 3D Dice Throw (fair on Ranked Stakes; supports Controlled Dice on Street/Backroom)
  app.post<{
    Params: { code: string };
    Body: {
      diceCount?: 2 | 3;
      controlledDice?: number[] | null;
      power?: number;
      angle?: number;
      spin?: number;
      style?: DiceThrowStyle;
      material?: DiceMaterialId;
    };
  }>('/api/rooms/:code/dice', async (request, reply) => {
    const session = resolveSession(request, reply);
    const res = rooms.throwDice(request.params.code, session, request.body ?? {});
    if (!res.ok) {
      return reply.code(400).send({ error: res.error });
    }
    return { roll: res.roll, state: res.state };
  });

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

  // Missing rooms and seats owned by other guests have the same empty response.
  app.get<{ Params: { code: string } }>('/api/resume/:code', async (request, reply) => {
    const session = resolveSession(request, reply);
    reply.header('Cache-Control', 'private, no-store');
    return { resume: rooms.getResumeSeat(request.params.code, session.guestId) };
  });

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

      const socketToken = session.token;
      socket.on('message', (rawData: Buffer | ArrayBuffer | Buffer[]) => {
        if (session.token !== socketToken) return;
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
            turnTimerPreset?: TurnTimerPreset;
            oramaLevel?: OramaSkillLevel;
            diceCount?: 2 | 3;
            controlledDice?: number[] | null;
            power?: number;
            angle?: number;
            spin?: number;
            diceStyle?: DiceThrowStyle;
            diceMaterial?: DiceMaterialId;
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
            hoverSlot?: number | null;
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

          if (parsed.type === 'turn_timer_set' && parsed.turnTimerPreset) {
            rooms.updateRoomSettings(roomCode, session, {
              turnTimerPreset: parsed.turnTimerPreset,
              oramaLevel: parsed.oramaLevel,
            });
            return;
          }

          if (parsed.type === 'turn_extend') {
            rooms.requestTurnExtension(roomCode, session);
            return;
          }

          if (parsed.type === 'dice_throw') {
            rooms.throwDice(roomCode, session, {
              diceCount: parsed.diceCount,
              controlledDice: parsed.controlledDice,
              power: parsed.power,
              angle: parsed.angle,
              spin: parsed.spin,
              style: parsed.diceStyle,
              material: parsed.diceMaterial,
            });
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
              hoverSlot: parsed.hoverSlot,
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

      // Detect network loss even without a close frame from the browser.
      let alive = true;
      socket.on('pong', () => { alive = true; });
      const heartbeat = setInterval(() => {
        if (!alive) return socket.terminate();
        alive = false;
        if (socket.readyState === 1) socket.ping();
      }, 15_000);
      heartbeat.unref();
      socket.on('close', () => {
        clearInterval(heartbeat);
        rooms.detachSocket(roomCode, socket);
      });
    },
  );

  // =========================================================================
  // Multiplayer Poker Parlor REST & WebSocket Endpoints
  // =========================================================================

  app.get('/api/poker/rooms/public', async (request, reply) => {
    const session = resolveSession(request, reply);
    return reply.send({ rooms: pokerRooms.listPublicRooms(session.guestId) });
  });

  app.post<{ Body: { name?: string; highRoller?: boolean } }>(
    '/api/poker/rooms',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      if (typeof request.body?.name === 'string' && request.body.name.trim().length > 0) {
        sessions.updateName(session.token, request.body.name);
      }
      const room = pokerRooms.createRoom({
        hostGuestId: session.guestId,
        hostName: session.name,
        highRoller: Boolean(request.body?.highRoller),
      });
      return reply.code(201).send({
        code: room.code,
        room,
        wsToken: session.token,
      });
    },
  );

  app.post<{ Params: { code: string }; Body: { name?: string } }>(
    '/api/poker/rooms/:code/join',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      if (typeof request.body?.name === 'string' && request.body.name.trim().length > 0) {
        sessions.updateName(session.token, request.body.name);
      }
      const res = pokerRooms.joinRoom(request.params.code, session.guestId, session.name);
      if (!res.ok) {
        return reply.code(404).send({ error: res.error, reason: 'not_found' });
      }
      return {
        code: res.room.code,
        room: res.room,
        wsToken: session.token,
      };
    },
  );

  app.get<{ Params: { code: string } }>(
    '/api/poker/rooms/:code',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      const room = pokerRooms.getRoomState(request.params.code, session.guestId);
      if (!room) {
        return reply.code(404).send({
          error: 'Poker room not found. The invite code may be invalid or expired.',
          reason: 'not_found',
        });
      }
      return {
        room,
        wsToken: session.token,
      };
    },
  );

  app.post<{ Params: { code: string }; Body: { action?: PokerAction } }>(
    '/api/poker/rooms/:code/action',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      if (!request.body?.action || typeof request.body.action.kind !== 'string') {
        return reply.code(400).send({ error: 'Missing poker action payload.' });
      }
      const res = pokerRooms.applyAction(request.params.code, session.guestId, request.body.action);
      if (!res.ok) {
        return reply.code(400).send({ error: res.error });
      }
      return { room: res.room };
    },
  );

  app.post<{ Params: { code: string } }>(
    '/api/poker/rooms/:code/next-hand',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      const res = pokerRooms.nextHand(request.params.code, session.guestId);
      if (!res.ok) {
        return reply.code(400).send({ error: res.error });
      }
      return { room: res.room };
    },
  );

  app.post<{ Params: { code: string } }>(
    '/api/poker/rooms/:code/rebuy',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      const res = pokerRooms.rebuy(request.params.code, session.guestId);
      if (!res.ok) {
        return reply.code(400).send({ error: res.error });
      }
      return { room: res.room };
    },
  );

  app.post<{ Params: { code: string } }>(
    '/api/poker/rooms/:code/stakes',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      const res = pokerRooms.toggleStakes(request.params.code, session.guestId);
      if (!res.ok) {
        return reply.code(400).send({ error: res.error });
      }
      return { room: res.room };
    },
  );

  app.post<{
    Params: { code: string };
    Body: { startingChips?: number; smallBlind?: number; bigBlind?: number; seatCount?: number };
  }>('/api/poker/rooms/:code/config', async (request, reply) => {
    const session = resolveSession(request, reply);
    const body = request.body ?? {};
    const res = pokerRooms.updateConfig(request.params.code, session.guestId, body);
    if (!res.ok) {
      return reply.code(400).send({ error: res.error });
    }
    return { room: res.room };
  });

  app.post<{ Params: { code: string } }>(
    '/api/poker/rooms/:code/bomb-pot',
    async (request, reply) => {
      const session = resolveSession(request, reply);
      const res = pokerRooms.startBombPot(request.params.code, session.guestId);
      if (!res.ok) {
        return reply.code(400).send({ error: res.error });
      }
      return { room: res.room };
    },
  );

  app.get<{ Querystring: { room?: string; wsToken?: string } }>(
    '/ws/poker',
    { websocket: true },
    (socket, request) => {
      const roomCode = request.query?.room?.trim().toUpperCase();
      const queryToken = request.query?.wsToken?.trim();
      const cookieToken = request.cookies[SESSION_COOKIE_NAME];
      const session =
        (queryToken ? sessions.getByToken(queryToken) : null) ??
        (cookieToken ? sessions.getByToken(cookieToken) : null);

      if (!roomCode) {
        socket.send(JSON.stringify({ type: 'error', error: 'Missing room code.' }));
        socket.close(1008, 'Missing room code');
        return;
      }

      if (!session) {
        socket.send(
          JSON.stringify({ type: 'error', error: 'Guest session missing. Refresh to initialize.' }),
        );
        socket.close(1008, 'Missing session');
        return;
      }

      const attached = pokerRooms.attachSocket(roomCode, socket, session);
      if (!attached) {
        socket.send(
          JSON.stringify({ type: 'error', error: 'Poker room not found.', reason: 'not_found' }),
        );
        socket.close(1008, 'Room not found');
        return;
      }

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

      const socketToken = session.token;
      socket.on('message', (rawData: Buffer | ArrayBuffer | Buffer[]) => {
        if (session.token !== socketToken) return;
        try {
          const parsed = JSON.parse(rawData.toString()) as {
            type?: string;
            action?: PokerAction;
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
            stroke?: {
              id?: string;
              color?: string;
              width?: number;
              points?: unknown;
              stamp?: string;
            };
            text?: string;
            event?: unknown;
          };

          if (parsed.type === 'ping') {
            socket.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
            return;
          }

          if (parsed.type === 'voice_audio') {
            if (!checkRate('voice_audio', 40)) return;
            if (typeof parsed.data === 'string') {
              pokerRooms.relayVoiceAudio(roomCode, session, parsed.data, parsed.sr);
            }
            return;
          }

          if (
            parsed.type === 'voice_signal' ||
            parsed.type === 'watch_signal' ||
            parsed.type === 'music_signal'
          ) {
            if (!checkRate('rtc_signal', 120)) return;
          } else if (parsed.type === 'whiteboard_stroke') {
            if (!checkRate('live_canvas', 45)) return;
          } else if (!checkRate('general', 32)) {
            return;
          }

          if (parsed.type === 'poker_action' && parsed.action) {
            const res = pokerRooms.applyAction(roomCode, session.guestId, parsed.action);
            if (!res.ok) {
              socket.send(JSON.stringify({ type: 'poker_error', error: res.error }));
            }
            return;
          }

          if (parsed.type === 'poker_next_hand') {
            const res = pokerRooms.nextHand(roomCode, session.guestId);
            if (!res.ok) {
              socket.send(JSON.stringify({ type: 'poker_error', error: res.error }));
            }
            return;
          }

          if (parsed.type === 'poker_rebuy') {
            const res = pokerRooms.rebuy(roomCode, session.guestId);
            if (!res.ok) {
              socket.send(JSON.stringify({ type: 'poker_error', error: res.error }));
            }
            return;
          }

          if (parsed.type === 'poker_toggle_stakes') {
            const res = pokerRooms.toggleStakes(roomCode, session.guestId);
            if (!res.ok) {
              socket.send(JSON.stringify({ type: 'poker_error', error: res.error }));
            }
            return;
          }

          if (parsed.type === 'chat_send' && typeof parsed.text === 'string') {
            pokerRooms.broadcastChat(roomCode, session, parsed.text);
            return;
          }

          if (parsed.type === 'music_set') {
            const res = pokerRooms.setMusic(roomCode, session, {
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

          if (parsed.type === 'music_control' && parsed.command) {
            const res = pokerRooms.controlMusic(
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

          if (parsed.type === 'music_stream_request') {
            pokerRooms.requestMusicStream(roomCode, session);
            return;
          }

          if (
            parsed.type === 'music_signal' &&
            typeof parsed.toGuestId === 'string' &&
            parsed.signal
          ) {
            pokerRooms.relayMusicSignal(roomCode, session, parsed.toGuestId, parsed.signal);
            return;
          }

          if (parsed.type === 'watch_set') {
            const res = pokerRooms.setWatch(roomCode, session, {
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
            const res = pokerRooms.controlWatch(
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
            pokerRooms.requestWatchStream(roomCode, session);
            return;
          }

          if (
            parsed.type === 'watch_signal' &&
            typeof parsed.toGuestId === 'string' &&
            parsed.signal
          ) {
            pokerRooms.relayWatchSignal(roomCode, session, parsed.toGuestId, parsed.signal);
            return;
          }

          if (parsed.type === 'voice_join') {
            const ok = pokerRooms.joinVoice(roomCode, session, Boolean(parsed.muted));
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
            pokerRooms.leaveVoice(roomCode, session);
            return;
          }

          if (parsed.type === 'voice_mute') {
            pokerRooms.setVoiceMute(roomCode, session, Boolean(parsed.muted));
            return;
          }

          if (
            parsed.type === 'voice_signal' &&
            typeof parsed.toGuestId === 'string' &&
            parsed.signal
          ) {
            pokerRooms.relayVoiceSignal(roomCode, session, parsed.toGuestId, parsed.signal);
            return;
          }

          if (parsed.type === 'whiteboard_stroke' && parsed.stroke) {
            pokerRooms.addWhiteboardStroke(roomCode, session, parsed.stroke);
            return;
          }

          if (parsed.type === 'whiteboard_clear') {
            pokerRooms.clearWhiteboard(roomCode, session);
            return;
          }

          if (parsed.type === 'chaos_event') {
            pokerRooms.relayChaosEvent(roomCode, session, parsed.event ?? parsed);
            return;
          }
        } catch {
          socket.send(JSON.stringify({ type: 'error', error: 'Malformed WebSocket message.' }));
        }
      });

      let alive = true;
      socket.on('pong', () => {
        alive = true;
      });
      const heartbeat = setInterval(() => {
        if (!alive) return socket.terminate();
        alive = false;
        if (socket.readyState === 1) socket.ping();
      }, 15_000);
      heartbeat.unref();
      socket.on('close', () => {
        clearInterval(heartbeat);
        pokerRooms.detachSocket(roomCode, socket);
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
      setHeaders: (res, filePath) => {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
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
    sessions.dispose();
    rooms.dispose();
    pokerRooms.dispose();
  });

  return { app, sessions, rooms, pokerRooms };
}
