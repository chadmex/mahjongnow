import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AmbientPresetId,
  BotSpeedMode,
  ClientRoomState,
  DiceMaterialId,
  DiceRollEvent,
  DiceThrowStyle,
  OramaSkillLevel,
  PlayerAction,
  SeatActivityKind,
  SeatIndex,
  SeatPresence,
  TileKind,
  TurnTimerPreset,
  VrAvatarStyle,
  VrEmoteKind,
  WhiteboardStroke,
} from '@mahjongnow/engine';
import {
  ApiError,
  buildWsUrl,
  clearWhiteboardHttp,
  extendTurnHttp,
  fetchRoom,
  sendRoomChatHttp,
  sendRoomReactionHttp,
  sendWhiteboardStrokeHttp,
  submitRoomActionHttp,
  throwDiceHttp,
} from './api';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface IncomingVoiceSignal {
  fromGuestId: string;
  fromName: string;
  signal: {
    kind: 'offer' | 'answer' | 'ice' | 'nudge';
    sdp?: RTCSessionDescriptionInit;
    candidate?: RTCIceCandidateInit;
  };
}

export interface IncomingMusicSignal {
  fromGuestId: string;
  fromName: string;
  signal: {
    kind: 'request_stream' | 'offer' | 'answer' | 'ice';
    sdp?: RTCSessionDescriptionInit;
    candidate?: RTCIceCandidateInit;
  };
}

export interface IncomingTableReaction {
  id: number;
  guestId: string;
  seat: number | null;
  name: string;
  emoji: string;
  label: string;
}

export type ChaosEventKind =
  | 'slap'
  | 'tile_bonk'
  | 'slipper'
  | 'pie'
  | 'tomato'
  | 'coffee'
  | 'boba'
  | 'duck'
  | 'plunger'
  | 'cash'
  | 'chicken'
  | 'firecracker'
  | 'incense'
  | 'ricochet_duck'
  | 'chair_spin'
  | 'peek_caught'
  | 'dice_roll'
  | 'light_switch'
  | 'fan_crank'
  | 'table_slam'
  | 'table_flip'
  | 'parry'
  | 'stinger'
  | 'pop_gun'
  | 'scold_rant'
  | 'chair_throw'
  | 'bottle_smash'
  | 'rude_finger'
  | 'blue_shell'
  | 'lightning_shrink'
  | 'blooper_ink'
  | 'rainbow_star'
  | 'banana_slip'
  | 'golden_cat'
  | 'hot_bomb_toss'
  | 'hot_bomb_boom'
  | 'roulette_click'
  | 'roulette_boom'
  | 'bluff_call'
  | 'throw_out_window';

export interface IncomingChaosEvent {
  id: number;
  fromGuestId: string;
  fromName: string;
  fromSeat: SeatIndex | null;
  targetSeat: SeatIndex | null;
  kind: ChaosEventKind;
  tileKind: TileKind | null;
  stingerId?: string | null;
  comboCount?: number;
  rantText?: string | null;
  originPos?: [number, number, number] | null;
  timestamp: number;
}

export interface IncomingVoiceAudio {
  fromGuestId: string;
  data: string;
  sr: number;
}

export interface RoomMediaHandlers {
  onVoiceSignal?: (msg: IncomingVoiceSignal) => void;
  onVoiceAudio?: (msg: IncomingVoiceAudio) => void;
  onVoicePeerLeft?: (guestId: string) => void;
  onVoiceError?: (error: string) => void;
  onMusicSignal?: (msg: IncomingMusicSignal) => void;
  onMusicError?: (error: string) => void;
  onWatchSignal?: (msg: IncomingMusicSignal) => void;
  onWatchError?: (error: string) => void;
  onTableReaction?: (reaction: IncomingTableReaction) => void;
  onChaosEvent?: (event: IncomingChaosEvent) => void;
  onSeatPresence?: (presence: SeatPresence) => void;
  onWhiteboardStroke?: (stroke: WhiteboardStroke) => void;
  onWhiteboardClear?: (byName: string) => void;
  onDiceRoll?: (roll: DiceRollEvent) => void;
}

function makeActionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `act_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function useRoomConnection(roomCode: string | null, initialRoom?: ClientRoomState | null) {
  const initialMatches = Boolean(
    roomCode && initialRoom && initialRoom.roomCode.toUpperCase() === roomCode.toUpperCase(),
  );
  const [roomState, setRoomStateRaw] = useState<ClientRoomState | null>(() =>
    initialMatches ? initialRoom! : null,
  );
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [loadError, setLoadError] = useState<{ message: string; reason?: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [musicError, setMusicError] = useState<string | null>(null);
  const [watchError, setWatchError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const versionRef = useRef<number | undefined>(initialMatches ? initialRoom?.hand?.version : undefined);
  const hydratedRoomCodeRef = useRef<string | null>(initialMatches ? roomCode!.toUpperCase() : null);
  const initialRoomRef = useRef<ClientRoomState | null | undefined>(initialRoom);
  initialRoomRef.current = initialRoom;
  const mediaHandlersRef = useRef<RoomMediaHandlers>({});
  const terminalErrorRef = useRef<boolean>(false);
  const reconnectNowRef = useRef<(() => void) | null>(null);
  const lastStateVersionSeqRef = useRef<number>(0);

  const setRoomState: React.Dispatch<React.SetStateAction<ClientRoomState | null>> = useCallback(
    (action) => {
      setRoomStateRaw((prev) => {
        const next = typeof action === 'function' ? action(prev) : action;
        hydratedRoomCodeRef.current = next ? next.roomCode.toUpperCase() : null;
        const nextVer = next?.hand?.version;
        if (nextVer !== versionRef.current) {
          versionRef.current = nextVer;
          lastStateVersionSeqRef.current += 1;
        }
        return next;
      });
    },
    [],
  );
  /** Optimistic local whiteboard strokes kept alive across bot-turn room_state snapshots & WS hiccups! */
  const pendingWbStrokesRef = useRef<WhiteboardStroke[]>([]);
  const pendingWbClearRef = useRef<boolean>(false);
  const viewerMetaRef = useRef<{ guestId: string; name: string }>({
    guestId: 'local',
    name: 'You',
  });

  useEffect(() => {
    versionRef.current = roomState?.hand?.version;
    if (roomState) {
      viewerMetaRef.current = {
        guestId: roomState.viewerGuestId,
        name: roomState.viewerName,
      };
    }
  }, [roomState]);

  const mergeIncomingRoomState = useCallback(
    (fresh: ClientRoomState, prev?: ClientRoomState | null): ClientRoomState => {
      // Preserve identical hand reference across non-hand room_state broadcasts (chat, voice, music,
      // raids, avatar drip, etc.) so Three.js doesn't tear down & rebuild ~200 meshes mid-slap!
      let normalized = fresh;
      if (
        prev?.hand &&
        fresh.hand &&
        prev.roomCode === fresh.roomCode &&
        prev.viewerGuestId === fresh.viewerGuestId &&
        prev.viewerSeat === fresh.viewerSeat &&
        prev.hand.version === fresh.hand.version &&
        prev.hand.handNumber === fresh.hand.handNumber &&
        prev.hand.phase === fresh.hand.phase &&
        prev.hand.legalActions.length === fresh.hand.legalActions.length &&
        prev.hand.pendingClaim?.canViewerAct === fresh.hand.pendingClaim?.canViewerAct &&
        prev.hand.pendingClaim?.viewerSubmitted === fresh.hand.pendingClaim?.viewerSubmitted &&
        prev.hand.pendingClaim?.deadlineAt === fresh.hand.pendingClaim?.deadlineAt &&
        prev.hand.turnDeadlineAt === fresh.hand.turnDeadlineAt &&
        prev.hand.turnDurationMs === fresh.hand.turnDurationMs &&
        prev.hand.diceRoll?.id === fresh.hand.diceRoll?.id &&
        prev.hand.jokerTileKind === fresh.hand.jokerTileKind &&
        prev.hand.result?.type === fresh.hand.result?.type
      ) {
        normalized = { ...fresh, hand: prev.hand };
      }

      const serverStrokes = Array.isArray(normalized.whiteboardStrokes)
        ? normalized.whiteboardStrokes
        : [];
      if (pendingWbClearRef.current) {
        if (serverStrokes.length === 0) {
          pendingWbClearRef.current = false;
        } else {
          return { ...normalized, whiteboardStrokes: [...pendingWbStrokesRef.current] };
        }
      }
      if (pendingWbStrokesRef.current.length === 0) {
        return normalized;
      }
      const serverIds = new Set(serverStrokes.map((s) => s.id));
      pendingWbStrokesRef.current = pendingWbStrokesRef.current.filter((s) => !serverIds.has(s.id));
      if (pendingWbStrokesRef.current.length === 0) {
        return normalized;
      }
      return {
        ...normalized,
        whiteboardStrokes: [...serverStrokes, ...pendingWbStrokesRef.current].slice(-350),
      };
    },
    [],
  );

  useEffect(() => {
    pendingWbStrokesRef.current = [];
    pendingWbClearRef.current = false;
    terminalErrorRef.current = false;
    setActionError(null);
    setMusicError(null);
    setWatchError(null);
    if (!roomCode) {
      setRoomState(null);
      setLoadError(null);
      reconnectNowRef.current = null;
      return;
    }

    let cancelled = false;
    let attempt = 0;
    let connectSeq = 0;
    let connectStartedAt = 0;
    let hiddenAt: number | null = null;
    let heartbeatInterval: ReturnType<typeof setInterval> | null = null;
    let snapshotTimeout: ReturnType<typeof setTimeout> | null = null;
    let pongTimeout: ReturnType<typeof setTimeout> | null = null;

    const clearHeartbeat = () => {
      if (snapshotTimeout) {
        clearTimeout(snapshotTimeout);
        snapshotTimeout = null;
      }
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
      if (cancelled || terminalErrorRef.current) return;
      connectSeq += 1;
      const mySeq = connectSeq;
      connectStartedAt = Date.now();
      closeActiveSocket();
      const url = buildWsUrl(roomCode);

      const ws = new WebSocket(url);
      wsRef.current = ws;

      // A stalled TCP close can take minutes. Retire the old handlers immediately with backoff.
      const recover = (immediate = false) => {
        if (cancelled || terminalErrorRef.current || wsRef.current !== ws) return;
        cleanupSocket();
        if (document.visibilityState === 'hidden') return;
        setConnectionState('reconnecting');
        if (immediate) {
          attempt = 0;
          connectSocket();
          return;
        }
        attempt += 1;
        const jitter = Math.round(Math.random() * 250);
        const delay = Math.min(4000, 400 * Math.pow(1.6, attempt)) + jitter;
        retryTimerRef.current = setTimeout(connectSocket, delay);
      };
      snapshotTimeout = setTimeout(() => recover(false), 12000);

      ws.onopen = () => {
        if (cancelled || mySeq !== connectSeq || wsRef.current !== ws) {
          try {
            ws.close();
          } catch {
            // ignore
          }
          return;
        }
        // The handshake alone does not mean the room or seat has been restored.

        // 20s keepalive heartbeat prevents Render proxy & mobile 4G NATs from silently killing idle sockets!
        heartbeatInterval = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          try {
            ws.send(JSON.stringify({ type: 'ping' }));
            if (pongTimeout) clearTimeout(pongTimeout);
            pongTimeout = setTimeout(() => recover(false), 8500);
          } catch {
            recover(false);
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        if (cancelled || wsRef.current !== ws) return;
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            state?: ClientRoomState | null;
            error?: string;
            reason?: string;
            fromGuestId?: string;
            fromName?: string;
            guestId?: string;
            seat?: number | null;
            name?: string;
            emoji?: string;
            label?: string;
            id?: number;
            fromSeat?: SeatIndex | null;
            targetSeat?: SeatIndex | null;
            kind?: ChaosEventKind;
            tileKind?: TileKind | null;
            stingerId?: string | null;
            comboCount?: number;
            rantText?: string | null;
            originPos?: [number, number, number] | null;
            timestamp?: number;
            signal?: IncomingVoiceSignal['signal'];
            data?: string;
            sr?: number;
            stroke?: WhiteboardStroke;
            byName?: string;
            presence?: SeatPresence;
            roll?: DiceRollEvent;
          };

          if (msg.type === 'pong') {
            if (pongTimeout) {
              clearTimeout(pongTimeout);
              pongTimeout = null;
            }
            return;
          }

          if (msg.type === 'room_state' && msg.state) {
            if (snapshotTimeout) {
              clearTimeout(snapshotTimeout);
              snapshotTimeout = null;
              attempt = 0;
              setConnectionState('connected');
            }
            const incoming = msg.state;
            setRoomState((prev) => mergeIncomingRoomState(incoming, prev));
            setLoadError(null);
          } else if (msg.type === 'action_error') {
            if (msg.state) {
              const incoming = msg.state;
              setRoomState((prev) => mergeIncomingRoomState(incoming, prev));
            }
            if (msg.error) setActionError(msg.error);
          } else if (msg.type === 'music_error' && msg.error) {
            setMusicError(msg.error);
            mediaHandlersRef.current.onMusicError?.(msg.error);
          } else if (msg.type === 'watch_error' && msg.error) {
            setWatchError(msg.error);
            mediaHandlersRef.current.onWatchError?.(msg.error);
          } else if (msg.type === 'voice_error' && msg.error) {
            mediaHandlersRef.current.onVoiceError?.(msg.error);
          } else if (msg.type === 'chat_error' && msg.error) {
            setActionError(msg.error);
          } else if (msg.type === 'voice_signal' && msg.fromGuestId && msg.signal) {
            mediaHandlersRef.current.onVoiceSignal?.({
              fromGuestId: msg.fromGuestId,
              fromName: msg.fromName ?? 'Guest',
              signal: msg.signal,
            });
          } else if (msg.type === 'voice_audio' && msg.fromGuestId && typeof msg.data === 'string') {
            mediaHandlersRef.current.onVoiceAudio?.({
              fromGuestId: msg.fromGuestId,
              data: msg.data,
              sr: typeof msg.sr === 'number' ? msg.sr : 16000,
            });
          } else if (msg.type === 'voice_peer_left' && msg.guestId) {
            mediaHandlersRef.current.onVoicePeerLeft?.(msg.guestId);
          } else if (msg.type === 'music_signal' && msg.fromGuestId && msg.signal) {
            mediaHandlersRef.current.onMusicSignal?.({
              fromGuestId: msg.fromGuestId,
              fromName: msg.fromName ?? 'Guest',
              signal: msg.signal as IncomingMusicSignal['signal'],
            });
          } else if (msg.type === 'watch_signal' && msg.fromGuestId && msg.signal) {
            mediaHandlersRef.current.onWatchSignal?.({
              fromGuestId: msg.fromGuestId,
              fromName: msg.fromName ?? 'Guest',
              signal: msg.signal as IncomingMusicSignal['signal'],
            });
          } else if (msg.type === 'table_reaction' && msg.guestId) {
            mediaHandlersRef.current.onTableReaction?.({
              id: msg.id ?? Date.now(),
              guestId: msg.guestId,
              seat: msg.seat ?? null,
              name: msg.name ?? 'Guest',
              emoji: msg.emoji ?? '',
              label: msg.label ?? '',
            });
          } else if (msg.type === 'chaos_event' && msg.kind) {
            mediaHandlersRef.current.onChaosEvent?.({
              id: msg.id ?? Date.now(),
              fromGuestId: msg.fromGuestId ?? '',
              fromName: msg.fromName ?? 'Player',
              fromSeat: msg.fromSeat ?? null,
              targetSeat: msg.targetSeat ?? null,
              kind: msg.kind,
              tileKind: msg.tileKind ?? null,
              stingerId: msg.stingerId ?? null,
              comboCount: typeof msg.comboCount === 'number' ? msg.comboCount : undefined,
              rantText: typeof msg.rantText === 'string' ? msg.rantText : null,
              originPos: Array.isArray(msg.originPos) && msg.originPos.length === 3 ? msg.originPos : null,
              // Stamp local receipt time so client/server clock skew never drops remote chaos events!
              timestamp: Date.now(),
            });
          } else if (msg.type === 'whiteboard_stroke' && msg.stroke) {
            const incomingStroke = msg.stroke as WhiteboardStroke;
            pendingWbStrokesRef.current = pendingWbStrokesRef.current.filter(
              (s) => s.id !== incomingStroke.id,
            );
            setRoomState((prev) => {
              if (!prev) return prev;
              const existing = prev.whiteboardStrokes ?? [];
              if (existing.some((s) => s.id === incomingStroke.id)) return prev;
              return {
                ...prev,
                whiteboardStrokes: [...existing.slice(-349), incomingStroke],
              };
            });
            mediaHandlersRef.current.onWhiteboardStroke?.(incomingStroke);
          } else if (msg.type === 'whiteboard_clear') {
            pendingWbStrokesRef.current = [];
            pendingWbClearRef.current = false;
            setRoomState((prev) => (prev ? { ...prev, whiteboardStrokes: [] } : prev));
            mediaHandlersRef.current.onWhiteboardClear?.(
              typeof msg.byName === 'string' ? msg.byName : 'Someone',
            );
          } else if (msg.type === 'dice_roll' && msg.roll) {
            const roll = msg.roll;
            setRoomState((prev) => (prev ? { ...prev, lastDiceRoll: roll } : prev));
            mediaHandlersRef.current.onDiceRoll?.(roll);
          } else if (msg.type === 'seat_presence' && msg.presence) {
            // Stamp local receipt time so client/server clock skew never expires live peer presence early!
            mediaHandlersRef.current.onSeatPresence?.({
              ...(msg.presence as SeatPresence),
              updatedAt: Date.now(),
            });
          } else if (msg.type === 'error' && msg.reason === 'not_found') {
            setLoadError({ message: msg.error ?? 'Table not found.', reason: 'not_found' });
            setConnectionState('error');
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
          terminalErrorRef.current = true;
          setConnectionState('error');
          setLoadError((prev) =>
            prev ?? {
              message:
                ev.reason === 'Room not found'
                  ? 'This table was closed or the server restarted. Create a fresh table to keep playing!'
                  : ev.reason || 'Your guest session expired. Return home or refresh to reconnect.',
              reason: ev.reason === 'Room not found' ? 'not_found' : 'session_expired',
            },
          );
          return;
        }
        setConnectionState('reconnecting');
        attempt += 1;
        const delay = Math.min(3500, 400 * Math.pow(1.6, attempt));
        if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
        // attachSocket sends the latest personalized snapshot on every connection.
        retryTimerRef.current = setTimeout(connectSocket, delay);
      };

      ws.onerror = () => {
        // close handler handles retry
      };
    };

    setConnectionState('connecting');
    setLoadError(null);

    // If createRoom/joinRoom already hydrated this exact roomCode, open WebSocket immediately
    // without a redundant GET /api/rooms/:code round-trip + second 3D scene rebuild!
    const upperCode = roomCode.toUpperCase();
    if (
      hydratedRoomCodeRef.current !== upperCode &&
      initialRoomRef.current &&
      initialRoomRef.current.roomCode.toUpperCase() === upperCode
    ) {
      setRoomState(initialRoomRef.current);
      hydratedRoomCodeRef.current = upperCode;
    }
    if (hydratedRoomCodeRef.current === upperCode) {
      connectSocket();
    } else {
      void fetchRoom(roomCode)
        .then((initial) => {
          if (cancelled || connectSeq !== 0) return;
          setRoomState((prev) => mergeIncomingRoomState(initial, prev));
          connectSocket();
        })
        .catch((err: unknown) => {
          if (cancelled || connectSeq !== 0) return;
          if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
            terminalErrorRef.current = true;
            setLoadError({ message: err.message, reason: err.reason });
          } else {
            setConnectionState('reconnecting');
            connectSocket();
            return;
          }
          setConnectionState('error');
        });
    }

    const forceReconnect = () => {
      if (cancelled || terminalErrorRef.current) return;
      cleanupSocket();
      attempt = 0;
      setConnectionState('reconnecting');
      connectSocket();
    };
    reconnectNowRef.current = forceReconnect;

    // Immediately recover WebSocket when returning from another app (e.g. iOS Safari/Telegram) or regaining network!
    const handleWake = () => {
      if (cancelled || terminalErrorRef.current) return;
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }
      const sleptMs = hiddenAt ? Date.now() - hiddenAt : 0;
      hiddenAt = null;
      const ws = wsRef.current;
      if (
        !ws ||
        ws.readyState === WebSocket.CLOSED ||
        ws.readyState === WebSocket.CLOSING ||
        (ws.readyState === WebSocket.CONNECTING && Date.now() - connectStartedAt > 4000)
      ) {
        forceReconnect();
        return;
      }
      if (ws.readyState === WebSocket.OPEN) {
        // Verify socket is genuinely alive with a tight ping; after long sleep, also reconcile snapshot via HTTP.
        try {
          ws.send(JSON.stringify({ type: 'ping' }));
          if (pongTimeout) clearTimeout(pongTimeout);
          pongTimeout = setTimeout(() => {
            if (cancelled || terminalErrorRef.current || wsRef.current !== ws) return;
            forceReconnect();
          }, 2200);
        } catch {
          forceReconnect();
        }
        if (sleptMs > 8000) {
          void fetchRoom(roomCode)
            .then((fresh) => {
              if (!cancelled && !terminalErrorRef.current) {
                setRoomState((prev) => mergeIncomingRoomState(fresh, prev));
              }
            })
            .catch(() => {});
        }
      }
    };
    const restorePage = (event: PageTransitionEvent) => {
      if (event.persisted) handleWake();
    };
    window.addEventListener('pageshow', restorePage);
    document.addEventListener('visibilitychange', handleWake);
    window.addEventListener('online', handleWake);

    return () => {
      cancelled = true;
      reconnectNowRef.current = null;
      window.removeEventListener('pageshow', restorePage);
      document.removeEventListener('visibilitychange', handleWake);
      window.removeEventListener('online', handleWake);
      cleanupSocket();
    };
  }, [roomCode]);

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
    async (action: PlayerAction) => {
      if (!roomCode) return;
      const actionId = makeActionId();
      const expectedVersion = versionRef.current;
      const seqBefore = lastStateVersionSeqRef.current;
      setActionError(null);

      const submitViaHttp = async () => {
        try {
          const updated = await submitRoomActionHttp(roomCode, action, actionId, expectedVersion);
          setRoomState((prev) => mergeIncomingRoomState(updated, prev));
        } catch (err: unknown) {
          if (err instanceof ApiError) {
            setActionError(err.message);
            if (err.state) {
              const errState = err.state;
              setRoomState((prev) => mergeIncomingRoomState(errState, prev));
            }
          } else {
            setActionError('Failed to send move. Please retry.');
          }
        }
      };

      if (sendRaw({ type: 'action', action, actionId, expectedVersion })) {
        // Half-open mobile TCP sockets still report OPEN; fall back to idempotent HTTP (same actionId) if unacked.
        window.setTimeout(() => {
          if (lastStateVersionSeqRef.current !== seqBefore || versionRef.current !== expectedVersion) {
            return;
          }
          if (hydratedRoomCodeRef.current !== roomCode.toUpperCase()) return;
          reconnectNowRef.current?.();
          void submitViaHttp();
        }, 1600);
        return;
      }

      await submitViaHttp();
    },
    [roomCode, sendRaw, setRoomState, mergeIncomingRoomState],
  );

  const sendMusicSet = useCallback(
    (input: { url?: string; presetId?: AmbientPresetId; title?: string; source?: 'tab_stream' }) => {
      setMusicError(null);
      sendRaw({ type: 'music_set', ...input });
    },
    [sendRaw],
  );

  const sendMusicControl = useCallback(
    (command: 'play' | 'pause' | 'seek' | 'stop', positionSec?: number) => {
      setMusicError(null);
      sendRaw({ type: 'music_control', command, positionSec });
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
      sendRaw({ type: 'watch_set', ...input });
    },
    [sendRaw],
  );

  const sendWatchControl = useCallback(
    (command: 'play' | 'pause' | 'seek' | 'stop', positionSec?: number) => {
      setWatchError(null);
      sendRaw({ type: 'watch_control', command, positionSec });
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

  const sendChatMessage = useCallback(
    async (text: string): Promise<boolean> => {
      const clean = text.trim();
      if (!clean || !roomCode) return false;
      if (sendRaw({ type: 'chat_send', text: clean })) {
        return true;
      }
      // HTTP fallback guarantees live chat NEVER silently drops on mobile 4G reconnects!
      try {
        const updated = await sendRoomChatHttp(roomCode, clean);
        if (updated && typeof updated === 'object' && 'roomCode' in updated) {
          setRoomState((prev) => mergeIncomingRoomState(updated, prev));
        }
        return true;
      } catch {
        setActionError('Could not send chat message — reconnecting…');
        return false;
      }
    },
    [roomCode, sendRaw],
  );

  const sendReaction = useCallback(
    (emoji: string, label: string) => {
      if (sendRaw({ type: 'react_send', emoji, label })) return true;
      if (roomCode) {
        void sendRoomReactionHttp(roomCode, emoji, label).catch(() => {});
      }
      return false;
    },
    [roomCode, sendRaw],
  );

  const sendChaosEvent = useCallback(
    (
      kind: ChaosEventKind,
      targetSeat: SeatIndex | null,
      tileKind?: TileKind,
      extra?: {
        stingerId?: string;
        comboCount?: number;
        rantText?: string;
        originPos?: [number, number, number];
      },
    ) =>
      sendRaw({
        type: 'chaos_send',
        chaosKind: kind,
        targetSeat,
        tileKind,
        stingerId: extra?.stingerId,
        comboCount: extra?.comboCount,
        rantText: extra?.rantText,
        originPos: extra?.originPos,
      }),
    [sendRaw],
  );

  const sendAvatarStyle = useCallback(
    (avatarStyle: VrAvatarStyle) => sendRaw({ type: 'avatar_set', avatarStyle }),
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

  const sendRaidTrigger = useCallback(
    (raidKind: 'police_raid' | 'blackout' | 'musical_chairs' | 'hot_bomb') =>
      sendRaw({ type: 'raid_trigger', raidKind }),
    [sendRaw],
  );

  const sendRaidHide = useCallback(() => sendRaw({ type: 'raid_hide' }), [sendRaw]);

  const sendRaidBombPass = useCallback(
    (targetSeat: SeatIndex) => sendRaw({ type: 'raid_bomb_pass', targetSeat }),
    [sendRaw],
  );

  const sendRouletteStart = useCallback(() => sendRaw({ type: 'roulette_start' }), [sendRaw]);

  const sendRoulettePull = useCallback(
    (rouletteTarget: SeatIndex | 'self') => sendRaw({ type: 'roulette_pull', rouletteTarget }),
    [sendRaw],
  );

  const sendBluffCall = useCallback(
    (targetSeat: SeatIndex, bluffClaim: 'tenpai' | 'bluff' = 'tenpai') =>
      sendRaw({ type: 'bluff_call', targetSeat, bluffClaim }),
    [sendRaw],
  );

  const sendLoanSharkAccept = useCallback(
    () => sendRaw({ type: 'loan_shark_accept' }),
    [sendRaw],
  );

  const sendBotSpeed = useCallback(
    (botSpeed: BotSpeedMode) => sendRaw({ type: 'bot_speed_set', botSpeed }),
    [sendRaw],
  );

  const sendTurnTimerPreset = useCallback(
    (turnTimerPreset: TurnTimerPreset, oramaLevel?: OramaSkillLevel) =>
      sendRaw({ type: 'turn_timer_set', turnTimerPreset, oramaLevel }),
    [sendRaw],
  );

  const sendTurnExtend = useCallback(async () => {
    if (!roomCode) return;
    if (sendRaw({ type: 'turn_extend' })) return;
    try {
      const updated = await extendTurnHttp(roomCode);
      setRoomState((prev) => mergeIncomingRoomState(updated, prev));
    } catch (err: unknown) {
      if (err instanceof ApiError) setActionError(err.message);
    }
  }, [mergeIncomingRoomState, roomCode, sendRaw, setRoomState]);

  const sendDiceThrow = useCallback(
    async (input: {
      diceCount?: 2 | 3;
      power?: number;
      angle?: number;
      spin?: number;
      style?: DiceThrowStyle;
      material?: DiceMaterialId;
      desiredDice?: number[];
    }) => {
      if (!roomCode) return;
      if (sendRaw({ type: 'dice_throw', ...input })) return;
      try {
        const res = await throwDiceHttp(roomCode, input);
        if (res.roll) {
          setRoomState((prev) => (prev ? { ...prev, lastDiceRoll: res.roll } : prev));
          mediaHandlersRef.current.onDiceRoll?.(res.roll);
        }
      } catch (err: unknown) {
        if (err instanceof ApiError) setActionError(err.message);
      }
    },
    [roomCode, sendRaw, setRoomState],
  );

  const sendWhiteboardStroke = useCallback(
    (stroke: Omit<WhiteboardStroke, 'guestId' | 'name'>) => {
      const fullStroke: WhiteboardStroke = {
        ...stroke,
        guestId: viewerMetaRef.current.guestId,
        name: viewerMetaRef.current.name,
      };
      // 1. Optimistically apply IMMEDIATELY so strokes/stamps NEVER vanish on pointerup or bot turns!
      pendingWbStrokesRef.current = [
        ...pendingWbStrokesRef.current.filter((s) => s.id !== fullStroke.id).slice(-349),
        fullStroke,
      ];
      setRoomState((prev) => {
        if (!prev) return prev;
        const existing = prev.whiteboardStrokes ?? [];
        if (existing.some((s) => s.id === fullStroke.id)) return prev;
        return {
          ...prev,
          whiteboardStrokes: [...existing.slice(-349), fullStroke],
        };
      });
      // 2. Sync over WS, falling back to HTTP if WS is momentarily reconnecting!
      const sent = sendRaw({ type: 'whiteboard_stroke', stroke });
      if (!sent && roomCode) {
        void sendWhiteboardStrokeHttp(roomCode, stroke).catch(() => {});
      }
      return true;
    },
    [sendRaw, roomCode],
  );

  const sendWhiteboardClear = useCallback(() => {
    pendingWbStrokesRef.current = [];
    pendingWbClearRef.current = true;
    setRoomState((prev) => (prev ? { ...prev, whiteboardStrokes: [] } : prev));
    const sent = sendRaw({ type: 'whiteboard_clear' });
    if (!sent && roomCode) {
      void clearWhiteboardHttp(roomCode)
        .then(() => {
          pendingWbClearRef.current = false;
        })
        .catch(() => {});
    }
    return true;
  }, [sendRaw, roomCode]);

  const sendPresence = useCallback(
    (payload: {
      activity: SeatActivityKind;
      detail?: string | null;
      holdingProp?: string | null;
      aimTargetSeat?: SeatIndex | null;
      lookX?: number;
      lookY?: number;
      roamX?: number;
      roamY?: number;
      roamZ?: number;
      roamRotY?: number;
      emote?: VrEmoteKind | null;
      hoverSlot?: number | null;
    }) => sendRaw({ type: 'seat_presence', ...payload }),
    [sendRaw],
  );

  const setMediaHandlers = useCallback((handlers: Partial<RoomMediaHandlers>) => {
    mediaHandlersRef.current = { ...mediaHandlersRef.current, ...handlers };
  }, []);

  const clearActionError = useCallback(() => setActionError(null), []);
  const clearMusicError = useCallback(() => setMusicError(null), []);
  const clearWatchError = useCallback(() => setWatchError(null), []);

  return {
    roomState,
    setRoomState,
    connectionState,
    loadError,
    actionError,
    clearActionError,
    musicError,
    clearMusicError,
    watchError,
    clearWatchError,
    sendAction,
    sendMusicSet,
    sendMusicControl,
    sendMusicStreamRequest,
    sendMusicSignal,
    sendWatchSet,
    sendWatchControl,
    sendWatchStreamRequest,
    sendWatchSignal,
    sendChatMessage,
    sendReaction,
    sendChaosEvent,
    sendAvatarStyle,
    sendVoiceJoin,
    sendVoiceLeave,
    sendVoiceMute,
    sendVoiceSignal,
    sendVoiceAudio,
    sendRaidTrigger,
    sendRaidHide,
    sendRaidBombPass,
    sendRouletteStart,
    sendRoulettePull,
    sendBluffCall,
    sendLoanSharkAccept,
    sendBotSpeed,
    sendTurnTimerPreset,
    sendTurnExtend,
    sendDiceThrow,
    sendWhiteboardStroke,
    sendWhiteboardClear,
    sendPresence,
    setMediaHandlers,
  };
}
