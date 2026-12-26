import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mock } from 'node:test';
import { WebSocket } from 'ws';
import { Ball } from '../src/models/Ball.js';
import { attachWebSocketServer } from '../src/ws/server.js';
import { getLocalListenerCount, publishMatchEvent } from '../src/services/pubsub.js';

function makeBall(seq, matchId = 'demo') {
  return {
    matchId,
    seq,
    cycleNumber: 1,
    innings: 1,
    over: Math.floor((seq - 1) / 6) + 1,
    ballInOver: ((seq - 1) % 6) + 1,
    displayOver: `${Math.floor((seq - 1) / 6)}.${((seq - 1) % 6) + 1}`,
    striker: 'V. Kohli',
    nonStriker: 'R. Sharma',
    bowler: 'M. Starc',
    runsBatter: 1,
    runsExtras: 0,
    runsTotal: 1,
    extraType: null,
    isLegalBall: true,
    isWicket: false,
    wicketType: null,
    dismissedPlayer: null,
    dismissalText: '',
    eventLabel: '1',
    commentary: '',
    commentaryPending: true,
    scoreboardSnapshot: { huge: 'should-be-omitted' },
    createdAt: new Date().toISOString(),
  };
}

function createServer() {
  return new Promise((resolve) => {
    const server = http.createServer();
    const wss = attachWebSocketServer(server);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, wss, port: addr.port });
    });
  });
}

function closeServer({ server, wss }) {
  return new Promise((resolve) => {
    for (const c of wss.clients) c.terminate();
    wss.close(() => server.close(resolve));
  });
}

test('gapless catch-up replays missed balls in order before buffered live balls without duplicates', async () => {
  const ctx = await createServer();
  const findMock = mock.method(Ball, 'find', ({ matchId, seq }) => {
    const after = seq.$gt;
    return {
      select() { return this; },
      sort() { return this; },
      async lean() {
        // Simulate a live ball arriving WHILE the DB query is in flight
        await publishMatchEvent(matchId, { type: 'ball', matchId, seq: 3, eventLabel: '4' }); // dup of DB
        await publishMatchEvent(matchId, { type: 'ball', matchId, seq: 4, eventLabel: '6' }); // new live ball
        return [makeBall(2, matchId), makeBall(3, matchId)].filter((b) => b.seq > after);
      },
    };
  });

  try {
    const ws = new WebSocket(`ws://127.0.0.1:${ctx.port}/ws?matchId=replay-test&since=1`);
    const messages = [];

    await new Promise((resolve, reject) => {
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        messages.push(msg);
        if (msg.type === 'sync_complete') resolve();
      });
      ws.on('error', reject);
    });

    const ballMsgs = messages.filter((m) => m.type === 'ball');
    assert.deepEqual(ballMsgs.map((b) => b.seq), [2, 3, 4]);
    assert.equal(ballMsgs[0].ball, undefined); // no duplicate nested ball
    assert.equal(ballMsgs[0].scoreboardSnapshot, undefined); // no heavy snapshot bloat

    const sync = messages.find((m) => m.type === 'sync_complete');
    assert.equal(sync.since, 1);
    assert.equal(sync.replayedCount, 2);
    assert.equal(sync.lastSentSeq, 4);

    ws.close();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(getLocalListenerCount('replay-test'), 0);
  } finally {
    findMock.mock.restore();
    await closeServer(ctx);
  }
});

test('50 concurrent WebSocket clients receive a live ball well under 1 second', async () => {
  const ctx = await createServer();
  const findMock = mock.method(Ball, 'find', () => ({
    select() { return this; },
    sort() { return this; },
    async lean() { return []; },
  }));

  const clients = [];
  try {
    const matchId = 'fanout-50-test';
    await Promise.all(
      Array.from({ length: 50 }, () =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(`ws://127.0.0.1:${ctx.port}/ws?matchId=${matchId}&since=10`);
          clients.push(ws);
          ws.on('message', (raw) => {
            const msg = JSON.parse(raw.toString());
            if (msg.type === 'sync_complete') resolve();
          });
          ws.on('error', reject);
        })
      )
    );

    const startMs = Date.now();
    const receivedPromises = clients.map(
      (ws) =>
        new Promise((resolve, reject) => {
          const onMsg = (raw) => {
            const msg = JSON.parse(raw.toString());
            if (msg.type === 'ball' && msg.seq === 11) {
              ws.off('message', onMsg);
              resolve(Date.now() - startMs);
            }
          };
          ws.on('message', onMsg);
          ws.on('error', reject);
        })
    );

    await publishMatchEvent(matchId, { type: 'ball', matchId, seq: 11, eventLabel: '6' });
    const latencies = await Promise.all(receivedPromises);
    const maxLatency = Math.max(...latencies);

    assert.equal(latencies.length, 50);
    assert.ok(maxLatency < 1000, `Expected max fan-out latency < 1000ms, got ${maxLatency}ms`);

    for (const ws of clients) ws.close();
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(getLocalListenerCount(matchId), 0);
  } finally {
    for (const ws of clients) {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.terminate();
      }
    }
    findMock.mock.restore();
    await closeServer(ctx);
  }
});
