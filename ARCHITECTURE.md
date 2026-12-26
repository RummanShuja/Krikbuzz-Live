# Architecture

This doc covers how I put Krikbuzz Live together, how the data is modeled, how reconnect catch-up and AI guardrails work, and the main trade-offs I made.

## System Diagram

```mermaid
flowchart LR
  Client["React + Vite PWA"] -->|REST + Bearer JWT| API["Express API"]
  Client <-->|"WebSocket /ws?matchId=demo&since=seq"| WS["WS Hub"]
  API --> Mongo[("MongoDB")]
  WS --> Mongo
  API <--> Redis[("Redis Pub/Sub + Locks + Rate Limits")]
  WS <--> Redis
  Sim["Ball Simulator (leader-locked)"] -->|write ball + scoreboard| Mongo
  Sim -->|publish event| Redis
  Sim -->|async commentary & summary| Gemini["Gemini Interactions API"]
  API -->|moderation & Ask Q&A| Gemini
  Sim -->|wicket alerts| Push["Web Push (VAPID)"]
```

## Data Model (MongoDB)

- **users**: `email` (unique, lowercase), `passwordHash`, `name`, `role` (`fan` | `admin`). Responses go through `toSafeJSON()`, so password hashes never leave the server.
- **matches**: `matchId` (unique, e.g. `demo`), teams metadata, `status` (`live` | `innings_break` | `completed`), `currentInnings`, `cycleNumber`, `lastSeq` (monotonically increasing forever across cycles), `target`, `resultText`, `autoSimulate`, `liveState` snapshot for fast reads, `inningsSummaries`, and `scoredOvers` (used for atomic over-scoring guards).
- **balls**: `matchId`, `seq`, `cycleNumber`, `innings`, `over` (1-indexed), `ballInOver`, `displayOver`, `striker`, `nonStriker`, `bowler`, `runsBatter`, `runsExtras`, `runsTotal`, `extraType`, `isLegalBall`, `isWicket`, `wicketType`, `dismissedPlayer`, `dismissalText`, `eventLabel`, `commentary`, `commentaryPending`, `scoreboardSnapshot`.
  - Unique index: `{ matchId: 1, seq: 1 }`
  - Query index: `{ matchId: 1, cycleNumber: 1, innings: 1, over: 1 }`
- **predictions**: `matchId`, `cycleNumber`, `userId`, `userName`, `innings`, `over`, `bucket` (`0-5` | `6-10` | `11+`), `status` (`pending` | `scored`), `actualRuns`, `actualBucket`, `points`, `hitType`.
  - Unique index: `{ matchId: 1, cycleNumber: 1, userId: 1, innings: 1, over: 1 }` so one fan can never submit two predictions for the same over.
  - Scoring index: `{ matchId: 1, status: 1, cycleNumber: 1, innings: 1, over: 1 }`
- **chatmessages**: `matchId`, `userId`, `userName`, `userRole`, `text` (max 300).
  - Index: `{ matchId: 1, createdAt: -1 }`
- **pushsubscriptions**: `endpoint` (unique), `keys: { p256dh, auth }`, `userId` (nullable), `matchId`.

I keep the `demo` match cycling automatically once a 5-over T5 match finishes, while never resetting `lastSeq`. After `lastSeq` passes `1800`, old balls are pruned on cycle resets so Atlas storage stays bounded while still keeping a generous catch-up window.

## Realtime Fan-out & Reconnect Replay

When a client opens `/ws?matchId=<id>&since=<seq>` (in [server/src/ws/server.js](server/src/ws/server.js)):

1. I register `close` and `error` cleanup handlers before doing any `await`, so fast disconnects never leak pub/sub listeners.
2. I subscribe to the match's pub/sub channel and start buffering incoming live events in memory **before** querying MongoDB.
3. I query MongoDB for all balls with `seq > since` sorted ascending, projecting out `scoreboardSnapshot` to keep frames small.
4. I send the missed historical balls in order and advance `lastSentSeq`.
5. I flush the buffered events synchronously (no `await` in between), dropping any ball with `seq <= lastSentSeq`.
6. I flip `catchingUp = false` and send `sync_complete`.

