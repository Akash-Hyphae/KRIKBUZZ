import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BallEvent,
  ChatMessageRecord,
  InningsSummary,
  LeaderboardEntry,
  MatchSnapshotResponse,
  MomentRecord,
  PredictionRecord,
  WicketAlertPayload,
} from '../types.ts';

export type SocketConnectionState = 'connecting' | 'replaying' | 'live' | 'reconnecting' | 'offline';

interface UseMatchSocketOptions {
  matchId: string | null;
  initialSinceSeq: number;
  onBallOrdered: (ball: BallEvent & { source?: 'replay' | 'live' }) => void;
  onScoreUpdate: (payload: {
    latestSeq: number;
    currentInnings: InningsSummary;
    striker: string;
    nonStriker: string;
    currentBowler: string;
    currentOverNumber: number;
    currentOverStarted: boolean;
    day: number;
    session: 'Morning' | 'Afternoon' | 'Evening';
  }) => void;
  onCommentaryUpdate: (payload: {
    seq: number;
    commentary: string;
    commentarySource: 'gemini' | 'engine' | 'provider';
  }) => void;
  onWicketAlert: (payload: WicketAlertPayload) => void;
  onChatMessage: (msg: ChatMessageRecord) => void;
  onPredictionLocked?: (payload: { innings: number; overNumber: number }) => void;
  onPredictionScored: (payload: {
    settledPredictions?: PredictionRecord[];
    leaderboard: LeaderboardEntry[];
  }) => void;
  onMomentCreated: (moment: MomentRecord) => void;
  onPulseUpdate: (pulse: MatchSnapshotResponse['pulse']) => void;
  onSimulatorStatus: (status: MatchSnapshotResponse['simulator']) => void;
  onMatchReset: () => void;
  onMatchesUpdated?: () => void;
}

/**
 * Standard native WebSocket client connecting to /ws?matchId=<id>&since=<seq>.
 * Requires no Socket.IO-specific client library, preserves strict replay-before-live
 * sequencing, deduplicates balls by seq, and performs jittered reconnect backoff.
 */
