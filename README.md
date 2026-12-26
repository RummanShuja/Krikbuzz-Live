# Krikbuzz Live

Real-time, mobile-first cricket match centre with AI commentary, over predictions, moderated fan chat, voice-powered "Ask the match", offline PWA support, and wicket Web Push alerts.

## Architecture

```mermaid
flowchart LR
  Client["React + Vite PWA Client"] -->|REST + Bearer JWT| API["Express API + WS Hub"]
  Client <-->|"WebSocket /ws?matchId=demo&since=seq"| API
  API --> Mongo["MongoDB (users, matches, balls, predictions, chat, push)"]
  API <--> Redis["Redis Pub/Sub + Lua Rate Limiter + Leader Lock"]
  API --> Gemini["Gemini Interactions API (@google/genai)"]
  API --> Push["Web Push (VAPID)"]
  Sim["Ball Simulator (leader-locked)"] -->|advanceBall every 2.6s| Mongo
  Sim -->|publish live frame| Redis
```

### Feature Checklist

- **M1 Auth & Roles**: Signup (always forces `role: "fan"`), login, Bearer JWT verification, `requireAdmin` enforcement, rate-limited auth endpoints, production `JWT_SECRET` guard.
- **M2 Live Feed & Data Model**: Monotonic `seq` per match across looping cycles, legal-ball overs (`formatOvers`), exact run rate, batters/bowlers/extras/fall-of-wickets computed strictly from stored balls.
- **M3 Realtime + Gapless Replay**: WebSocket fan-out via `/ws?matchId=<id>&since=<seq>` with pre-query event buffering, ascending DB replay, `seq` deduplication, compact frames, and ping/pong heartbeat.
- **M4 Predictions & Leaderboard**: Buckets `0-5`, `6-10`, `11+`, server-side over-start lock (with post-insert race guard), unique index preventing double predictions, idempotent atomic scoring (`10` exact / `3` adjacent / `0` miss), live leaderboard (accumulated across cycles, no emails exposed).
- **M5 Fan Chat**: Realtime match chat, atomic Redis Lua sliding-window rate limit (`5` messages / `10s`, HTTP `429` + `Retry-After`) with in-memory fallback, synchronous local + Gemini AI moderation (HTTP `422`).
- **M6 AI Features**:
  - Async one-line ball commentary (never blocks the live ball broadcast).
  - Grounded "Ask the match" Q&A over exact MongoDB match stats with post-LLM numeric verification and explicit refusal for unanswerable questions.
  - Structured Gemini moderation and innings summaries using valid Interactions API `response_format` (`type: "text"`, `mime_type: "application/json"`, `schema`).
- **M7 Product Quality**: Mobile-first responsive UI, light/dark mode, loading skeletons, empty/error/offline states, WAI-ARIA tabs with arrow-key navigation, modal focus trap & focus restore, skip-to-content link, `prefers-reduced-motion`.
- **G1 Multi-Instance Scale**: Redis pub/sub fan-out + Redis distributed leader lock (`krikbuzz:sim:leader`) and per-match mutex (`krikbuzz:lock:sim:<matchId>`) so multiple API instances never double-simulate or corrupt match state.
- **G2 AI Innings Summary**: 3 grounded highlights emitted atomically when each innings ends.
- **Bonus**: Wicket Web Push notifications (`web-push` + `push-sw.js`), offline PWA scorecard (`vite-plugin-pwa` + `NetworkOnly` for `/api` & `/ws` + `localStorage` snapshot), Voice "Ask the match" (Web Speech API).

---

## Required API & WebSocket Contract

