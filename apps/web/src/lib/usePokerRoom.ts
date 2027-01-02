import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AmbientPresetId,
  RoomMusicState,
  RoomWatchState,
  VoiceParticipant,
  WhiteboardStroke,
} from '@mahjongnow/engine';
import {
  ensureSession,
  getApiBaseUrl,
  getCrossOriginSessionToken,
} from './api';
import type {
  ChaosEventKind,
  IncomingMusicSignal,
  IncomingVoiceSignal,
  RoomMediaHandlers,
} from './useRoomSocket';
import type { PokerAction, PokerSeatIndex, PokerTableState } from './pokerEngine';

export type PokerConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface PokerSeatMeta {
  seat: PokerSeatIndex;
  guestId: string | null;
  name: string;
  isBot: boolean;
  connected: boolean;
}

export interface ClientPokerRoomState {
  code: string;
  roomCode?: string;
  viewerGuestId: string;
  viewerName: string;
  viewerSeat: PokerSeatIndex | null;
  highRoller: boolean;
  humanCount: number;
  seats: PokerSeatMeta[];
  table: PokerTableState;
  turnDeadlineAt?: number | null;
  turnDurationMs?: number;
  music: RoomMusicState;
  watch: RoomWatchState;
  voiceParticipants: VoiceParticipant[];
  whiteboardStrokes: WhiteboardStroke[];
}

export interface PokerChaosEvent {
  id: number;
  fromGuestId: string;
  fromName: string;
  fromSeat: PokerSeatIndex | null;
  targetSeat: PokerSeatIndex | null;
  kind: ChaosEventKind;
  timestamp: number;
}

export interface PokerChatMessage {
  id: number;
  senderName: string;
  senderSeat: PokerSeatIndex | null;
  isBot: boolean;
  text: string;
  timestamp: number;
}

export interface PokerRoomApiResponse {
  code: string;
  room: ClientPokerRoomState;
  wsToken: string;
}

const SESSION_HEADER = 'x-mahjongnow-session';

function buildPokerWsUrl(roomCode: string, wsToken?: string | null): string {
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
  const params = new URLSearchParams({ room: roomCode.toUpperCase() });
  const token = wsToken || getCrossOriginSessionToken();
  if (token) {
    params.set('wsToken', token);
  }
  return `${wsOrigin}/ws/poker?${params.toString()}`;
}

async function pokerRequestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const token = getCrossOriginSessionToken();
  if (token) {
    headers[SESSION_HEADER] = token;
  }
  const base = getApiBaseUrl();
  const url = base ? `${base}${path}` : path;
  let res: Response;
  try {
    res = await fetch(url, {
      credentials: 'include',
      ...init,
      headers: {
        ...headers,
        ...(init?.headers as Record<string, string> | undefined),
      },
    });
  } catch {
    throw new Error('BACKEND_UNAVAILABLE: Unable to reach the multiplayer poker server.');
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error('BACKEND_UNAVAILABLE: Multiplayer poker API is not hosted on this domain.');
    }
  }
  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : `Poker room request failed (${res.status})`,
    );
  }
  return data as T;
}

function normalizePokerRoomResponse(
  raw: Record<string, unknown>,
  fallbackCode?: string,
): PokerRoomApiResponse {
  const room = (raw.room ?? raw.state ?? raw) as ClientPokerRoomState;
  const code = String(
    raw.code ?? room.code ?? room.roomCode ?? fallbackCode ?? '',
  ).toUpperCase();
  const wsToken =
    typeof raw.wsToken === 'string' && raw.wsToken.length > 0
      ? raw.wsToken
      : getCrossOriginSessionToken() ?? '';
  return {
    code,
    room: {
      ...room,
      code,
      roomCode: code,
      music: room.music ?? {
        source: 'none',
        url: '',
        title: '',
        isPlaying: false,
        positionSec: 0,
        startedAt: Date.now(),
        updatedBy: '',
        version: 1,
      },
      watch: room.watch ?? {
        source: 'none',
        url: '',
        title: '',
        isPlaying: false,
        positionSec: 0,
        startedAt: Date.now(),
        updatedBy: '',
        version: 1,
      },
      voiceParticipants: Array.isArray(room.voiceParticipants) ? room.voiceParticipants : [],
      whiteboardStrokes: Array.isArray(room.whiteboardStrokes) ? room.whiteboardStrokes : [],
      seats: Array.isArray(room.seats) ? room.seats : [],
    },
    wsToken,
  };
}

