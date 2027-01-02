import type {
  BotSpeedMode,
  ClientRoomState,
  DiceMaterialId,
  DiceRollEvent,
  DiceThrowStyle,
  LeaderboardEntry,
  LocalePair,
  MatchIntegrityMode,
  OramaSkillLevel,
  ParlorStampSpec,
  PartyModifiers,
  PlayerAction,
  PublicRoomSummary,
  RoomMode,
  RulesetId,
  SeatIndex,
  ShopChipPack,
  StakeTierId,
  StakeTierSpec,
  TurnTimerPreset,
  VrAvatarStyle,
  WalletSummary,
} from '@mahjongnow/engine';

export interface GuestProfile {
  guestId: string;
  name: string;
  avatarStyle?: VrAvatarStyle;
  wsToken?: string;
  email?: string | null;
  emailLoginEnabled?: boolean;
  emailPreview?: boolean;
  wallet?: WalletSummary | null;
  detectedCountry?: string | null;
  suggestedLocale?: LocalePair;
  liveRoomCount?: number;
}

export interface WalletOverviewResponse {
  wallet: WalletSummary;
  packs: ShopChipPack[];
  stakeTiers: StakeTierSpec[];
  stamps: ParlorStampSpec[];
  checkoutMode: 'stripe' | 'demo';
}

const SESSION_HEADER = 'x-mahjongnow-session';
const FALLBACK_TOKEN_KEY = 'mahjongnow:cross-origin-sid';
const VERCEL_API_FALLBACK = 'https://mahjongnow-server.onrender.com';

/** Base URL for the hosted Fastify game server when deployed separately (e.g. Vercel -> Render) */
export function getApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_URL as string | undefined)?.trim() ?? '';
  if (raw) return raw.replace(/\/+$/, '');

  // Vercel rewrites unknown paths to index.html, so API calls silently receive
  // the app shell when VITE_API_URL is missing. Keep the public deployment usable
  // with the same shared server used by Mahjong rooms and poker rooms.
  if (typeof window !== 'undefined' && window.location?.hostname?.endsWith('.vercel.app')) {
    return VERCEL_API_FALLBACK;
  }
  return '';
}

export function isCrossOriginApi(): boolean {
  const base = getApiBaseUrl();
  if (!base || typeof window === 'undefined') return false;
  try {
    return new URL(base, window.location.origin).origin !== window.location.origin;
  } catch {
    return false;
  }
}

let volatileToken: string | null = null;

export function getCrossOriginSessionToken(): string | null {
  if (volatileToken) return volatileToken;
  try {
    const saved = window.localStorage.getItem(FALLBACK_TOKEN_KEY);
    if (saved) return saved;
  } catch {
    // Some embedded browsers allow tab storage only.
  }
  try {
    return window.sessionStorage.getItem(FALLBACK_TOKEN_KEY);
  } catch {
    return null;
  }
}

function storeCrossOriginSessionToken(token: string | null): void {
  if (!token) return;
  try {
    window.localStorage.setItem(FALLBACK_TOKEN_KEY, token);
    volatileToken = null;
  } catch {
    // Keep HTTP and WebSocket on one guest even when storage is blocked.
    volatileToken = token;
    try { window.sessionStorage.setItem(FALLBACK_TOKEN_KEY, token); } catch { /* memory only */ }
  }
}

export function buildWsUrl(roomCode: string): string {
  const base = getApiBaseUrl();
  let wsOrigin: string;
  if (base) {
    const parsed = new URL(base);
    const proto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    wsOrigin = `${proto}//${parsed.host}`;
  } else {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    wsOrigin = `${proto}//${window.location.host}`;
  }
  const params = new URLSearchParams({ room: roomCode });
  const token = getCrossOriginSessionToken();
  if (token) {
    params.set('wsToken', token);
  }
  return `${wsOrigin}/ws?${params.toString()}`;
}

export class ApiError extends Error {
  status: number;
  reason?: string;
  state?: ClientRoomState | null;

