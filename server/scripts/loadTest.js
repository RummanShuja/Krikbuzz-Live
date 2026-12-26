import assert from 'node:assert/strict';
import { WebSocket } from 'ws';

const BASE_URL = (process.env.BASE_URL || 'http://localhost:4000').replace(/\/+$/, '');
const WS_BASE = (process.env.WS_URL || BASE_URL.replace(/^http/i, 'ws')).replace(/\/+$/, '');
const MATCH_ID = process.env.MATCH_ID || 'demo';
const CLIENT_COUNT = Number(process.env.CLIENTS) || 50;

function openClient(since) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws?matchId=${encodeURIComponent(MATCH_ID)}&since=${since}`);
    const timer = setTimeout(() => reject(new Error('WS connect timeout')), 10_000);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'sync_complete') {
        clearTimeout(timer);
        resolve(ws);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function main() {
  const matchRes = await fetch(`${BASE_URL}/api/matches/${encodeURIComponent(MATCH_ID)}`);
  const { match } = await matchRes.json();
  const startSeq = Number(match?.lastSeq || 0);
  console.log(`[load] Connecting ${CLIENT_COUNT} WS clients to ${WS_BASE} (match=${MATCH_ID}, since=${startSeq})`);

  const clients = await Promise.all(Array.from({ length: CLIENT_COUNT }, () => openClient(startSeq)));
  console.log(`[load] All ${clients.length} clients synced. Waiting for next live ball...`);

  let firstSeenAt = null;
  let targetSeq = null;
  const arrivalDeltas = [];

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timed out waiting for live ball across all clients')), 15_000);

    for (const ws of clients) {
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type !== 'ball') return;
        if (targetSeq === null) {
          targetSeq = msg.seq;
          firstSeenAt = Date.now();
        }
        if (msg.seq !== targetSeq) return;
        arrivalDeltas.push(Date.now() - firstSeenAt);
        if (arrivalDeltas.length === clients.length) {
          clearTimeout(timeout);
          resolve();
        }
      });
    }
  });

  const maxSpread = Math.max(...arrivalDeltas);
  console.log(`[load] seq=${targetSeq} delivered to ${arrivalDeltas.length}/${clients.length} clients. Max spread: ${maxSpread}ms`);
  assert.ok(maxSpread < 1000, `Expected fan-out spread < 1000ms, got ${maxSpread}ms`);

  // Verify reconnect replay
  const replaySince = Math.max(0, targetSeq - 3);
  const replayed = [];
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws?matchId=${encodeURIComponent(MATCH_ID)}&since=${replaySince}`);
    const timeout = setTimeout(() => reject(new Error('Replay timeout')), 10_000);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball') replayed.push(msg.seq);
      if (msg.type === 'sync_complete') {
        clearTimeout(timeout);
        ws.close();
        resolve();
      }
    });
    ws.on('error', reject);
  });

  for (let i = 1; i < replayed.length; i += 1) {
    assert.ok(replayed[i] > replayed[i - 1], `Replay out of order: ${replayed.join(',')}`);
  }
  assert.ok(replayed.includes(targetSeq), `Expected replay to include seq=${targetSeq}`);
  console.log(`[load] Reconnect replay since=${replaySince} received ordered seqs: [${replayed.join(', ')}]`);

  for (const ws of clients) ws.close();
  console.log('\nLoad + replay test PASSED!');
}

main().catch((err) => {
  console.error('[load] FAILED:', err);
  process.exit(1);
});
