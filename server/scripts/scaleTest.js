import assert from 'node:assert/strict';
import { WebSocket } from 'ws';

const INSTANCE_A = (process.env.INSTANCE_A_URL || 'http://localhost:4001').replace(/\/+$/, '');
const INSTANCE_B = (process.env.INSTANCE_B_URL || 'http://localhost:4002').replace(/\/+$/, '');
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@krikbuzz.live';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const MATCH_ID = process.env.MATCH_ID || 'demo';

async function main() {
  if (!ADMIN_PASSWORD) {
    throw new Error('Set ADMIN_PASSWORD env var to run cross-instance Redis pub/sub verification.');
  }

  const loginRes = await fetch(`${INSTANCE_A}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  const loginData = await loginRes.json();
  assert.equal(loginRes.status, 200, `Admin login failed on ${INSTANCE_A}`);
  const token = loginData.token;

  const matchRes = await fetch(`${INSTANCE_B}/api/matches/${encodeURIComponent(MATCH_ID)}`);
  const { match } = await matchRes.json();
  const since = Number(match?.lastSeq || 0);

  const wsUrlB = `${INSTANCE_B.replace(/^http/i, 'ws')}/ws?matchId=${encodeURIComponent(MATCH_ID)}&since=${since}`;
  const ws = new WebSocket(wsUrlB);

  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('WS sync timeout on Instance B')), 10_000);
    ws.on('message', (raw) => {
      if (JSON.parse(raw.toString()).type === 'sync_complete') {
        clearTimeout(t);
        resolve();
      }
    });
    ws.on('error', reject);
  });

  console.log(`[scale] Subscribed WS client on Instance B (${INSTANCE_B}). Triggering ball on Instance A (${INSTANCE_A})...`);

  const ballPromise = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Instance B did not receive ball from Instance A within 3s')), 3000);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball' && msg.seq > since) {
        clearTimeout(t);
        resolve(msg);
      }
    });
  });

  const startedAt = Date.now();
  const simRes = await fetch(`${INSTANCE_A}/api/matches/${encodeURIComponent(MATCH_ID)}/simulate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action: 'step' }),
  });
  assert.equal(simRes.status, 200, 'Admin simulate failed on Instance A');
  const simData = await simRes.json();

  const received = await ballPromise;
  const elapsedMs = Date.now() - startedAt;
  assert.ok(received.seq >= simData.seq);
  console.log(`✓ Instance B received seq=${received.seq} from Instance A in ${elapsedMs}ms via Redis pub/sub!`);
  ws.close();
}

main().catch((err) => {
  console.error('[scale] FAILED:', err);
  process.exit(1);
});