  constructor(message: string, status: number, reason?: string, state?: ClientRoomState | null) {
    super(message);
    this.status = status;
    this.reason = reason;
    this.state = state;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const fallbackToken = getCrossOriginSessionToken();
  if (fallbackToken) {
    headers[SESSION_HEADER] = fallbackToken;
  }

  const base = getApiBaseUrl();
  const url = base ? `${base}${path}` : path;

  // Guard against stalled mobile cellular handoffs hanging UI buttons indefinitely
  // (keep /api/session generous for Render free-tier cold starts).
  const timeoutMs = path === '/api/session' ? 45000 : 16000;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const externalSignal = init?.signal;
  const onExternalAbort = () => controller?.abort(externalSignal?.reason);
  if (controller && externalSignal) {
    if (externalSignal.aborted) controller.abort(externalSignal.reason);
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer =
    controller !== null
      ? setTimeout(() => {
          controller.abort(new ApiError('Request timed out. Check your connection and retry.', 408));
        }, timeoutMs)
      : null;

  let res: Response;
  try {
    res = await fetch(url, {
      credentials: 'include',
      ...init,
      signal: controller ? controller.signal : init?.signal,
      headers: {
        ...headers,
        ...(init?.headers as Record<string, string> | undefined),
      },
    });
  } catch (err: unknown) {
    if (controller?.signal.aborted && !externalSignal?.aborted) {
      throw new ApiError('Request timed out. Check your connection and retry.', 408);
    }
    throw err;
  } finally {
    if (timer !== null) clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }

  const returnedToken = res.headers.get(SESSION_HEADER);
  if (returnedToken && getCrossOriginSessionToken() === fallbackToken) {
    storeCrossOriginSessionToken(returnedToken);
  }

  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new ApiError(
        res.status >= 500
          ? 'Game server is waking up or temporarily unavailable. Please retry in a few seconds.'
          : `Unexpected server response (${res.status}).`,
        res.status,
      );
    }
  }

  if (!returnedToken && getCrossOriginSessionToken() === fallbackToken && typeof data.wsToken === 'string' && data.wsToken.length > 0) {
    storeCrossOriginSessionToken(data.wsToken);
  }

  if (!res.ok) {
    throw new ApiError(
      typeof data.error === 'string' ? data.error : `Request failed (${res.status})`,
      res.status,
      typeof data.reason === 'string' ? data.reason : undefined,
      (data.state as ClientRoomState | null | undefined) ?? null,
    );
  }

  return data as T;
}

export async function emailAccount(action: 'code' | 'verify' | 'logout', email?: string, code?: string) {
  await ensureSession();
  if (!getCrossOriginSessionToken()) throw new Error('Allow site storage, then refresh to continue.');
  await requestJson('/api/auth/' + action, {
    method: 'POST', body: JSON.stringify({ email, code }),
  });
  if (action === 'code') return;
  if (action === 'logout') localStorage.removeItem('mahjongnow.lastSeat');
  // Invalidate cached wallets, socket state and guest profiles in every open tab.
  localStorage.setItem('mahjongnow.identity', String(Date.now()));
  window.location.reload();
}

let sessionBootstrapPromise: Promise<GuestProfile> | null = null;

export function fetchSession(): Promise<GuestProfile> {
  if (!sessionBootstrapPromise) {
    sessionBootstrapPromise = requestJson<GuestProfile>('/api/session')
      .catch((err) => {
        sessionBootstrapPromise = null;
        throw err;
      });
  }
  return sessionBootstrapPromise;
}

/** Ensures a single guest session cookie/token exists before parallel room fetches fire (fixes invite-link dual-session race!) */
export async function ensureSession(): Promise<void> {
  // A stored token can be stale after a server restart. Validate it once before
  // room creation and lobby polling can accidentally create different guests.
  await fetchSession();
}

/** Only offer a local hand before submitting the online room request. */
export async function waitForSoloSession(signal: AbortSignal, onSlow: () => void): Promise<boolean> {
  if (signal.aborted) return false;
  const timer = setTimeout(onSlow, 1200);
  const cancel = () => clearTimeout(timer);
  signal.addEventListener('abort', cancel, { once: true });
  try {
    // Keep the shared session alive for other requests if this attempt is abandoned.
    await ensureSession();
    return !signal.aborted;
  } finally {
    cancel();
    signal.removeEventListener('abort', cancel);
  }
}

export function updateSessionName(name: string): Promise<GuestProfile> {
  return requestJson<GuestProfile>('/api/session', {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });
}

export function updateSessionAvatar(avatarStyle: VrAvatarStyle): Promise<GuestProfile> {
  return requestJson<GuestProfile>('/api/session', {
    method: 'PATCH',
    body: JSON.stringify({ avatarStyle }),
  });
}