export interface PublicPokerRoomSummary {
  code: string;
  highRoller: boolean;
  smallBlind: number;
  bigBlind: number;
  handNumber: number;
  pot: number;
  street: string;
  humanCount: number;
  botCount: number;
  maxSeats: number;
  spectatorCount: number;
  viewerInRoom: boolean;
  canTakeBotSeat: boolean;
  seats: Array<{ seat: number; name: string; isBot: boolean; connected: boolean }>;
}

export async function fetchLivePokerRooms(): Promise<{ rooms: PublicPokerRoomSummary[] }> {
  const raw = await pokerRequestJson<{ rooms?: PublicPokerRoomSummary[] }>('/api/poker/rooms/public', {
    method: 'GET',
  });
  return { rooms: Array.isArray(raw.rooms) ? raw.rooms : [] };
}

export async function createPokerRoom(
  name: string,
  highRoller: boolean,
): Promise<PokerRoomApiResponse> {
  await ensureSession();
  const raw = await pokerRequestJson<Record<string, unknown>>('/api/poker/rooms', {
    method: 'POST',
    body: JSON.stringify({ name: name.trim() || 'Player', highRoller }),
  });
  return normalizePokerRoomResponse(raw);
}

export async function joinPokerRoom(
  code: string,
  name: string,
): Promise<PokerRoomApiResponse> {
  await ensureSession();
  const upper = code.trim().toUpperCase();
  const raw = await pokerRequestJson<Record<string, unknown>>(
    `/api/poker/rooms/${encodeURIComponent(upper)}/join`,
    {
      method: 'POST',
      body: JSON.stringify({ name: name.trim() || 'Player' }),
    },
  );
  return normalizePokerRoomResponse(raw, upper);
}

export interface UsePokerRoomOptions {
  roomCode: string | null;
  playerName: string;
  onChaosEvent?: (event: PokerChaosEvent) => void;
}

