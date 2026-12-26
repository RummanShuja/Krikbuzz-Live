# Krikbuzz Live

I built Krikbuzz Live as a mobile-first live cricket match centre. The backend runs an always-live demo match (`demo`) that bowls a ball every 2.6 seconds, saves every ball in MongoDB with an ever-increasing `seq`, pushes updates over WebSockets, lets fans predict upcoming overs and chat in real time, and uses Gemini for commentary, chat moderation, innings summaries, and match Q&A.

For the system diagram, MongoDB schema, and scaling trade-offs, see [ARCHITECTURE.md](ARCHITECTURE.md).

## Feature Status

| Feature | Status | Notes |
| --- | --- | --- |
| Auth & roles (`fan`, `admin`) | Done | JWT Bearer auth, bcrypt password hashes, signup always forces `role: "fan"`, admin-only simulate endpoint, rate-limited auth routes |
| Live scoreboard & ball feed | Done | Exact runs, wickets, legal-ball overs, run rate, active batters/bowler, extras, and fall of wickets derived from stored balls |
| Realtime WebSocket + reconnect catch-up | Done | `/ws?matchId=<id>&since=<seq>` buffers live events while replaying missed balls from MongoDB in ascending order with `seq` deduplication |
| Over predictions & live leaderboard | Done | Buckets `0-5`, `6-10`, `11+`, locked when the over starts, unique index blocks duplicates, scored once per over (`10` exact / `3` adjacent / `0` miss) |
| Fan chat | Done | Realtime per-match chat, `5` messages / `10s` sliding-window limit (`429`), local + Gemini moderation (`422`) |
| AI commentary | Done | One line per ball generated asynchronously so it never slows down the live feed |
| Ask the match | Done | Answers questions strictly from stored MongoDB match data, rejects ungrounded numbers, refuses out-of-scope questions |
| UI & accessibility | Done | Responsive mobile-first layout, light/dark theme, skeleton/empty/offline/error states, arrow-key tabs, focus-trapped modal, skip link, reduced-motion support |
| Redis multi-instance scaling | Done | Pub/sub fan-out across instances, distributed leader lock (`krikbuzz:sim:leader`), per-match mutex (`krikbuzz:lock:sim:<matchId>`) |
| AI innings summary | Done | 3 grounded highlights emitted when each innings ends |
| Wicket push notifications | Done | Web Push (`web-push` + `client/public/push-sw.js`); requires VAPID keys in server `.env` |
| Offline PWA scorecard | Done | `vite-plugin-pwa` caches static assets only (`NetworkOnly` for `/api` and `/ws`), latest scorecard cached in `localStorage` |
| Voice "Ask the match" | Done | Uses browser Web Speech API with text fallback when unsupported |

## API & WebSocket Contract

| Endpoint | Auth | Behavior |
| --- | --- | --- |
| `GET /api/health` | Public | Returns `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` -> `201 { token, user }` (always creates `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` -> `200 { token, user }` |
| `GET /api/auth/me` | Bearer | Returns the current signed-in user |
| `GET /api/matches` | Public | Returns `{ matches: [...] }` including `demo` |
| `GET /api/matches/:id` | Public | Returns `{ match }` scoreboard snapshot |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls: [...] }` with `seq > since` in ascending order |
| `GET /api/matches/:id/summaries` | Public | Returns innings summaries for the active cycle |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Sends `type: "ball"` frames with increasing integer `seq`, replays missed balls before live ones, ends replay with `sync_complete` |
| `GET /api/matches/:id/predictions/me` | Bearer | Returns my predictions for the active cycle |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`); `409` if locked or duplicate |
| `GET /api/matches/:id/leaderboard` | Public | Returns `{ leaderboard: [...] }` without exposing emails |
| `GET /api/matches/:id/chat` | Public | Returns latest 50 chat messages for the match |
| `POST /api/matches/:id/chat` | Bearer | `{ text }`; `422` if blocked by moderation, `429` over 5 msgs / 10s |
| `POST /api/matches/:id/ask` | Public | `{ question }` -> `{ answer, source }` |
| `POST /api/matches/:id/simulate` | Admin | `401` unauthenticated, `403` for fan, `200` for admin (`action`: `step`, `toggle`, `reset`) |
| `GET /api/push/vapid-public-key` | Public | Returns whether push is enabled and the public VAPID key |
| `POST /api/push/subscribe` | Optional | Saves a Web Push subscription |
| `DELETE /api/push/subscribe` | Optional | Removes a Web Push subscription (auth required if owned by a user) |

## Local Setup

I used Node 20+, React 18 + Vite, Express, MongoDB, and optional Redis, Gemini, and VAPID keys.

### 1. Server

```bash
cd server
npm install
cp .env.example .env
npm run dev
```

Fill in `MONGODB_URI`, `JWT_SECRET`, and `ADMIN_PASSWORD` in `server/.env`. Redis, Gemini, and VAPID are optional: without Redis the server falls back to in-memory pub/sub and rate limiting, without Gemini it falls back to deterministic commentary/summaries/Q&A and local profanity checks, and without VAPID keys push notifications stay disabled.

### 2. Client

```bash
cd client
npm install
npm run dev
```

Vite runs on `http://localhost:5173` and proxies `/api` and `/ws` to `http://localhost:4000`.

### 3. Production Client Build

```bash
cd client
npm run build
```

This builds `dist/` with the PWA manifest, `sw.js`, and `push-sw.js`.

## Environment Variables (`.env.example`)