export function fetchLiveRooms(): Promise<{
  rooms: PublicRoomSummary[];
  serverNow: number;
}> {
  return ensureSession().then(() =>
    requestJson<{ rooms: PublicRoomSummary[]; serverNow: number }>('/api/rooms'),
  );
}

export function createRoom(
  mode: RoomMode,
  name?: string,
  rulesetId?: RulesetId,
  extra?: {
    seed?: string;
    botSpeed?: BotSpeedMode;
    partyModifiers?: PartyModifiers;
    stakeTier?: StakeTierId;
    integrityMode?: MatchIntegrityMode;
    turnTimerPreset?: TurnTimerPreset;
    oramaLevel?: OramaSkillLevel;
    isPublic?: boolean;
  },
): Promise<ClientRoomState> {
  return ensureSession().then(() =>
    requestJson<ClientRoomState>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify({
        mode,
        name,
        rulesetId,
        seed: extra?.seed,
        botSpeed: extra?.botSpeed,
        partyModifiers: extra?.partyModifiers,
        stakeTier: extra?.stakeTier,
        integrityMode: extra?.integrityMode,
        turnTimerPreset: extra?.turnTimerPreset,
        oramaLevel: extra?.oramaLevel,
        isPublic: extra?.isPublic,
      }),
    }),
  );
}

