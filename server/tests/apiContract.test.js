import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mock } from 'node:test';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { Match } from '../src/models/Match.js';
import { Ball } from '../src/models/Ball.js';
import { Prediction } from '../src/models/Prediction.js';
import { ChatMessage } from '../src/models/ChatMessage.js';
import { __setGeminiClientForTests } from '../src/services/gemini.js';
import { __resetMemoryRateLimitsForTests } from '../src/services/rateLimiter.js';

function chainQuery(value) {
  return {
    select() { return this; },
    sort() { return this; },
    limit() { return this; },
    async lean() { return value; },
  };
}

function makeDemoMatch() {
  return {
    matchId: 'demo',
    title: 'India Champions vs Australia XI',
    shortTitle: 'IND vs AUS',
    venue: 'M. Chinnaswamy Stadium',
    format: 'T5 Live',
    tossText: 'IND won the toss',
    maxOversPerInnings: 5,
    isDemo: true,
    autoSimulate: true,
    status: 'live',
    currentInnings: 1,
    cycleNumber: 1,
    lastSeq: 3,
    target: null,
    teams: [
      { code: 'IND', name: 'India Champions', color: '#3B82F6', players: ['R. Sharma', 'V. Kohli'], bowlers: ['J. Bumrah'] },
      { code: 'AUS', name: 'Australia XI', color: '#F59E0B', players: ['T. Head', 'D. Warner'], bowlers: ['M. Starc'] },
    ],
    liveState: {
      battingTeamIndex: 0,
      runs: 11,
      wickets: 0,
      legalBalls: 3,
      currentOverStarted: 1,
      overBallCounts: { 1: 3 },
      striker: { name: 'R. Sharma', runs: 10, balls: 2, fours: 1, sixes: 1 },
      nonStriker: { name: 'V. Kohli', runs: 1, balls: 1, fours: 0, sixes: 0 },
      bowler: { name: 'M. Starc', legalBalls: 3, runs: 11, wickets: 0 },
      thisOver: ['4', '6', '1'],
      thisOverNumber: 1,
      batterStats: {},
      bowlerStats: {},
      inningsScores: [],
    },
    inningsSummaries: [],
    scoredOvers: [],
  };
}

const sampleBalls = [
  { seq: 1, matchId: 'demo', cycleNumber: 1, innings: 1, over: 1, displayOver: '0.1', striker: 'R. Sharma', nonStriker: 'V. Kohli', bowler: 'M. Starc', runsBatter: 4, runsExtras: 0, runsTotal: 4, extraType: null, isLegalBall: true, isWicket: false, eventLabel: '4' },
  { seq: 2, matchId: 'demo', cycleNumber: 1, innings: 1, over: 1, displayOver: '0.2', striker: 'R. Sharma', nonStriker: 'V. Kohli', bowler: 'M. Starc', runsBatter: 6, runsExtras: 0, runsTotal: 6, extraType: null, isLegalBall: true, isWicket: false, eventLabel: '6' },
  { seq: 3, matchId: 'demo', cycleNumber: 1, innings: 1, over: 1, displayOver: '0.3', striker: 'V. Kohli', nonStriker: 'R. Sharma', bowler: 'M. Starc', runsBatter: 1, runsExtras: 0, runsTotal: 1, extraType: null, isLegalBall: true, isWicket: false, eventLabel: '1' },
];

async function startTestApp() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

