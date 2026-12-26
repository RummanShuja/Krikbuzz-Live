import { WebSocket, WebSocketServer } from 'ws';
import { Ball } from '../models/Ball.js';
import { subscribeMatchEvents } from '../services/pubsub.js';

function sendJSON(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function formatBallFrame(ballDoc) {
  return {
    type: 'ball',
    matchId: ballDoc.matchId,
    seq: ballDoc.seq,
    cycleNumber: ballDoc.cycleNumber,
    innings: ballDoc.innings,
    over: ballDoc.over,
    ballInOver: ballDoc.ballInOver,
    displayOver: ballDoc.displayOver,
    striker: ballDoc.striker,
    nonStriker: ballDoc.nonStriker,
    bowler: ballDoc.bowler,
    runsBatter: ballDoc.runsBatter,
    runsExtras: ballDoc.runsExtras,
    runsTotal: ballDoc.runsTotal,
    extraType: ballDoc.extraType,
    isLegalBall: ballDoc.isLegalBall,
    isWicket: ballDoc.isWicket,
    wicketType: ballDoc.wicketType,
    dismissedPlayer: ballDoc.dismissedPlayer,
    dismissalText: ballDoc.dismissalText,
    eventLabel: ballDoc.eventLabel,
    commentary: ballDoc.commentary,
    commentaryPending: ballDoc.commentaryPending,
    createdAt: ballDoc.createdAt,
  };
}

export function attachWebSocketServer(httpServer) {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (url.pathname !== '/ws') {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req, url);
      });
    } catch {
      socket.destroy();
    }
  });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (client.isAlive === false) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      try {
        client.ping();
      } catch {
        client.terminate();
      }
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  wss.on('connection', async (ws, _req, url) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const matchId = (url.searchParams.get('matchId') || 'demo').trim() || 'demo';
    const rawSince = Number(url.searchParams.get('since') || '0');
    const since = Number.isInteger(rawSince) && rawSince >= 0 ? rawSince : 0;

    let catchingUp = true;
    let closed = false;
    let lastSentSeq = since;
    let unsubscribeFn = null;
    const buffer = [];

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (unsubscribeFn) {
        unsubscribeFn();
        unsubscribeFn = null;
      }
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);

    const deliverEvent = (event) => {
      if (closed || ws.readyState !== WebSocket.OPEN) return;

      if (event.type === 'ball') {
        const seq = Number(event.seq);
        if (!Number.isFinite(seq) || seq <= lastSentSeq) {
          return;
        }
        lastSentSeq = seq;
      }

      sendJSON(ws, event);
    };

    const unsub = await subscribeMatchEvents(matchId, (event) => {
      if (closed) return;
      if (catchingUp) {
        buffer.push(event);
        return;
      }
      deliverEvent(event);
    });

    if (closed || ws.readyState !== WebSocket.OPEN) {
      unsub();
      cleanup();
      return;
    }
    unsubscribeFn = unsub;

    try {
      const missedBalls = await Ball.find({ matchId, seq: { $gt: since } })
        .select('-scoreboardSnapshot')
        .sort({ seq: 1 })
        .lean();

      if (closed || ws.readyState !== WebSocket.OPEN) {
        cleanup();
        return;
      }

      let replayedCount = 0;
      for (const b of missedBalls) {
        if (b.seq > lastSentSeq) {
          sendJSON(ws, formatBallFrame(b));
          lastSentSeq = b.seq;
          replayedCount += 1;
        }
      }

      while (buffer.length > 0 && !closed) {
        const ev = buffer.shift();
        deliverEvent(ev);
      }

      catchingUp = false;

      sendJSON(ws, {
        type: 'sync_complete',
        matchId,
        since,
        lastSentSeq,
        replayedCount,
      });
    } catch (err) {
      console.warn(`[ws] Catch-up failed for ${matchId} since=${since}:`, err.message);
      sendJSON(ws, { type: 'error', message: 'Failed to sync match stream.' });
      cleanup();
      ws.close(1011, 'Catch-up error');
    }
  });

  return wss;
}