export function usePokerRoom({ roomCode, playerName, onChaosEvent }: UsePokerRoomOptions) {
  const [room, setRoom] = useState<ClientPokerRoomState | null>(null);
  const [connectionState, setConnectionState] = useState<PokerConnectionState>(
    roomCode ? 'connecting' : 'disconnected',
  );
  const [error, setError] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<PokerChatMessage[]>([]);
  const [musicError, setMusicError] = useState<string | null>(null);
  const [watchError, setWatchError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const wsTokenRef = useRef<string | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mediaHandlersRef = useRef<RoomMediaHandlers>({});
  const onChaosEventRef = useRef(onChaosEvent);
  onChaosEventRef.current = onChaosEvent;
  const playerNameRef = useRef(playerName);
  playerNameRef.current = playerName;

  const pendingWbStrokesRef = useRef<WhiteboardStroke[]>([]);
  const pendingWbClearRef = useRef<boolean>(false);
  const viewerMetaRef = useRef<{ guestId: string; name: string }>({
    guestId: 'local',
    name: playerName || 'You',
  });

  useEffect(() => {
    if (room) {
      viewerMetaRef.current = {
        guestId: room.viewerGuestId,
        name: room.viewerName || playerNameRef.current || 'You',
      };
    }
  }, [room]);

  const mergeIncomingRoom = useCallback((fresh: ClientPokerRoomState): ClientPokerRoomState => {
    const serverStrokes = Array.isArray(fresh.whiteboardStrokes) ? fresh.whiteboardStrokes : [];
    if (pendingWbClearRef.current) {
      if (serverStrokes.length === 0) {
        pendingWbClearRef.current = false;
      } else {
        return { ...fresh, whiteboardStrokes: [...pendingWbStrokesRef.current] };
      }
    }
    if (pendingWbStrokesRef.current.length === 0) return fresh;
    const serverIds = new Set(serverStrokes.map((s) => s.id));
    pendingWbStrokesRef.current = pendingWbStrokesRef.current.filter((s) => !serverIds.has(s.id));
    if (pendingWbStrokesRef.current.length === 0) return fresh;
    return {
      ...fresh,
      whiteboardStrokes: [...serverStrokes, ...pendingWbStrokesRef.current].slice(-350),
    };
  }, []);

  useEffect(() => {
    pendingWbStrokesRef.current = [];
    pendingWbClearRef.current = false;
    setError(null);
    setMusicError(null);
    setWatchError(null);

    if (!roomCode) {
      setRoom(null);
      setConnectionState('disconnected');
      return;
    }

    const upperCode = roomCode.toUpperCase();
    let cancelled = false;
    let attempt = 0;
    let connectSeq = 0;
    let heartbeatInterval: ReturnType<typeof setInterval> | null = null;
    let pongTimeout: ReturnType<typeof setTimeout> | null = null;

    const clearHeartbeat = () => {
      if (heartbeatInterval) {
        clearInterval(heartbeatInterval);
        heartbeatInterval = null;
      }
      if (pongTimeout) {
        clearTimeout(pongTimeout);
        pongTimeout = null;
      }
    };

    const closeActiveSocket = () => {
      clearHeartbeat();
      if (wsRef.current) {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
    };

    const cleanupSocket = () => {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      closeActiveSocket();
    };

    const connectSocket = () => {
      if (cancelled) return;
      connectSeq += 1;
      const mySeq = connectSeq;
      closeActiveSocket();
      const url = buildPokerWsUrl(upperCode, wsTokenRef.current);
      const ws = new WebSocket(url);
      wsRef.current = ws;

      const scheduleReconnect = () => {
        if (cancelled || wsRef.current !== ws) return;
        cleanupSocket();
        setConnectionState('reconnecting');
        attempt += 1;
        const delay = Math.min(4000, 450 * Math.pow(1.6, attempt)) + Math.round(Math.random() * 220);
        retryTimerRef.current = setTimeout(connectSocket, delay);
      };

      ws.onopen = () => {
        if (cancelled || mySeq !== connectSeq || wsRef.current !== ws) {
          try {
            ws.close();
          } catch {
            // ignore
          }
          return;
        }
        attempt = 0;
        setConnectionState('connected');
        heartbeatInterval = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          try {
            ws.send(JSON.stringify({ type: 'ping' }));
            if (pongTimeout) clearTimeout(pongTimeout);
            pongTimeout = setTimeout(scheduleReconnect, 8500);
          } catch {
            scheduleReconnect();
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        if (cancelled || wsRef.current !== ws) return;
        try {
          const msg = JSON.parse(event.data as string) as Record<string, unknown>;
          const type = String(msg.type ?? '');

          if (type === 'pong') {
            if (pongTimeout) {
              clearTimeout(pongTimeout);
              pongTimeout = null;
            }
            return;
          }

          if (type === 'poker_state' || type === 'room_state') {
            const rawState = (msg.state ?? msg.room) as Record<string, unknown> | undefined;
            if (rawState) {
              const normalized = normalizePokerRoomResponse({ room: rawState }, upperCode).room;
              setRoom(mergeIncomingRoom(normalized));
              setError(null);
              setConnectionState('connected');
            }
            return;
          }

          if (type === 'action_error' || type === 'error') {
            const rawState = (msg.state ?? msg.room) as Record<string, unknown> | undefined;
            if (rawState) {
              const normalized = normalizePokerRoomResponse({ room: rawState }, upperCode).room;
              setRoom(mergeIncomingRoom(normalized));
            }
            if (typeof msg.error === 'string') setError(msg.error);
            return;
          }

          if (type === 'music_error' && typeof msg.error === 'string') {
            setMusicError(msg.error);
            mediaHandlersRef.current.onMusicError?.(msg.error);
            return;
          }
          if (type === 'watch_error' && typeof msg.error === 'string') {
            setWatchError(msg.error);
            mediaHandlersRef.current.onWatchError?.(msg.error);
            return;
          }
          if (type === 'voice_error' && typeof msg.error === 'string') {
            mediaHandlersRef.current.onVoiceError?.(msg.error);
            return;
          }
          if (type === 'voice_signal' && typeof msg.fromGuestId === 'string' && msg.signal) {
            mediaHandlersRef.current.onVoiceSignal?.({
              fromGuestId: msg.fromGuestId,
              fromName: typeof msg.fromName === 'string' ? msg.fromName : 'Guest',
              signal: msg.signal as IncomingVoiceSignal['signal'],
            });
            return;
          }
          if (type === 'voice_audio' && typeof msg.fromGuestId === 'string' && typeof msg.data === 'string') {
            mediaHandlersRef.current.onVoiceAudio?.({
              fromGuestId: msg.fromGuestId,
              data: msg.data,
              sr: typeof msg.sr === 'number' ? msg.sr : 16000,
            });
            return;
          }
          if (type === 'voice_peer_left' && typeof msg.guestId === 'string') {
            mediaHandlersRef.current.onVoicePeerLeft?.(msg.guestId);
            return;
          }
          if (type === 'music_signal' && typeof msg.fromGuestId === 'string' && msg.signal) {
            mediaHandlersRef.current.onMusicSignal?.({
              fromGuestId: msg.fromGuestId,
              fromName: typeof msg.fromName === 'string' ? msg.fromName : 'Guest',
              signal: msg.signal as IncomingMusicSignal['signal'],
            });
            return;
          }
          if (type === 'watch_signal' && typeof msg.fromGuestId === 'string' && msg.signal) {
            mediaHandlersRef.current.onWatchSignal?.({
              fromGuestId: msg.fromGuestId,
              fromName: typeof msg.fromName === 'string' ? msg.fromName : 'Guest',
              signal: msg.signal as IncomingMusicSignal['signal'],
            });
            return;
          }
          if (type === 'whiteboard_stroke' && msg.stroke) {
            const incomingStroke = msg.stroke as WhiteboardStroke;
            pendingWbStrokesRef.current = pendingWbStrokesRef.current.filter(
              (s) => s.id !== incomingStroke.id,
            );
            setRoom((prev) => {
              if (!prev) return prev;
              const existing = prev.whiteboardStrokes ?? [];
              if (existing.some((s) => s.id === incomingStroke.id)) return prev;
              return {
                ...prev,
                whiteboardStrokes: [...existing.slice(-349), incomingStroke],
              };
            });
            mediaHandlersRef.current.onWhiteboardStroke?.(incomingStroke);
            return;
          }
          if (type === 'whiteboard_clear') {
            pendingWbStrokesRef.current = [];
            pendingWbClearRef.current = false;
            setRoom((prev) => (prev ? { ...prev, whiteboardStrokes: [] } : prev));
            mediaHandlersRef.current.onWhiteboardClear?.(
              typeof msg.byName === 'string' ? msg.byName : 'Someone',
            );
            return;
          }
          if (type === 'chat_message' && typeof msg.text === 'string') {
            const incoming: PokerChatMessage = {
              id: typeof msg.id === 'number' ? msg.id : Date.now(),
              senderName: typeof msg.senderName === 'string' ? msg.senderName : 'Player',
              senderSeat: typeof msg.senderSeat === 'number' ? (msg.senderSeat as PokerSeatIndex) : null,
              isBot: Boolean(msg.isBot),
              text: msg.text,
              timestamp: typeof msg.timestamp === 'number' ? msg.timestamp : Date.now(),
            };
            setChatMessages((prev) => [...prev.slice(-59), incoming]);
            return;
          }
          if (type === 'chaos_event') {
            const inner =
              msg.event && typeof msg.event === 'object'
                ? (msg.event as Record<string, unknown>)
                : msg;
            const kind = typeof inner.kind === 'string' ? inner.kind : null;
            if (kind) {
              const targetSeatRaw =
                typeof inner.targetSeat === 'number'
                  ? inner.targetSeat
                  : typeof msg.targetSeat === 'number'
                    ? msg.targetSeat
                    : null;
              const ev: PokerChaosEvent = {
                id: typeof msg.id === 'number' ? msg.id : Date.now(),
                fromGuestId: typeof msg.fromGuestId === 'string' ? msg.fromGuestId : '',
                fromName: typeof msg.fromName === 'string' ? msg.fromName : 'Player',
                fromSeat: typeof msg.fromSeat === 'number' ? (msg.fromSeat as PokerSeatIndex) : null,
                targetSeat: targetSeatRaw !== null ? (targetSeatRaw as PokerSeatIndex) : null,
                kind: kind as ChaosEventKind,
                timestamp: Date.now(),
              };
              onChaosEventRef.current?.(ev);
            }
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = (ev) => {
        if (cancelled || wsRef.current !== ws) return;
        clearHeartbeat();
        wsRef.current = null;
        if (ev.code === 1008) {
          setConnectionState('disconnected');
          setError(ev.reason || 'Poker room closed or not found.');
          return;
        }
        scheduleReconnect();
      };

      ws.onerror = () => {
        // close handler triggers reconnect
      };
    };

    setConnectionState('connecting');
    void joinPokerRoom(upperCode, playerNameRef.current || 'Player')
      .then((res) => {
        if (cancelled) return;
        wsTokenRef.current = res.wsToken;
        setRoom(mergeIncomingRoom(res.room));
        setError(null);
        connectSocket();
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to join poker room.');
        setConnectionState('disconnected');
      });

    const handleOnline = () => {
      if (cancelled) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        attempt = 0;
        connectSocket();
      }
    };
    window.addEventListener('online', handleOnline);

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      cleanupSocket();
    };
  }, [roomCode, mergeIncomingRoom]);

  const sendRaw = useCallback((payload: Record<string, unknown>): boolean => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(payload));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }, []);

  const sendAction = useCallback(
    async (action: PokerAction) => {
      if (!roomCode) return;
      setError(null);
      if (sendRaw({ type: 'poker_action', action })) return;
      try {
        const raw = await pokerRequestJson<Record<string, unknown>>(
          `/api/poker/rooms/${encodeURIComponent(roomCode.toUpperCase())}/action`,
          { method: 'POST', body: JSON.stringify({ action }) },
        );
        setRoom(mergeIncomingRoom(normalizePokerRoomResponse(raw, roomCode).room));
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to send poker action.');
      }
    },
    [roomCode, sendRaw, mergeIncomingRoom],
  );

  const sendNextHand = useCallback(async () => {
    if (!roomCode) return;
    setError(null);
    if (sendRaw({ type: 'poker_next_hand' })) return;
    try {
      const raw = await pokerRequestJson<Record<string, unknown>>(
        `/api/poker/rooms/${encodeURIComponent(roomCode.toUpperCase())}/next-hand`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      setRoom(mergeIncomingRoom(normalizePokerRoomResponse(raw, roomCode).room));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to deal next hand.');
    }
  }, [roomCode, sendRaw, mergeIncomingRoom]);

  const sendRebuy = useCallback(async () => {
    if (!roomCode) return;
    setError(null);
    if (sendRaw({ type: 'poker_rebuy' })) return;
    try {
      const raw = await pokerRequestJson<Record<string, unknown>>(
        `/api/poker/rooms/${encodeURIComponent(roomCode.toUpperCase())}/rebuy`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      setRoom(mergeIncomingRoom(normalizePokerRoomResponse(raw, roomCode).room));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to rebuy.');
    }
  }, [roomCode, sendRaw, mergeIncomingRoom]);

  const sendToggleStakes = useCallback(async () => {
    if (!roomCode) return;
    setError(null);
    if (sendRaw({ type: 'poker_toggle_stakes' })) return;
    try {
      const raw = await pokerRequestJson<Record<string, unknown>>(
        `/api/poker/rooms/${encodeURIComponent(roomCode.toUpperCase())}/stakes`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      setRoom(mergeIncomingRoom(normalizePokerRoomResponse(raw, roomCode).room));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to switch stakes.');
    }
  }, [roomCode, sendRaw, mergeIncomingRoom]);

  const sendUpdateConfig = useCallback(
    async (cfg: { startingChips: number; smallBlind: number; bigBlind: number; seatCount: number }) => {
      if (!roomCode) return;
      setError(null);
      try {
        const raw = await pokerRequestJson<Record<string, unknown>>(
          `/api/poker/rooms/${encodeURIComponent(roomCode.toUpperCase())}/config`,
          { method: 'POST', body: JSON.stringify(cfg) },
        );
        setRoom(mergeIncomingRoom(normalizePokerRoomResponse(raw, roomCode).room));
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to update room rules.');
      }
    },
    [roomCode, mergeIncomingRoom],
  );

  const sendBombPot = useCallback(async () => {
    if (!roomCode) return;
    setError(null);
    try {
      const raw = await pokerRequestJson<Record<string, unknown>>(
        `/api/poker/rooms/${encodeURIComponent(roomCode.toUpperCase())}/bomb-pot`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      setRoom(mergeIncomingRoom(normalizePokerRoomResponse(raw, roomCode).room));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to start Bomb Pot.');
    }
  }, [roomCode, mergeIncomingRoom]);

  const sendWhiteboardStroke = useCallback(
    (stroke: Omit<WhiteboardStroke, 'guestId' | 'name'>) => {
      const fullStroke: WhiteboardStroke = {
        ...stroke,
        guestId: viewerMetaRef.current.guestId,
        name: viewerMetaRef.current.name,
      };
      pendingWbStrokesRef.current = [
        ...pendingWbStrokesRef.current.filter((s) => s.id !== fullStroke.id).slice(-349),
        fullStroke,
      ];
      setRoom((prev) => {
        if (!prev) return prev;
        const existing = prev.whiteboardStrokes ?? [];
        if (existing.some((s) => s.id === fullStroke.id)) return prev;
        return {
          ...prev,
          whiteboardStrokes: [...existing.slice(-349), fullStroke],
        };
      });
      sendRaw({ type: 'whiteboard_stroke', stroke });
      return true;
    },
    [sendRaw],
  );

  const sendWhiteboardClear = useCallback(() => {
    pendingWbStrokesRef.current = [];
    pendingWbClearRef.current = true;
    setRoom((prev) => (prev ? { ...prev, whiteboardStrokes: [] } : prev));
    sendRaw({ type: 'whiteboard_clear' });
    return true;
  }, [sendRaw]);

  const sendChaosEvent = useCallback(
    (event: { kind: ChaosEventKind; targetSeat: PokerSeatIndex | null }) =>
      sendRaw({
        type: 'chaos_send',
        chaosKind: event.kind,
        targetSeat: event.targetSeat,
      }),
    [sendRaw],
  );

  const sendChat = useCallback(
    (text: string) => {
      const clean = text.trim().slice(0, 200);
      if (!clean) return false;
      return sendRaw({ type: 'chat_send', text: clean });
    },
    [sendRaw],
  );

  // Full RoomMediaDock-compatible media callbacks
  const sendMusicSet = useCallback(
    (input: { url?: string; presetId?: AmbientPresetId; title?: string; source?: 'tab_stream' }) => {
      setMusicError(null);
      return sendRaw({ type: 'music_set', ...input });
    },
    [sendRaw],
  );
  const sendMusicControl = useCallback(
    (command: 'play' | 'pause' | 'seek' | 'stop', positionSec?: number) => {
      setMusicError(null);
      return sendRaw({ type: 'music_control', command, positionSec });
    },
    [sendRaw],
  );
  const sendMusicStreamRequest = useCallback(
    () => sendRaw({ type: 'music_stream_request' }),
    [sendRaw],
  );
  const sendMusicSignal = useCallback(
    (toGuestId: string, signal: IncomingMusicSignal['signal']) =>
      sendRaw({ type: 'music_signal', toGuestId, signal }),
    [sendRaw],
  );

  const sendWatchSet = useCallback(
    (input: { url?: string; source?: 'screen_share'; title?: string }) => {
      setWatchError(null);
      return sendRaw({ type: 'watch_set', ...input });
    },
    [sendRaw],
  );
  const sendWatchControl = useCallback(
    (command: 'play' | 'pause' | 'seek' | 'stop', positionSec?: number) => {
      setWatchError(null);
      return sendRaw({ type: 'watch_control', command, positionSec });
    },
    [sendRaw],
  );
  const sendWatchStreamRequest = useCallback(
    () => sendRaw({ type: 'watch_stream_request' }),
    [sendRaw],
  );
  const sendWatchSignal = useCallback(
    (toGuestId: string, signal: IncomingMusicSignal['signal']) =>
      sendRaw({ type: 'watch_signal', toGuestId, signal }),
    [sendRaw],
  );

  const sendVoiceJoin = useCallback(
    (muted: boolean) => sendRaw({ type: 'voice_join', muted }),
    [sendRaw],
  );
  const sendVoiceLeave = useCallback(() => sendRaw({ type: 'voice_leave' }), [sendRaw]);
  const sendVoiceMute = useCallback(
    (muted: boolean) => sendRaw({ type: 'voice_mute', muted }),
    [sendRaw],
  );
  const sendVoiceSignal = useCallback(
    (toGuestId: string, signal: IncomingVoiceSignal['signal']) =>
      sendRaw({ type: 'voice_signal', toGuestId, signal }),
    [sendRaw],
  );
  const sendVoiceAudio = useCallback(
    (data: string, sr = 16000) => sendRaw({ type: 'voice_audio', data, sr }),
    [sendRaw],
  );

  const setMediaHandlers = useCallback((handlers: Partial<RoomMediaHandlers>) => {
    mediaHandlersRef.current = { ...mediaHandlersRef.current, ...handlers };
  }, []);

  const clearMusicError = useCallback(() => setMusicError(null), []);
  const clearWatchError = useCallback(() => setWatchError(null), []);

  return {
    room,
    connectionState,
    error,
    sendAction,
    sendNextHand,
    sendRebuy,
    sendToggleStakes,
    sendUpdateConfig,
    sendBombPot,
    sendWhiteboardStroke,
    sendWhiteboardClear,
    sendChaosEvent,
    chatMessages,
    sendChat,
    sendMusicSet,
    sendMusicControl,
    sendMusicStreamRequest,
    sendMusicSignal,
    sendWatchSet,
    sendWatchControl,
    sendWatchStreamRequest,
    sendWatchSignal,
    sendVoiceJoin,
    sendVoiceLeave,
    sendVoiceMute,
    sendVoiceSignal,
    sendVoiceAudio,
    setMediaHandlers,
    musicError,
    clearMusicError,
    watchError,
    clearWatchError,
  };
}
