import { useCallback, useEffect, useRef, useState } from 'react';

export type DeviceRole = 'standalone' | 'controller' | 'display';

export interface SyncSnapshot {
  isRunning: boolean;
  elapsedMs: number;
  receivedAtPerfMs: number;
}

interface UseTimerSyncOptions {
  onServerSync: (snapshot: SyncSnapshot) => void;
}

export function useTimerSync({ onServerSync }: UseTimerSyncOptions) {
  const [role, setRole] = useState<DeviceRole>('standalone');
  const [roomId, setRoomId] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<
    'disconnected' | 'connecting' | 'connected'
  >('disconnected');
  const [controllerCount, setControllerCount] = useState(0);
  const [displayCount, setDisplayCount] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const resyncIntervalRef = useRef<number | null>(null);
  const halfRttRef = useRef(0);
  const activeSessionRef = useRef<{ roomId: string; role: 'controller' | 'display' } | null>(
    null
  );
  const onServerSyncRef = useRef(onServerSync);
  onServerSyncRef.current = onServerSync;

  const clearTimers = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (resyncIntervalRef.current !== null) {
      window.clearInterval(resyncIntervalRef.current);
      resyncIntervalRef.current = null;
    }
  }, []);

  const closeSocket = useCallback(() => {
    clearTimers();
    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onmessage = null;
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      if (
        wsRef.current.readyState === WebSocket.OPEN ||
        wsRef.current.readyState === WebSocket.CONNECTING
      ) {
        wsRef.current.close();
      }
      wsRef.current = null;
    }
  }, [clearTimers]);

  const sendMessage = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const connectToRoom = useCallback(
    (targetRoomId: string, targetRole: 'controller' | 'display', attempt = 0) => {
      closeSocket();
      activeSessionRef.current = { roomId: targetRoomId, role: targetRole };
      setRole(targetRole);
      setRoomId(targetRoomId);
      setErrorMessage(null);
      setConnectionState('connecting');

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnectionState('connected');
        ws.send(
          JSON.stringify({
            type: 'clock:ping',
            clientSentAt: performance.now(),
          })
        );
        ws.send(
          JSON.stringify({
            type: 'room:join',
            roomId: targetRoomId,
            role: targetRole,
          })
        );

        resyncIntervalRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN && targetRole === 'display') {
            ws.send(JSON.stringify({ type: 'state:request' }));
          }
        }, 4000);
      };

      ws.onmessage = (event) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(String(event.data));
        } catch {
          return;
        }

        const receivedAtPerfMs = performance.now();

        if (data.type === 'clock:pong' && typeof data.clientSentAt === 'number') {
          const rtt = Math.max(0, receivedAtPerfMs - data.clientSentAt);
          halfRttRef.current = Math.min(250, rtt / 2);
          return;
        }

        if (data.type === 'room:error') {
          const msg =
            typeof data.message === 'string' ? data.message : 'Unable to join room.';
          setErrorMessage(msg);
          activeSessionRef.current = null;
          closeSocket();
          setConnectionState('disconnected');
          return;
        }

        if (data.type === 'presence:update') {
          if (typeof data.controllerCount === 'number') {
            setControllerCount(data.controllerCount);
          }
          if (typeof data.displayCount === 'number') {
            setDisplayCount(data.displayCount);
          }
          return;
        }

        if (data.type === 'state:sync') {
          const isRunning = data.isRunning === true;
          const rawElapsed = typeof data.elapsedMs === 'number' ? data.elapsedMs : 0;
          const compensatedElapsed = isRunning
            ? rawElapsed + halfRttRef.current
            : rawElapsed;

          if (typeof data.controllerCount === 'number') {
            setControllerCount(data.controllerCount);
          }
          if (typeof data.displayCount === 'number') {
            setDisplayCount(data.displayCount);
          }

          onServerSyncRef.current({
            isRunning,
            elapsedMs: compensatedElapsed,
            receivedAtPerfMs,
          });
        }
      };

      ws.onclose = () => {
        clearTimers();
        wsRef.current = null;
        const session = activeSessionRef.current;
        if (!session) {
          setConnectionState('disconnected');
          return;
        }
        setConnectionState('connecting');
        const backoff = Math.min(4000, 500 * 2 ** Math.min(attempt, 3));
        reconnectTimerRef.current = window.setTimeout(() => {
          if (activeSessionRef.current) {
            connectToRoom(session.roomId, session.role, attempt + 1);
          }
        }, backoff);
      };

      ws.onerror = () => {
        // Error triggers onclose which handles reconnect cleanly
      };
    },
    [clearTimers, closeSocket]
  );

  const createControllerRoom = useCallback(
    async (initialElapsedMs: number, isRunning: boolean): Promise<string | null> => {
      setErrorMessage(null);
      try {
        const res = await fetch('/api/rooms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ initialElapsedMs, isRunning }),
        });
        const data = (await res.json()) as { roomId?: string; error?: string };
        if (!res.ok || !data.roomId) {
          setErrorMessage(data.error ?? 'Failed to create pairing session.');
          return null;
        }
        connectToRoom(data.roomId, 'controller');
        return data.roomId;
      } catch {
        setErrorMessage('Network error while creating pairing session.');
        return null;
      }
    },
    [connectToRoom]
  );

  const joinDisplayRoom = useCallback(
    async (code: string): Promise<boolean> => {
      const cleaned = code.replace(/\s+/g, '').trim();
      if (!/^\d{6}$/.test(cleaned)) {
        setErrorMessage('Enter the 6-digit pairing code.');
        return false;
      }
      setErrorMessage(null);
      try {
        const res = await fetch(`/api/rooms/${cleaned}`);
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          setErrorMessage(data.error ?? 'Pairing code not found or expired.');
          return false;
        }
        connectToRoom(cleaned, 'display');
        return true;
      } catch {
        setErrorMessage('Unable to reach server. Check your connection.');
        return false;
      }
    },
    [connectToRoom]
  );

  const disconnect = useCallback(() => {
    activeSessionRef.current = null;
    sendMessage({ type: 'room:leave' });
    closeSocket();
    setRole('standalone');
    setRoomId(null);
    setConnectionState('disconnected');
    setControllerCount(0);
    setDisplayCount(0);
    setErrorMessage(null);
  }, [closeSocket, sendMessage]);

  const emitStart = useCallback(() => {
    sendMessage({ type: 'timer:start' });
  }, [sendMessage]);

  const emitStop = useCallback(() => {
    sendMessage({ type: 'timer:stop' });
  }, [sendMessage]);

  const emitReset = useCallback(() => {
    sendMessage({ type: 'timer:reset' });
  }, [sendMessage]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && activeSessionRef.current) {
        sendMessage({ type: 'state:request' });
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [sendMessage]);

  useEffect(() => {
    return () => {
      activeSessionRef.current = null;
      closeSocket();
    };
  }, [closeSocket]);

  return {
    role,
    roomId,
    connectionState,
    controllerCount,
    displayCount,
    errorMessage,
    setErrorMessage,
    createControllerRoom,
    joinDisplayRoom,
    disconnect,
    emitStart,
    emitStop,
    emitReset,
  };
}