Because step 5 and step 6 run synchronously inside the event loop, no live ball can sneak between the DB replay and live streaming, and clients never see duplicates. On the client ([client/src/hooks/useMatchStream.js](client/src/hooks/useMatchStream.js)), I store `lastSeq` in a ref and `localStorage`, reconnect with exponential backoff up to 15s, and refresh the scoreboard snapshot after `sync_complete` if missed balls were replayed.

## Predictions Locking & Scoring

- Locking checks happen server-side on `POST /api/matches/:id/predictions`: I reject completed matches, past innings, any over where `currentOverStarted >= over`, and any over with an existing ball in MongoDB.
- After inserting the prediction, I run a quick follow-up `Ball.exists(...)` check and delete the prediction if the over started mid-request.
- Duplicate submissions are blocked by the compound unique index (`E11000` -> `409`).
- When an over completes (6 legal balls) or an innings ends, `scoreOverIdempotently` atomically pushes `${cycleNumber}-${innings}-${over}` into `match.scoredOvers` using `$ne` + `$addToSet`. Only the winning caller scores pending predictions (`10` exact, `3` adjacent, `0` miss) and broadcasts `leaderboard_update`.

## Chat Rate Limiting & Moderation

- Rate limiting runs **before** AI moderation so spammers cannot burn Gemini quota.
- With Redis configured, I use a Lua sorted-set sliding window (`5` messages per `10s` per user) so the check and insert are atomic across instances. If Redis is missing or drops, it falls back to an in-memory sliding window.
- Moderation runs a fast local profanity/slur regex (with basic leetspeak normalization) first, then calls Gemini with a JSON schema (`allowed`, `reason`). Blocked messages return HTTP `422` and are never persisted or broadcast.

## AI Grounding & Fallbacks

- **Commentary**: Runs fire-and-forget after the live ball frame is already published. Gemini only receives that single delivery's JSON facts.
- **Innings summaries & Ask the match**: `computeMatchStats()` builds exact batting, bowling, extras, fall-of-wickets, over-by-over, and last-12-balls JSON straight from stored `Ball` documents.
- **Numeric verification**: Before returning Gemini's text for commentary, summaries, or Q&A, `verifyGroundedNumbers()` extracts every numeric token in the output and checks it against the exact and derived numbers present in the supplied match JSON. If the model invents a number, I discard it and return a deterministic template or stats-engine answer instead.
- **Refusals**: The system prompt instructs Gemini to refuse questions the data cannot answer (weather, predictions, career stats, etc.), and the deterministic fallback also matches out-of-scope topics with an explicit refusal message.
- **Model rotation**: Requests try each model in `GEMINI_MODELS` in order with per-model timeouts and a 60s cooldown on `429`/`404`/quota errors.

## Trade-offs & What Breaks First at 100k Fans

**Trade-offs I chose**
- I kept MongoDB for persistence instead of introducing Postgres migrations because `match.liveState` and ball documents fit naturally as JSON documents and Atlas free tier is quick to keep running.
- I cache commentary once per ball and generate it asynchronously, which avoids per-viewer LLM costs and guarantees commentary latency never blocks the scoreboard.
- Redis is optional with in-memory fallbacks so local dev stays simple, while production multi-instance deployments still get cross-node pub/sub, shared rate limiting, and leader election for the simulator.

**What breaks first at 100,000 concurrent fans**
1. **Single-process WS fan-out**: Serializing JSON and pushing to 100k sockets in one Node process will hit CPU, memory, and file descriptor limits first. I would split WS gateways into multiple pods behind a load balancer, pre-serialize each ball frame once per shard, and keep Redis pub/sub (or Kafka/NATS) as the fan-out bus.
2. **MongoDB reconnect storm**: If a brief network blip drops tens of thousands of mobile users at once and they all reconnect with `since=N`, MongoDB gets hammered with `Ball.find({ seq: { $gt: N } })`. I would put the last ~200 balls in a Redis/in-memory ring buffer so catch-up rarely touches MongoDB, and add jitter to client reconnect backoff.
3. **Web Push & AI limits**: Sending 100k push notifications from the simulator process would slow it down, and per-user Gemini Ask/Moderation calls would quickly hit rate limits. I would push notifications onto a background queue/worker pool, cache common Ask answers per `seq`, and lean on local moderation + stats-engine fallbacks when quotas run tight.
4. **Hosting tiers**: Free-tier services sleep when idle and throttle CPU/connections, so production needs always-on nodes and cold-storage archiving for finished matches.
