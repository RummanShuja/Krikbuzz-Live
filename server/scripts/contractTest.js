import assert from 'node:assert/strict';

const BASE_URL = (process.env.BASE_URL || 'http://localhost:4000').replace(/\/+$/, '');
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@krikbuzz.live';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

async function req(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function main() {
  console.log(`[contract] Running against ${BASE_URL}`);

  const health = await req('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');
  console.log('✓ GET /api/health');

  const email = `contract-${Date.now()}@example.com`;
  const signup = await req('/api/auth/signup', {
    method: 'POST',
    body: { email, password: 'TestPassword123', name: 'Contract Fan', role: 'admin' },
  });
  assert.equal(signup.status, 201);
  assert.equal(signup.data.user.role, 'fan');
  const fanToken = signup.data.token;
  console.log('✓ POST /api/auth/signup (role enforced as fan)');

  const login = await req('/api/auth/login', {
    method: 'POST',
    body: { email, password: 'TestPassword123' },
  });
  assert.equal(login.status, 200);
  assert.ok(login.data.token);
  console.log('✓ POST /api/auth/login');

  const matches = await req('/api/matches');
  assert.equal(matches.status, 200);
  assert.ok(matches.data.matches.some((m) => m.matchId === 'demo'));
  console.log('✓ GET /api/matches');

  const balls = await req('/api/matches/demo/balls?since=0');
  assert.equal(balls.status, 200);
  assert.ok(Array.isArray(balls.data.balls));
  for (let i = 1; i < balls.data.balls.length; i += 1) {
    assert.ok(balls.data.balls[i].seq > balls.data.balls[i - 1].seq);
  }
  console.log(`✓ GET /api/matches/demo/balls?since=0 (${balls.data.balls.length} ordered balls)`);

  const lb = await req('/api/matches/demo/leaderboard');
  assert.equal(lb.status, 200);
  assert.ok(Array.isArray(lb.data.leaderboard));
  console.log('✓ GET /api/matches/demo/leaderboard');

  const abusive = await req('/api/matches/demo/chat', {
    method: 'POST',
    token: fanToken,
    body: { text: 'you are a fucking idiot' },
  });
  assert.equal(abusive.status, 422);
  console.log('✓ POST /api/matches/demo/chat moderation -> 422');

  let got429 = false;
  for (let i = 0; i < 6; i += 1) {
    const msg = await req('/api/matches/demo/chat', {
      method: 'POST',
      token: fanToken,
      body: { text: `Go team! #${i}` },
    });
    if (msg.status === 429) {
      got429 = true;
      break;
    }
  }
  assert.equal(got429, true, 'Expected HTTP 429 within 6 chat messages in 10s');
  console.log('✓ POST /api/matches/demo/chat rate limit -> 429');

  const ask = await req('/api/matches/demo/ask', {
    method: 'POST',
    body: { question: 'Who is the top scorer?' },
  });
  assert.equal(ask.status, 200);
  assert.ok(typeof ask.data.answer === 'string' && ask.data.answer.length > 0);
  console.log(`✓ POST /api/matches/demo/ask -> "${ask.data.answer}"`);

  const refuse = await req('/api/matches/demo/ask', {
    method: 'POST',
    body: { question: 'What is the weather forecast tomorrow?' },
  });
  assert.equal(refuse.status, 200);
  assert.match(refuse.data.answer, /cannot answer/i);
  console.log('✓ POST /api/matches/demo/ask refuses unanswerable question');

  const fanSim = await req('/api/matches/demo/simulate', {
    method: 'POST',
    token: fanToken,
    body: { action: 'step' },
  });
  assert.equal(fanSim.status, 403);
  console.log('✓ POST /api/matches/demo/simulate rejects fan -> 403');

  if (ADMIN_PASSWORD) {
    const adminLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    assert.equal(adminLogin.status, 200);
    const adminSim = await req('/api/matches/demo/simulate', {
      method: 'POST',
      token: adminLogin.data.token,
      body: { action: 'step' },
    });
    assert.equal(adminSim.status, 200);
    console.log(`✓ POST /api/matches/demo/simulate allows admin -> seq ${adminSim.data.seq}`);
  } else {
    console.log('• Skipped admin simulate check (set ADMIN_PASSWORD to enable)');
  }

  console.log('\nAll live contract checks passed!');
}

main().catch((err) => {
  console.error('[contract] FAILED:', err);
  process.exit(1);
});