| Endpoint | Auth | Notes |
| --- | --- | --- |
| `GET /api/health` | Public | Returns `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { token, user }` (forces `role: "fan"`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { token, user }` |
| `GET /api/matches` | Public | Returns `{ matches: [...] }` including always-live `demo` |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls: [...] }` strictly after `seq` in ascending order |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Streams JSON frames (`type: "ball"` with increasing integer `seq`), replays missed balls before live ones, ends catch-up with `sync_complete` |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`); `409` if locked or duplicate |
| `GET /api/matches/:id/leaderboard` | Public | Returns `{ leaderboard: [...] }` (no email PII exposed) |
| `POST /api/matches/:id/chat` | Bearer | `{ text }`; `422` if abusive, `429` over `5` msgs / `10s` |
| `POST /api/matches/:id/ask` | Public | `{ question }` → `{ answer, source }` grounded in stored match data |
| `POST /api/matches/:id/simulate` | Admin | `401` unauth, `403` fan, `200` admin (`step`, `toggle`, `reset`) |

---

## Local Setup

### 1. Server

```bash
cd server
npm install
cp .env.example .env   # fill MONGODB_URI, JWT_SECRET, ADMIN_PASSWORD, optional REDIS_URL/GEMINI_API_KEY/VAPID_*
npm run dev            # starts API + WS + demo ball simulator on http://localhost:4000
```

### 2. Client

```bash
cd client
npm install
npm run dev            # starts Vite on http://localhost:5173 (proxies /api and /ws to :4000)
```

### 3. Production Build (Client)

```bash
cd client
npm run build          # outputs dist/ including manifest.webmanifest, sw.js, and push-sw.js
```

---

## Tests & Verification

### Automated unit, WS & contract tests (no live DB/API required)

```bash
cd server
npm test
```

Covers cricket math/accounting, local moderation & inflection handling, `S. Yadav`/`K. Yadav` Q&A disambiguation, Gemini `TextResponseFormat` payload & error rotation, post-LLM hallucination rejection, sliding-window rate limiting, gapless WS catch-up ordering/deduplication, **50 concurrent WS clients (<1 s fan-out)**, listener cleanup, and the full Express REST contract.

### Live black-box contract & load tests (against a running server)

```bash
cd server
BASE_URL=http://localhost:4000 ADMIN_EMAIL=admin@krikbuzz.live ADMIN_PASSWORD=... npm run test:contract
BASE_URL=http://localhost:4000 CLIENTS=50 npm run test:load
```

### 2-instance Redis pub/sub test (G1)

Run two server processes sharing the same `MONGODB_URI` and `REDIS_URL`:

```bash
# Terminal 1
PORT=4001 INSTANCE_ID=api-a SIMULATOR_ENABLED=true npm start

# Terminal 2
PORT=4002 INSTANCE_ID=api-b SIMULATOR_ENABLED=false npm start

# Terminal 3
INSTANCE_A_URL=http://localhost:4001 INSTANCE_B_URL=http://localhost:4002 \
  ADMIN_EMAIL=admin@krikbuzz.live ADMIN_PASSWORD=... npm run test:scale
```

`SIMULATOR_ENABLED=false` disables the loop on secondaries, and even if left `true`, the Redis leader lock (`krikbuzz:sim:leader`) ensures only one instance advances `demo` while `krikbuzz:lock:sim:<matchId>` serializes manual admin triggers.

---

## Walkthrough Notes

### 1. How a reconnecting fan gets every missed ball without duplicates
1. The client persists `lastSeq` in memory and `localStorage`, and reconnects to `/ws?matchId=demo&since=<lastSeq>` with exponential backoff.
2. On the server ([server/src/ws/server.js](server/src/ws/server.js)), `close`/`error` cleanup is registered first, then the socket **immediately subscribes to pub/sub and buffers live events** *before* querying MongoDB.
3. MongoDB returns every ball with `seq > since` sorted ascending (omitting heavy snapshots). Those missed balls are streamed first while updating `lastSentSeq`.
4. The server synchronously flushes buffered events, dropping any ball with `seq <= lastSentSeq`, switches `catchingUp = false`, and emits `sync_complete`. Because JS executes the flush without an `await`, no live ball can slip between replay and live mode.

### 2. How the AI is stopped from inventing stats
1. **Strict data-only input**: `computeMatchStats()` builds exact batting, bowling, extras, fall-of-wickets, over-by-over, and last-12-balls JSON directly from MongoDB `balls` records. Commentary receives only that single ball's facts.
2. **Constrained prompting & refusal rule**: The system instruction forbids guessing or extrapolating and mandates explicit refusal when data is missing.
3. **Post-generation numeric verification**: Before returning commentary, innings summaries, or Ask answers, `verifyGroundedNumbers()` parses every numeric token in the LLM output and checks it against the exact + derived number set from the supplied match JSON. Any ungrounded number triggers a deterministic fallback built directly from the DB stats (`stats-engine-verified` / `template-verified`).

### 3. What breaks first at 100,000 concurrent fans
1. **Node event-loop / outbound WS fan-out & memory**: Sending JSON frames to 100k sockets from one process saturates CPU (JSON serialization × 100k) and file descriptors/RAM. *Fix*: horizontal WS gateway pods behind an L7 load balancer, pre-serialize each ball frame once per shard, and use Redis pub/sub (or Kafka/NATS) with edge fan-out.
2. **MongoDB replay storm on reconnect**: If 100k fans drop during a cellular blip and reconnect with `since=N`, querying MongoDB for `Ball.find({ seq: { $gt: N } })` 100k times creates a thundering herd. *Fix*: serve recent balls from an in-memory / Redis ring buffer (last ~100–200 balls), use jittered exponential backoff on clients, and index reads via read replicas.
3. **Unbounded `PushSubscription` broadcast & LLM API rate limits**: Sending 100k sequential/batch Web Push requests inside the simulator process slows down the node process, and per-user Gemini calls hit quotas immediately. *Fix*: offload push fan-out to a dedicated queue/worker pool, cache commentary once per ball (already done), and keep deterministic fallbacks for Ask/Moderation under load.
4. **Demo match write/storage growth**: `MAX_STORED_BALLS` keeps the active `demo` collection bounded (`1800` balls), and free-tier hosts spin down on idle — production requires an always-on instance and cold-storage archiving for historical matches.

---

## Deployment

- **Backend**: [render.yaml](render.yaml) configures `krikbuzz-live-api` (`rootDir: server`, health check `/api/health`). Note that Render `free` plans sleep on idle; upgrade to Starter or keep-alive ping to keep `demo` continuously live.
- **Frontend**: [client/vercel.json](client/vercel.json) handles SPA rewrites. Set `VITE_API_BASE` and `VITE_WS_URL` in Vercel to point to the deployed API origin, and set `CORS_ORIGIN` on the backend to your Vercel URL.
