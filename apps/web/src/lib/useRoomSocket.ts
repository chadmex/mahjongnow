import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientRoomState, PlayerAction } from '@mahjongnow/engine';
import { ApiError, buildWsUrl, fetchRoom, submitRoomActionHttp } from './api';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'error';

function makeActionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `act_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function useRoomConnection(roomCode: string | null) {
  const [roomState, setRoomState] = useState<ClientRoomState | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [loadError, setLoadError] = useState<{ message: string; reason?: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const versionRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    versionRef.current = roomState?.hand?.version;
  }, [roomState?.hand?.version]);

  useEffect(() => {
    if (!roomCode) {
      setRoomState(null);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    let attempt = 0;

    const cleanupSocket = () => {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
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

    const connectSocket = () => {
      if (cancelled) return;
      const url = buildWsUrl(roomCode);

      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        attempt = 0;
        setConnectionState('connected');
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            state?: ClientRoomState | null;
            error?: string;
            reason?: string;
          };

          if (msg.type === 'room_state' && msg.state) {
            setRoomState(msg.state);
            setLoadError(null);
            setActionError(null);
          } else if (msg.type === 'action_error') {
            if (msg.state) setRoomState(msg.state);
            if (msg.error) setActionError(msg.error);
          } else if (msg.type === 'error' && msg.reason === 'not_found') {
            setLoadError({ message: msg.error ?? 'Table not found.', reason: 'not_found' });
            setConnectionState('error');
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = (ev) => {
        if (cancelled) return;
        wsRef.current = null;
        if (ev.code === 1008) {
          setConnectionState('error');
          return;
        }
        setConnectionState('reconnecting');
        attempt += 1;
        const delay = Math.min(3500, 400 * Math.pow(1.6, attempt));
        retryTimerRef.current = setTimeout(() => {
          // Also fetch fresh room snapshot on reconnect to ensure session cookie exists
          void fetchRoom(roomCode)
            .then((fresh) => {
              if (!cancelled) {
                setRoomState(fresh);
                connectSocket();
              }
            })
            .catch(() => {
              if (!cancelled) connectSocket();
            });
        }, delay);
      };

      ws.onerror = () => {
        // close handler handles retry
      };
    };

    setConnectionState('connecting');
    setLoadError(null);

    // Fetch initial snapshot over HTTP first so server guarantees HttpOnly guest cookie is set before WS upgrade
    void fetchRoom(roomCode)
      .then((initial) => {
        if (cancelled) return;
        setRoomState(initial);
        connectSocket();
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError) {
          setLoadError({ message: err.message, reason: err.reason });
        } else {
          setLoadError({ message: 'Unable to reach table. Please try again.' });
        }
        setConnectionState('error');
      });

    return () => {
      cancelled = true;
      cleanupSocket();
    };
  }, [roomCode]);

  const sendAction = useCallback(
    async (action: PlayerAction) => {
      if (!roomCode) return;
      const actionId = makeActionId();
      const expectedVersion = versionRef.current;
      setActionError(null);

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'action',
            action,
            actionId,
            expectedVersion,
          }),
        );
        return;
      }

      // Fallback over HTTP if WS is momentarily reconnecting
      try {
        const updated = await submitRoomActionHttp(roomCode, action, actionId, expectedVersion);
        setRoomState(updated);
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          setActionError(err.message);
          if (err.state) setRoomState(err.state);
        } else {
          setActionError('Failed to send move. Please retry.');
        }
      }
    },
    [roomCode],
  );

  const clearActionError = useCallback(() => setActionError(null), []);

  return {
    roomState,
    setRoomState,
    connectionState,
    loadError,
    actionError,
    clearActionError,
    sendAction,
  };
}