Templates live in [server/.env.example](server/.env.example) and [client/.env.example](client/.env.example).

**Server (`server/.env.example`)**

| Variable | Required | What it does |
| --- | --- | --- |
| `PORT` | No | HTTP/WS port (default `4000`) |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes in prod | Secret used to sign JWT tokens; startup fails in `production` if missing or default |
| `ADMIN_EMAIL` | No | Email for the seeded admin account (default `admin@krikbuzz.live`) |
| `ADMIN_PASSWORD` | For admin | Password for the seeded admin account (use at least 8 characters) |
| `REDIS_URL` | No | Enables Redis pub/sub, Lua rate limiter, and simulator leader lock |
| `GEMINI_API_KEY` | No | Enables Gemini commentary, moderation, innings summaries, and Q&A |
| `GEMINI_MODELS` | No | Comma-separated fallback list (`gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-4-hydrogen,gemma-4-31b-it`) |
| `VAPID_PUBLIC_KEY` | No | Public key for Web Push wicket alerts |
| `VAPID_PRIVATE_KEY` | No | Private key for Web Push wicket alerts |
| `VAPID_SUBJECT` | No | Contact URI sent with Web Push requests (`mailto:...`) |
| `CORS_ORIGIN` | No | Allowed frontend origin(s), comma-separated |
| `SIMULATOR_ENABLED` | No | Set `false` on secondary instances to disable the simulator loop |
| `SIM_INTERVAL_MS` | No | Time between simulated balls (default `2600` ms) |
| `SIM_CYCLE_PAUSE_MS` | No | Pause after a completed match before starting the next cycle (default `2800` ms) |
| `INSTANCE_ID` | No | Identifier used for logs and Redis lock ownership |

**Client (`client/.env.example`)**

| Variable | Required | What it does |
| --- | --- | --- |
| `VITE_API_BASE` | Prod | Backend API origin (leave empty in dev to use Vite proxy) |
| `VITE_WS_URL` | No | Optional explicit WebSocket URL; otherwise derived from `VITE_API_BASE` or `window.location` |

## Test Logins

- **Admin**: Seeded automatically on server startup from `ADMIN_EMAIL` (default `admin@krikbuzz.live`) and `ADMIN_PASSWORD` in `server/.env`. Use this account to test `POST /api/matches/demo/simulate` and the admin controls in the header (`Sim Ball`, pause/resume, reset).
- **Fan**: Open the app and click **Sign In -> Sign Up**, or call `POST /api/auth/signup` with any email, password (6+ chars), and display name. Signup always creates a `fan` account even if the payload sends `role: "admin"`.

I keep real credentials out of git, so set your own `ADMIN_PASSWORD` in `server/.env` (and in Render env vars when deploying).

## Running Tests

### Unit, WebSocket & contract tests (no live DB needed)

```bash
cd server
npm test
```

These cover overs/run-rate math, prediction buckets and scoring, local moderation, `S. Yadav` / `K. Yadav` Q&A checks, Gemini JSON schema formatting and model fallback, invented-number checks, sliding-window rate limits, WS replay without gaps or duplicates, 50 concurrent WS clients (< 1s fan-out), and the Express API contract.

### Live contract & 50-client load tests

With the server running (in bash/macOS/Linux; on Windows PowerShell, set `$env:BASE_URL="..."`, `$env:ADMIN_EMAIL="..."`, `$env:ADMIN_PASSWORD="..."` first):

```bash
cd server
BASE_URL=http://localhost:4000 ADMIN_EMAIL=admin@krikbuzz.live ADMIN_PASSWORD=... npm run test:contract
BASE_URL=http://localhost:4000 CLIENTS=50 npm run test:load
```

### Two-instance Redis pub/sub test

With two server instances pointed at the same `MONGODB_URI` and `REDIS_URL`:

```bash
PORT=4001 INSTANCE_ID=api-a SIMULATOR_ENABLED=true npm start
PORT=4002 INSTANCE_ID=api-b SIMULATOR_ENABLED=false npm start
```

Then run:

```bash
cd server
INSTANCE_A_URL=http://localhost:4001 INSTANCE_B_URL=http://localhost:4002 \
  ADMIN_EMAIL=admin@krikbuzz.live ADMIN_PASSWORD=... npm run test:scale
```

## Deployment

- **Backend (Render)**: [render.yaml](render.yaml) sets up `krikbuzz-live-api` with `rootDir: server` and health check `/api/health`. Free instances sleep when idle, so use Starter or a keep-alive ping if you want `demo` running 24/7.
- **Frontend (Vercel)**: [client/vercel.json](client/vercel.json) handles SPA rewrites. Set `VITE_API_BASE` (and optionally `VITE_WS_URL`) to your backend URL, and add your Vercel origin to `CORS_ORIGIN` on the backend.

## AI Usage Log

**Inside the app (Gemini via `@google/genai` Interactions API)**
- Ball-by-ball commentary generated asynchronously after each ball is already broadcast.
- Chat moderation run after the local profanity filter and before persisting/broadcasting a message.
- Innings summary generation (3 highlights) when an innings ends, using JSON schema `response_format`.
- "Ask the match" Q&A grounded strictly in match stats computed from MongoDB, with a numeric check that falls back to the stats engine if the model outputs any number not present in the match JSON.

**During development**
- I used an AI coding assistant to help check my code structure, draft unit/integration tests, verify `@google/genai` Interactions API parameters, and debug edge cases like race conditions in WebSocket catch-up and prediction locking. I reviewed, adjusted, and ran the app, tests, and build myself.
