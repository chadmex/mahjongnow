import type {
  BotSpeedMode,
  ClientRoomState,
  PartyModifiers,
  PlayerAction,
  RoomMode,
  RulesetId,
  SeatIndex,
  VrAvatarStyle,
} from '@mahjongnow/engine';

export interface GuestProfile {
  guestId: string;
  name: string;
  avatarStyle?: VrAvatarStyle;
  wsToken?: string;
}

const SESSION_HEADER = 'x-mahjongnow-session';
const FALLBACK_TOKEN_KEY = 'mahjongnow:cross-origin-sid';

/** Base URL for the hosted Fastify game server when deployed separately (e.g. Vercel -> Render) */
export function getApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_URL as string | undefined)?.trim() ?? '';
  return raw.replace(/\/+$/, '');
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

export function getCrossOriginSessionToken(): string | null {
  try {
    return window.localStorage.getItem(FALLBACK_TOKEN_KEY);
  } catch {
    return null;
  }
}

function storeCrossOriginSessionToken(token: string | null): void {
  if (!token) return;
  try {
    window.localStorage.setItem(FALLBACK_TOKEN_KEY, token);
  } catch {
    // ignore storage errors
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

  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...headers,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });

  const returnedToken = res.headers.get(SESSION_HEADER);
  if (returnedToken) {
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

  if (typeof data.wsToken === 'string' && data.wsToken.length > 0) {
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

let sessionBootstrapPromise: Promise<GuestProfile> | null = null;
let sessionReady = false;

export function fetchSession(): Promise<GuestProfile> {
  if (!sessionBootstrapPromise) {
    sessionBootstrapPromise = requestJson<GuestProfile>('/api/session')
      .then((profile) => {
        sessionReady = true;
        return profile;
      })
      .catch((err) => {
        sessionBootstrapPromise = null;
        throw err;
      });
  }
  return sessionBootstrapPromise;
}

/** Ensures a single guest session cookie/token exists before parallel room fetches fire (fixes invite-link dual-session race!) */
export async function ensureSession(): Promise<void> {
  if (sessionReady) return;
  try {
    await fetchSession();
  } catch {
    // Allow subsequent request to surface network error naturally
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

export function createRoom(
  mode: RoomMode,
  name?: string,
  rulesetId?: RulesetId,
  extra?: { seed?: string; botSpeed?: BotSpeedMode; partyModifiers?: PartyModifiers },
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
      }),
    }),
  );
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
  input: { botSpeed?: BotSpeedMode; partyModifiers?: PartyModifiers },
): Promise<ClientRoomState> {
  return requestJson<ClientRoomState>(`/api/rooms/${encodeURIComponent(code)}/settings`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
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

export function fetchRoom(code: string): Promise<ClientRoomState> {
  return ensureSession().then(() =>
    requestJson<ClientRoomState>(`/api/rooms/${encodeURIComponent(code)}`),
  );
}

export function joinRoom(
  code: string,
  options?: { seat?: SeatIndex; name?: string },
): Promise<ClientRoomState> {
  return requestJson<ClientRoomState>(`/api/rooms/${encodeURIComponent(code)}/join`, {
    method: 'POST',
    body: JSON.stringify(options ?? {}),
  });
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