export function updateRoomEconomy(
  code: string,
  input: { stakeTier?: StakeTierId; integrityMode?: MatchIntegrityMode },
): Promise<ClientRoomState> {
  return requestJson<ClientRoomState>(`/api/rooms/${encodeURIComponent(code)}/economy`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function voteRoomRematch(
  code: string,
  input: { ready: boolean; doubleStakes?: boolean },
): Promise<ClientRoomState> {
  return requestJson<ClientRoomState>(`/api/rooms/${encodeURIComponent(code)}/rematch-vote`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function takeOverBotSeat(
  code: string,
  options?: { seat?: SeatIndex; name?: string },
): Promise<ClientRoomState> {
  return requestJson<ClientRoomState>(`/api/rooms/${encodeURIComponent(code)}/take-seat`, {
    method: 'POST',
    body: JSON.stringify(options ?? {}),
  });
}

export function updateRoomSettings(
  code: string,
  input: {
    botSpeed?: BotSpeedMode;
    partyModifiers?: PartyModifiers;
    turnTimerPreset?: TurnTimerPreset;
    oramaLevel?: OramaSkillLevel;
    isPublic?: boolean;
  },
): Promise<ClientRoomState> {
  return requestJson<ClientRoomState>(`/api/rooms/${encodeURIComponent(code)}/settings`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function extendTurnHttp(code: string): Promise<ClientRoomState> {
  return requestJson<ClientRoomState>(`/api/rooms/${encodeURIComponent(code)}/extend-turn`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function throwDiceHttp(
  code: string,
  input: {
    diceCount?: 2 | 3;
    power?: number;
    angle?: number;
    spin?: number;
    style?: DiceThrowStyle;
    material?: DiceMaterialId;
    desiredDice?: number[];
  },
): Promise<{ ok: true; roll: DiceRollEvent }> {
  return requestJson<{ ok: true; roll: DiceRollEvent }>(
    `/api/rooms/${encodeURIComponent(code)}/dice`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function updateRoomRuleset(
  code: string,
  rulesetId: RulesetId,
): Promise<ClientRoomState> {
  return requestJson<ClientRoomState>(`/api/rooms/${encodeURIComponent(code)}/ruleset`, {
    method: 'PATCH',
    body: JSON.stringify({ rulesetId }),
  });
}

export interface ResumeSeat {
  code: string;
  hand?: number;
}

export async function fetchResumeSeat(code: string): Promise<ResumeSeat | null> {
  await ensureSession();
  const result = await requestJson<{ resume: ResumeSeat | null }>(
    `/api/resume/${encodeURIComponent(code)}`,
  );
  return result.resume;
}

export function fetchRoom(code: string): Promise<ClientRoomState> {
  return ensureSession().then(() =>
    requestJson<ClientRoomState>(`/api/rooms/${encodeURIComponent(code)}`),
  );
}

export function joinRoom(
  code: string,
  options?: { seat?: SeatIndex; name?: string },
): Promise<ClientRoomState> {
  return ensureSession().then(() => requestJson<ClientRoomState>(`/api/rooms/${encodeURIComponent(code)}/join`, {
    method: 'POST',
    body: JSON.stringify(options ?? {}),
  }));
}

export function startPrivateRoom(code: string): Promise<ClientRoomState> {
  return requestJson<ClientRoomState>(`/api/rooms/${encodeURIComponent(code)}/start`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function startNextHand(code: string): Promise<ClientRoomState> {
  return requestJson<ClientRoomState>(`/api/rooms/${encodeURIComponent(code)}/next-hand`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function submitRoomActionHttp(
  code: string,
  action: PlayerAction,
  actionId: string,
  expectedVersion?: number,
): Promise<ClientRoomState> {
  return requestJson<ClientRoomState>(`/api/rooms/${encodeURIComponent(code)}/action`, {
    method: 'POST',
    body: JSON.stringify({ action, actionId, expectedVersion }),
  });
}

export function sendRoomChatHttp(code: string, text: string): Promise<ClientRoomState> {
  return requestJson<ClientRoomState>(`/api/rooms/${encodeURIComponent(code)}/chat`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export function sendRoomReactionHttp(
  code: string,
  emoji: string,
  label: string,
): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/rooms/${encodeURIComponent(code)}/react`, {
    method: 'POST',
    body: JSON.stringify({ emoji, label }),
  });
}

export function sendWhiteboardStrokeHttp(
  code: string,
  stroke: {
    id: string;
    color: string;
    width: number;
    points: [number, number][];
    stamp?: string;
  },
): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(
    `/api/rooms/${encodeURIComponent(code)}/whiteboard/stroke`,
    {
      method: 'POST',
      body: JSON.stringify({ stroke }),
    },
  );
}

export function clearWhiteboardHttp(code: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(
    `/api/rooms/${encodeURIComponent(code)}/whiteboard/clear`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
  );
}

export async function fetchIceServers(): Promise<RTCIceServer[]> {
  const data = await requestJson<{ iceServers?: RTCIceServer[] }>('/api/ice-servers');
  return Array.isArray(data.iceServers) ? data.iceServers : [];
}

export function fetchWalletOverview(): Promise<WalletOverviewResponse> {
  return ensureSession().then(() => requestJson<WalletOverviewResponse>('/api/wallet'));
}

export function startAdReplenish(): Promise<{
  ok: true;
  adSessionId: string;
  durationSec: number;
  rewardChips: number;
}> {
  return requestJson('/api/wallet/ad/start', { method: 'POST', body: JSON.stringify({}) });
}

export function claimAdReplenish(adSessionId: string): Promise<{
  ok: true;
  wallet: WalletSummary;
  addedChips: number;
}> {
  return requestJson('/api/wallet/ad/claim', {
    method: 'POST',
    body: JSON.stringify({ adSessionId }),
  });
}

export function purchaseChipPack(packId: string): Promise<{
  mode: 'stripe' | 'demo';
  checkoutUrl?: string;
  checkoutId?: string;
  wallet?: WalletSummary;
  pack?: ShopChipPack;
}> {
  const returnUrl = typeof window !== 'undefined' ? window.location.origin : undefined;
  return requestJson('/api/wallet/checkout', {
    method: 'POST',
    body: JSON.stringify({ packId, returnUrl }),
  });
}

export function verifyStripeCheckout(sessionId: string): Promise<{
  ok: true;
  wallet: WalletSummary;
  pack: ShopChipPack;
  alreadyFulfilled?: boolean;
}> {
  return requestJson('/api/wallet/stripe/verify', {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  });
}

export function claimDailyPuzzleReward(grade: 'optimal' | 'runner_up' = 'optimal'): Promise<{
  ok: true;
  wallet: WalletSummary;
  chips: number;
  streak: number;
  alreadyClaimed?: boolean;
}> {
  return requestJson('/api/wallet/daily-reward', {
    method: 'POST',
    body: JSON.stringify({ grade }),
  });
}

export function pinParlorStamp(stampId: string | null): Promise<{ wallet: WalletSummary }> {
  return requestJson('/api/wallet/stamp', {
    method: 'PATCH',
    body: JSON.stringify({ stampId }),
  });
}

export function fetchLeaderboard(): Promise<{
  entries: LeaderboardEntry[];
  viewerWallet: WalletSummary;
}> {
  return ensureSession().then(() => requestJson('/api/leaderboard'));
}