test('API contract end-to-end with mocked persistence', async () => {
  __resetMemoryRateLimitsForTests();
  __setGeminiClientForTests(null);

  const users = new Map();
  const predictions = new Set();
  const demo = makeDemoMatch();
  const adminHash = await bcrypt.hash('StrongAdminPass!', 4);
  users.set('admin@krikbuzz.live', {
    _id: { toString: () => '660000000000000000000001' },
    email: 'admin@krikbuzz.live',
    passwordHash: adminHash,
    name: 'Admin',
    role: 'admin',
    toSafeJSON() {
      return { id: this._id.toString(), email: this.email, name: this.name, role: this.role };
    },
  });

  const mocks = [
    mock.method(User, 'findOne', (q) => {
      const found = users.get(q.email) || null;
      return {
        async lean() { return found; },
        then(res, rej) { return Promise.resolve(found).then(res, rej); },
      };
    }),
    mock.method(User, 'create', async (doc) => {
      const id = `66000000000000000000000${users.size + 1}`;
      const record = {
        ...doc,
        _id: { toString: () => id },
        toSafeJSON() {
          return { id, email: doc.email, name: doc.name, role: doc.role };
        },
      };
      users.set(doc.email, record);
      return record;
    }),
    mock.method(Match, 'find', () => chainQuery([demo])),
    mock.method(Match, 'findOne', (q) => {
      const found = q.matchId === 'demo' ? demo : null;
      return {
        async lean() { return found; },
        then(res, rej) { return Promise.resolve(found).then(res, rej); },
      };
    }),
    mock.method(Match, 'findOneAndUpdate', async (q, update) => {
      if (q.matchId !== 'demo') return null;
      if (update.$inc?.lastSeq) demo.lastSeq += update.$inc.lastSeq;
      if (update.$set) Object.assign(demo, update.$set);
      return { ...demo };
    }),
    mock.method(Ball, 'find', (q) => {
      const filtered = sampleBalls.filter((b) => b.matchId === q.matchId && (!q.seq || b.seq > q.seq.$gt));
      return chainQuery(filtered);
    }),
    mock.method(Ball, 'exists', async (q) => sampleBalls.some((b) => b.matchId === q.matchId && b.innings === q.innings && b.over === q.over)),
    mock.method(Ball, 'create', async (doc) => ({ ...doc, toObject: () => ({ ...doc, createdAt: new Date().toISOString() }) })),
    mock.method(Ball, 'updateOne', async () => ({ modifiedCount: 1 })),
    mock.method(Prediction, 'create', async (doc) => {
      const key = `${doc.userId}-${doc.innings}-${doc.over}`;
      if (predictions.has(key)) {
        const err = new Error('dup');
        err.code = 11000;
        throw err;
      }
      predictions.add(key);
      return { ...doc, _id: { toString: () => 'pred-1' }, createdAt: new Date().toISOString() };
    }),
    mock.method(Prediction, 'aggregate', async () => [
      { _id: { toString: () => '660000000000000000000002' }, currentName: 'Virat Fan', userName: 'Virat Fan', totalPoints: 10, exactHits: 1, adjacentHits: 0, predictionsCount: 1 },
    ]),
    mock.method(ChatMessage, 'create', async (doc) => ({ ...doc, _id: { toString: () => `msg-${Date.now()}-${Math.random()}` }, createdAt: new Date().toISOString() })),
  ];

  const { server, baseUrl } = await startTestApp();
  const req = async (path, { method = 'GET', body, token } = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, headers: res.headers, data: await res.json() };
  };

  try {
    // 1. Health
    const health = await req('/api/health');
    assert.equal(health.status, 200);
    assert.deepEqual(health.data, { status: 'ok' });

    // 2. Signup forces role="fan" even if body sends role="admin"
    const signup = await req('/api/auth/signup', {
      method: 'POST',
      body: { email: 'fan@example.com', password: 'Password123', name: 'Virat Fan', role: 'admin' },
    });
    assert.equal(signup.status, 201);
    assert.equal(signup.data.user.role, 'fan');
    const fanToken = signup.data.token;

    // 3. Admin login
    const adminLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@krikbuzz.live', password: 'StrongAdminPass!' },
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.user.role, 'admin');
    const adminToken = adminLogin.data.token;

    // 4. Matches & balls replay
    const matches = await req('/api/matches');
    assert.equal(matches.status, 200);
    assert.equal(matches.data.matches[0].matchId, 'demo');

    const ballsAfter1 = await req('/api/matches/demo/balls?since=1');
    assert.equal(ballsAfter1.status, 200);
    assert.deepEqual(ballsAfter1.data.balls.map((b) => b.seq), [2, 3]);

    const badSince = await req('/api/matches/demo/balls?since=-1');
    assert.equal(badSince.status, 400);

    // 5. Predictions: lock, duplicate, valid
    assert.equal((await req('/api/matches/demo/predictions', { method: 'POST', body: { innings: 1, over: 2, bucket: '6-10' } })).status, 401);
    assert.equal((await req('/api/matches/demo/predictions', { method: 'POST', token: fanToken, body: { innings: 1, over: 1, bucket: '6-10' } })).status, 409); // over 1 started
    assert.equal((await req('/api/matches/demo/predictions', { method: 'POST', token: fanToken, body: { innings: 1, over: 2, bucket: '99+' } })).status, 400);
    assert.equal((await req('/api/matches/demo/predictions', { method: 'POST', token: fanToken, body: { innings: 1, over: 2, bucket: '6-10' } })).status, 201);
    assert.equal((await req('/api/matches/demo/predictions', { method: 'POST', token: fanToken, body: { innings: 1, over: 2, bucket: '11+' } })).status, 409); // duplicate

    // 6. Leaderboard hides masked emails
    const lb = await req('/api/matches/demo/leaderboard');
    assert.equal(lb.status, 200);
    assert.equal(lb.data.leaderboard[0].userHandle, undefined);
    assert.equal(lb.data.leaderboard[0].totalPoints, 10);

    // 7. Chat: moderation (422) + rate limit (5/10s -> 6th is 429)
    const mod = await req('/api/matches/demo/chat', { method: 'POST', token: fanToken, body: { text: 'you fucking idiot' } });
    assert.equal(mod.status, 422);
    // Blocked message consumed 1 slot of the 5/10s window; next 4 succeed, 6th gets 429
    for (let i = 0; i < 4; i += 1) {
      const ok = await req('/api/matches/demo/chat', { method: 'POST', token: fanToken, body: { text: `Great shot ${i}!` } });
      assert.equal(ok.status, 201);
    }
    const rl = await req('/api/matches/demo/chat', { method: 'POST', token: fanToken, body: { text: 'Too fast!' } });
    assert.equal(rl.status, 429);
    assert.ok(rl.headers.get('retry-after'));

    // 8. Ask AI (grounded + refusal)
    const askTop = await req('/api/matches/demo/ask', { method: 'POST', body: { question: 'Who is the top scorer?' } });
    assert.equal(askTop.status, 200);
    assert.match(askTop.data.answer, /R\. Sharma/);

    const askWeather = await req('/api/matches/demo/ask', { method: 'POST', body: { question: 'What is the weather forecast?' } });
    assert.equal(askWeather.status, 200);
    assert.match(askWeather.data.answer, /cannot answer/i);

    // 9. Simulate is admin-only
    assert.equal((await req('/api/matches/demo/simulate', { method: 'POST', body: { action: 'step' } })).status, 401);
    assert.equal((await req('/api/matches/demo/simulate', { method: 'POST', token: fanToken, body: { action: 'step' } })).status, 403);
    const simAdmin = await req('/api/matches/demo/simulate', { method: 'POST', token: adminToken, body: { action: 'step' } });
    assert.equal(simAdmin.status, 200);
    assert.equal(simAdmin.data.seq, 4);
  } finally {
    await new Promise((r) => server.close(r));
    for (const m of mocks) m.mock.restore();
    __setGeminiClientForTests(undefined);
  }
});