export function useMatchSocket(opts: UseMatchSocketOptions) {
  const [connectionState, setConnectionState] = useState<SocketConnectionState>('connecting');
  const [lastSeq, setLastSeq] = useState<number>(opts.initialSinceSeq);
  const [replayedCount, setReplayedCount] = useState<number>(0);

  const wsRef = useRef<WebSocket | null>(null);
  const lastSeqRef = useRef<number>(opts.initialSinceSeq);
  const seenSeqsRef = useRef<Set<number>>(new Set());
  const retryAttemptRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const callbacksRef = useRef(opts);
  callbacksRef.current = opts;

  const storageKey = opts.matchId ? `krikbuzz:lastSeq:${opts.matchId}` : null;

  const persistLastSeq = useCallback(
    (seq: number) => {
      if (!storageKey || !Number.isFinite(seq) || seq < 0) return;
      try {
        window.localStorage.setItem(storageKey, String(Math.floor(seq)));
      } catch {
        // Ignore storage quota/privacy mode errors
      }
    },
    [storageKey]
  );

  useEffect(() => {
    if (opts.initialSinceSeq > lastSeqRef.current) {
      lastSeqRef.current = opts.initialSinceSeq;
      setLastSeq(opts.initialSinceSeq);
      persistLastSeq(opts.initialSinceSeq);
    }
  }, [opts.initialSinceSeq, persistLastSeq]);

  const forceReconnectReplay = useCallback(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      setConnectionState('replaying');
      ws.send(JSON.stringify({ type: 'replay:request', since: lastSeqRef.current }));
    }
  }, []);

  useEffect(() => {
    if (!opts.matchId) {
      setConnectionState('offline');
      return;
    }

    let disposed = false;
    let restoredSeq = opts.initialSinceSeq;
    if (storageKey) {
      try {
        const stored = Number(window.localStorage.getItem(storageKey) || 0);
        if (Number.isInteger(stored) && stored > restoredSeq) {
          restoredSeq = stored;
        }
      } catch {
        // ignore
      }
    }
    seenSeqsRef.current = new Set();
    lastSeqRef.current = restoredSeq;
    setLastSeq(restoredSeq);
    setReplayedCount(0);
    retryAttemptRef.current = 0;

    let heartbeatTimer: number | null = null;

    const clearHeartbeat = () => {
      if (heartbeatTimer !== null) {
        window.clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };

    const connect = () => {
      if (disposed) return;
      if (!navigator.onLine) {
        setConnectionState('offline');
        return;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(
        opts.matchId!
      )}&since=${encodeURIComponent(String(lastSeqRef.current))}`;

      setConnectionState(retryAttemptRef.current > 0 ? 'reconnecting' : 'connecting');

      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        retryAttemptRef.current = 0;
        clearHeartbeat();
        heartbeatTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'heartbeat', clientTs: Date.now() }));
          }
        }, 12_000);
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        let payload: Record<string, unknown>;
        try {
          payload = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = String(payload.type || '');
        switch (type) {
          case 'replay:start':
            setConnectionState('replaying');
            break;
          case 'ball': {
            const ball = payload as unknown as BallEvent & { source?: 'replay' | 'live' };
            if (typeof ball.seq !== 'number' || !Number.isInteger(ball.seq)) return;
            if (seenSeqsRef.current.has(ball.seq)) return;

            // Detect live sequence gaps and trigger automatic replay recovery from last contiguous seq
            if (
              ball.source === 'live' &&
              lastSeqRef.current > 0 &&
              ball.seq > lastSeqRef.current + 1 &&
              ws.readyState === WebSocket.OPEN
            ) {
              setConnectionState('replaying');
              ws.send(JSON.stringify({ type: 'replay:request', since: lastSeqRef.current }));
            }

            seenSeqsRef.current.add(ball.seq);
            if (ball.seq > lastSeqRef.current) {
              lastSeqRef.current = ball.seq;
              setLastSeq(ball.seq);
              persistLastSeq(ball.seq);
            }
            if (ball.source === 'replay') {
              setReplayedCount((c) => c + 1);
            }
            callbacksRef.current.onBallOrdered(ball);
            break;
          }
          case 'replay:complete': {
            const lastReplayedSeq = Number(payload.lastReplayedSeq || 0);
            if (lastReplayedSeq > lastSeqRef.current) {
              lastSeqRef.current = lastReplayedSeq;
              setLastSeq(lastReplayedSeq);
              persistLastSeq(lastReplayedSeq);
            }
            setConnectionState('live');
            break;
          }
          case 'score:update':
            callbacksRef.current.onScoreUpdate(
              payload as unknown as Parameters<UseMatchSocketOptions['onScoreUpdate']>[0]
            );
            break;
          case 'commentary:update':
            callbacksRef.current.onCommentaryUpdate(
              payload as unknown as Parameters<UseMatchSocketOptions['onCommentaryUpdate']>[0]
            );
            break;
          case 'wicket:alert':
            callbacksRef.current.onWicketAlert(payload as unknown as WicketAlertPayload);
            break;
          case 'chat:message':
            callbacksRef.current.onChatMessage(payload as unknown as ChatMessageRecord);
            break;
          case 'prediction:locked':
            callbacksRef.current.onPredictionLocked?.(
              payload as unknown as { innings: number; overNumber: number }
            );
            break;
          case 'prediction:scored':
            callbacksRef.current.onPredictionScored(
              payload as unknown as {
                settledPredictions?: PredictionRecord[];
                leaderboard: LeaderboardEntry[];
              }
            );
            break;
          case 'moment:created':
            callbacksRef.current.onMomentCreated(payload as unknown as MomentRecord);
            break;
          case 'fanpulse:update':
            callbacksRef.current.onPulseUpdate(
              payload as unknown as MatchSnapshotResponse['pulse']
            );
            break;
          case 'simulator:status':
            callbacksRef.current.onSimulatorStatus(
              payload as unknown as MatchSnapshotResponse['simulator']
            );
            break;
          case 'match:reset': {
            const nextSeq = Number(payload.latestSeq ?? 0);
            seenSeqsRef.current.clear();
            if (Number.isInteger(nextSeq) && nextSeq > lastSeqRef.current) {
              lastSeqRef.current = nextSeq;
              setLastSeq(nextSeq);
              persistLastSeq(nextSeq);
            }
            callbacksRef.current.onMatchReset();
            break;
          }
          case 'matches:updated':
            callbacksRef.current.onMatchesUpdated?.();
            break;
          default:
            break;
        }
      };

      ws.onclose = () => {
        clearHeartbeat();
        if (disposed) return;
        if (!navigator.onLine) {
          setConnectionState('offline');
          return;
        }
        setConnectionState('reconnecting');
        const attempt = retryAttemptRef.current;
        retryAttemptRef.current = Math.min(attempt + 1, 6);
        const baseDelay = Math.min(12_000, 600 * Math.pow(1.8, attempt));
        const jitter = Math.floor(Math.random() * 400);
        reconnectTimerRef.current = window.setTimeout(connect, baseDelay + jitter);
      };

      ws.onerror = () => {
        // onclose handles backoff reconnect
      };
    };

    const onOnline = () => {
      if (wsRef.current?.readyState !== WebSocket.OPEN) {
        retryAttemptRef.current = 0;
        connect();
      } else {
        forceReconnectReplay();
      }
    };
    const onOffline = () => setConnectionState('offline');

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    connect();

    return () => {
      disposed = true;
      clearHeartbeat();
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [opts.matchId, forceReconnectReplay]);

  return {
    connectionState,
    lastSeq,
    replayedCount,
    forceReconnectReplay,
  };
}
