import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { buildWsUrl } from '../lib/config.js';
import { loadMatchCache, saveMatchCache } from '../lib/storage.js';

const MAX_FEED_BALLS = 80;
const MAX_CHAT_MESSAGES = 80;

export function useMatchStream(matchId, token) {
  const cached = loadMatchCache(matchId);

  const [match, setMatch] = useState(cached?.match || null);
  const [matches, setMatches] = useState(cached?.match ? [cached.match] : []);
  const [balls, setBalls] = useState(cached?.balls || []);
  const [summaries, setSummaries] = useState(cached?.summaries || []);
  const [leaderboard, setLeaderboard] = useState(cached?.leaderboard || []);
  const [chatMessages, setChatMessages] = useState(cached?.chatMessages || []);
  const [myPredictions, setMyPredictions] = useState([]);
  const [loading, setLoading] = useState(!cached?.match);
  const [error, setError] = useState('');
  const [wsStatus, setWsStatus] = useState('connecting');
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [lastSyncedAt, setLastSyncedAt] = useState(cached?.cachedAt || null);
  const [flashEvent, setFlashEvent] = useState(null);

  const lastSeqRef = useRef(cached?.lastSeq || 0);
  const wsRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const attemptRef = useRef(0);
  const tokenRef = useRef(token);
  const unmountedRef = useRef(false);
  const flashTimerRef = useRef(null);

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  const triggerFlash = useCallback((kind, label) => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    setFlashEvent({ kind, label, ts: Date.now() });
    flashTimerRef.current = setTimeout(() => setFlashEvent(null), 1200);
  }, []);

  const refreshMyPredictions = useCallback(async () => {
    if (!tokenRef.current) {
      setMyPredictions([]);
      return;
    }
    try {
      const data = await api.getMyPredictions(matchId, tokenRef.current);
      if (!unmountedRef.current) {
        setMyPredictions(data.predictions || []);
      }
    } catch {
    }
  }, [matchId]);

  useEffect(() => {
    refreshMyPredictions();
  }, [token, refreshMyPredictions]);

  useEffect(() => {
    if (!match) return;
    saveMatchCache(matchId, {
      match,
      balls: balls.slice(0, 60),
      summaries,
      leaderboard: leaderboard.slice(0, 20),
      chatMessages: chatMessages.slice(-40),
      lastSeq: lastSeqRef.current,
    });
  }, [matchId, match, balls, summaries, leaderboard, chatMessages]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => {
      setIsOnline(false);
      setWsStatus('offline');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    unmountedRef.current = false;

    const clearReconnect = () => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const closeSocket = () => {
      if (wsRef.current) {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };

    const connectWebSocket = () => {
      if (unmountedRef.current) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setWsStatus('offline');
        return;
      }

      closeSocket();
      setWsStatus(attemptRef.current === 0 ? 'connecting' : 'reconnecting');

      const ws = new WebSocket(buildWsUrl(matchId, lastSeqRef.current));
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmountedRef.current) return;
        attemptRef.current = 0;
        setWsStatus('live');
        setLastSyncedAt(new Date().toISOString());
      };

      ws.onmessage = (event) => {
        if (unmountedRef.current) return;
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === 'ball') {
          const seq = Number(msg.seq);
          if (!Number.isFinite(seq)) return;

          const incomingBall = msg.ball || msg;
          if (seq > lastSeqRef.current) {
            lastSeqRef.current = seq;
          }

          setBalls((prev) => {
            if (prev.some((b) => b.seq === seq)) return prev;
            return [incomingBall, ...prev]
              .sort((a, b) => b.seq - a.seq)
              .slice(0, MAX_FEED_BALLS);
          });

          if (msg.scoreboard) {
            setMatch((prev) => {
              if (!prev || (msg.scoreboard.lastSeq || seq) >= (prev.lastSeq || 0)) {
                return { ...msg.scoreboard, lastSeq: Math.max(msg.scoreboard.lastSeq || 0, seq) };
              }
              return prev;
            });
          }

          if (incomingBall.isWicket) triggerFlash('wicket', 'WICKET');
          else if (incomingBall.runsBatter === 6) triggerFlash('six', 'SIX');
          else if (incomingBall.runsBatter === 4) triggerFlash('four', 'FOUR');

          setLastSyncedAt(new Date().toISOString());
          return;
        }

        if (msg.type === 'commentary') {
          setBalls((prev) =>
            prev.map((b) =>
              b.seq === msg.seq
                ? { ...b, commentary: msg.commentary, commentaryPending: false }
                : b
            )
          );
          return;
        }

        if (msg.type === 'chat' && msg.message) {
          setChatMessages((prev) => {
            if (prev.some((m) => m.id === msg.message.id)) return prev;
            return [...prev, msg.message].slice(-MAX_CHAT_MESSAGES);
          });
          return;
        }

        if (msg.type === 'leaderboard_update') {
          if (Array.isArray(msg.leaderboard)) {
            setLeaderboard(msg.leaderboard);
          }
          void refreshMyPredictions();
          return;
        }

        if (msg.type === 'innings_summary' && msg.summary) {
          setSummaries((prev) => {
            const exists = prev.some(
              (s) =>
                s.cycleNumber === msg.summary.cycleNumber &&
                s.innings === msg.summary.innings
            );
            if (exists) return prev;
            return [...prev, msg.summary];
          });
          return;
        }

        if (msg.type === 'match_reset' && msg.scoreboard) {
          setMatch(msg.scoreboard);
          setBalls([]);
          setSummaries([]);
          setMyPredictions([]);
          setLastSyncedAt(new Date().toISOString());
          return;
        }

        if (msg.type === 'sync_complete') {
          if (Number.isFinite(msg.lastSentSeq) && msg.lastSentSeq > lastSeqRef.current) {
            lastSeqRef.current = msg.lastSentSeq;
          }
          setWsStatus('live');
          setLastSyncedAt(new Date().toISOString());
          if (msg.replayedCount > 0) {
            api
              .getMatch(matchId)
              .then((res) => {
                if (!unmountedRef.current && res.match) {
                  setMatch((prev) =>
                    !prev || (res.match.lastSeq || 0) >= (prev.lastSeq || 0)
                      ? res.match
                      : prev
                  );
                }
              })
              .catch(() => {});
          }
        }
      };

      ws.onerror = () => {
      };

      ws.onclose = () => {
        if (unmountedRef.current) return;
        wsRef.current = null;

        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setWsStatus('offline');
          return;
        }

        setWsStatus('reconnecting');
        const delay = Math.min(1000 * Math.pow(2, attemptRef.current), 15000);
        attemptRef.current += 1;
        clearReconnect();
        reconnectTimerRef.current = setTimeout(connectWebSocket, delay);
      };
    };

    const hydrate = async () => {
      try {
        const listData = await api.getMatches();
        const allMatches = listData.matches || [];
        const active =
          allMatches.find((m) => m.matchId === matchId) || allMatches[0] || null;

        if (unmountedRef.current) return;
        setMatches(allMatches);

        if (active) {
          setMatch(active);
          setSummaries(active.inningsSummaries || []);
          const startSince = Math.max(0, (active.lastSeq || 0) - 50);

          const [ballsRes, lbRes, chatRes] = await Promise.allSettled([
            api.getBalls(matchId, startSince),
            api.getLeaderboard(matchId),
            api.getChat(matchId),
          ]);

          if (unmountedRef.current) return;

          const prevSeq = lastSeqRef.current;
          const serverSeq = active.lastSeq || 0;

          if (ballsRes.status === 'fulfilled') {
            const loaded = (ballsRes.value.balls || []).sort((a, b) => b.seq - a.seq);
            setBalls(loaded.slice(0, MAX_FEED_BALLS));
            const maxBallSeq = loaded.reduce((max, b) => Math.max(max, b.seq || 0), 0);
            lastSeqRef.current = Math.max(serverSeq, maxBallSeq);
          } else {
            if (serverSeq < prevSeq) {
              setBalls([]);
            }
            lastSeqRef.current = serverSeq;
          }

          if (lbRes.status === 'fulfilled') {
            setLeaderboard(lbRes.value.leaderboard || []);
          }
          if (chatRes.status === 'fulfilled') {
            setChatMessages(chatRes.value.messages || []);
          }

          setLastSyncedAt(new Date().toISOString());
          setError('');
        }
      } catch (err) {
        if (!unmountedRef.current) {
          setError(
            cached?.match
              ? ''
              : err.message || 'Unable to reach Krikbuzz Live API.'
          );
          if (!navigator.onLine) setWsStatus('offline');
        }
      } finally {
        if (!unmountedRef.current) {
          setLoading(false);
          connectWebSocket();
        }
      }
    };

    hydrate();

    const handleReconnectOnOnline = () => {
      attemptRef.current = 0;
      connectWebSocket();
      void refreshMyPredictions();
    };
    window.addEventListener('online', handleReconnectOnOnline);

    return () => {
      unmountedRef.current = true;
      window.removeEventListener('online', handleReconnectOnOnline);
      clearReconnect();
      closeSocket();
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, [matchId]);

  const appendChatMessageOptimistic = useCallback((message) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === message.id)) return prev;
      return [...prev, message].slice(-MAX_CHAT_MESSAGES);
    });
  }, []);

  const addPredictionLocal = useCallback((pred) => {
    setMyPredictions((prev) => {
      if (prev.some((p) => p.innings === pred.innings && p.over === pred.over)) {
        return prev;
      }
      return [...prev, pred].sort((a, b) => a.innings - b.innings || a.over - b.over);
    });
  }, []);

  return {
    match,
    matches,
    balls,
    summaries,
    leaderboard,
    chatMessages,
    myPredictions,
    loading,
    error,
    setError,
    wsStatus: !isOnline ? 'offline' : wsStatus,
    isOnline,
    lastSyncedAt,
    flashEvent,
    appendChatMessageOptimistic,
    addPredictionLocal,
    refreshMyPredictions,
  };
}
