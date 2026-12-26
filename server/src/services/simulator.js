import { env } from '../config/env.js';
import { getRedisClients } from '../config/redis.js';
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { Prediction } from '../models/Prediction.js';
import {
  buildBallLabel,
  buildScoreboardSnapshot,
  computeInningsStatsFromBalls,
  formatOvers,
  getBucket,
  scorePrediction,
} from './cricket.js';
import { generateCommentary, generateInningsSummary } from './gemini.js';
import { publishMatchEvent } from './pubsub.js';
import { sendWicketNotification } from './push.js';

const DEMO_MATCH_ID = 'demo';
const MAX_STORED_BALLS = 1800;

const RELEASE_LOCK_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

const RENEW_LOCK_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0
`;

async function acquireRedisLock(key, token, ttlMs) {
  const { pub, ready } = getRedisClients();
  if (!ready || !pub) return 'no-redis';
  try {
    const res = await pub.set(key, token, 'PX', ttlMs, 'NX');
    return res === 'OK' ? 'acquired' : 'busy';
  } catch {
    return 'no-redis';
  }
}

async function renewRedisLock(key, token, ttlMs) {
  const { pub, ready } = getRedisClients();
  if (!ready || !pub) return false;
  try {
    const res = await pub.eval(RENEW_LOCK_LUA, 1, key, token, String(ttlMs));
    return Number(res) === 1;
  } catch {
    return false;
  }
}

async function releaseRedisLock(key, token) {
  const { pub, ready } = getRedisClients();
  if (!ready || !pub) return;
  try {
    await pub.eval(RELEASE_LOCK_LUA, 1, key, token);
  } catch {
    // Lock expires automatically via TTL
  }
}

async function withDistributedMatchLock(matchId, task, { waitForLock = false, timeoutMs = 4000 } = {}) {
  const lockKey = `krikbuzz:lock:sim:${matchId}`;
  const token = `${env.instanceId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  const lockTtlMs = 8000;

  return withMatchLock(matchId, async () => {
    const deadline = Date.now() + timeoutMs;
    let status = await acquireRedisLock(lockKey, token, lockTtlMs);

    while (status === 'busy' && waitForLock && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 80));
      status = await acquireRedisLock(lockKey, token, lockTtlMs);
    }

    if (status === 'busy') {
      return { skipped: true, reason: 'distributed_lock_busy' };
    }

    try {
      return await task();
    } finally {
      if (status === 'acquired') {
        await releaseRedisLock(lockKey, token);
      }
    }
  });
}

const DEMO_TEAMS = [
  {
    code: 'IND',
    name: 'India Champions',
    color: '#3B82F6',
    accent: '#60A5FA',
    players: [
      'R. Sharma',
      'V. Kohli',
      'S. Gill',
      'S. Yadav',
      'H. Pandya',
      'R. Pant',
      'R. Jadeja',
      'A. Patel',
      'J. Bumrah',
      'M. Siraj',
      'K. Yadav',
    ],
    bowlers: ['J. Bumrah', 'M. Siraj', 'A. Patel', 'K. Yadav', 'H. Pandya'],
  },
  {
    code: 'AUS',
    name: 'Australia XI',
    color: '#F59E0B',
    accent: '#FBBF24',
    players: [
      'T. Head',
      'D. Warner',
      'M. Marsh',
      'S. Smith',
      'G. Maxwell',
      'M. Stoinis',
      'J. Inglis',
      'P. Cummins',
      'M. Starc',
      'A. Zampa',
      'J. Hazlewood',
    ],
    bowlers: ['M. Starc', 'P. Cummins', 'J. Hazlewood', 'A. Zampa', 'G. Maxwell'],
  },
];

// Per-match async mutex so auto-simulator and admin manual triggers never interleave
const matchLocks = new Map();
let simulatorTimer = null;

function withMatchLock(matchId, task) {
  const previous = matchLocks.get(matchId) || Promise.resolve();
  const next = previous.then(task, task).catch((err) => {
    console.error(`[simulator] Error advancing match ${matchId}:`, err);
    throw err;
  });
  matchLocks.set(
    matchId,
    next.catch(() => {})
  );
  return next;
}

function createInitialInningsState(teams, inningsNum) {
  const battingTeamIndex = inningsNum === 1 ? 0 : 1;
  const bowlingTeamIndex = battingTeamIndex === 0 ? 1 : 0;
  const battingTeam = teams[battingTeamIndex];
  const bowlingTeam = teams[bowlingTeamIndex];

  return {
    battingTeamIndex,
    bowlingTeamIndex,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    currentOverStarted: 0,
    overBallCounts: {},
    nextBatterIndex: 2,
    bowlerIndex: 0,
    striker: { name: battingTeam.players[0], runs: 0, balls: 0, fours: 0, sixes: 0 },
    nonStriker: { name: battingTeam.players[1], runs: 0, balls: 0, fours: 0, sixes: 0 },
    bowler: { name: bowlingTeam.bowlers[0], legalBalls: 0, runs: 0, wickets: 0 },
    batterStats: {},
    bowlerStats: {},
    thisOver: [],
    thisOverNumber: 1,
    inningsScores: [],
  };
}

function saveBatterStat(state, batter) {
  if (!batter) return;
  if (!state.batterStats) state.batterStats = {};
  state.batterStats[batter.name] = { ...batter };
}

function saveBowlerStat(state, bowler) {
  if (!bowler) return;
  if (!state.bowlerStats) state.bowlerStats = {};
  state.bowlerStats[bowler.name] = { ...bowler };
}

function getOrInitBatter(state, name) {
  return state.batterStats?.[name]
    ? { ...state.batterStats[name] }
    : { name, runs: 0, balls: 0, fours: 0, sixes: 0 };
}

function getOrInitBowler(state, name) {
  return state.bowlerStats?.[name]
    ? { ...state.bowlerStats[name] }
    : { name, legalBalls: 0, runs: 0, wickets: 0 };
}

function rollDeliveryOutcome(striker, nonStriker, bowler, bowlingTeam) {
  const r = Math.random();

  // Weighted cricket delivery model giving realistic scores & frequent prediction buckets
  if (r < 0.25) {
    return { runsBatter: 0, runsExtras: 0, extraType: null, isLegalBall: true, isWicket: false };
  }
  if (r < 0.52) {
    return { runsBatter: 1, runsExtras: 0, extraType: null, isLegalBall: true, isWicket: false };
  }
  if (r < 0.63) {
    return { runsBatter: 2, runsExtras: 0, extraType: null, isLegalBall: true, isWicket: false };
  }
  if (r < 0.65) {
    return { runsBatter: 3, runsExtras: 0, extraType: null, isLegalBall: true, isWicket: false };
  }
  if (r < 0.80) {
    return { runsBatter: 4, runsExtras: 0, extraType: null, isLegalBall: true, isWicket: false };
  }
  if (r < 0.88) {
    return { runsBatter: 6, runsExtras: 0, extraType: null, isLegalBall: true, isWicket: false };
  }
  if (r < 0.935) {
    const types = ['bowled', 'caught', 'lbw', 'caught behind', 'run out'];
    const wicketType = types[Math.floor(Math.random() * types.length)];
    const fielder =
      bowlingTeam.players.find((p) => p !== bowler.name) || bowlingTeam.players[0] || 'fielder';
    let dismissalText = '';
    if (wicketType === 'bowled') dismissalText = `${striker.name} b ${bowler.name}`;
    else if (wicketType === 'lbw') dismissalText = `${striker.name} lbw b ${bowler.name}`;
    else if (wicketType === 'caught behind') dismissalText = `${striker.name} c wk b ${bowler.name}`;
    else if (wicketType === 'run out') dismissalText = `${striker.name} run out (${fielder})`;
    else dismissalText = `${striker.name} c ${fielder} b ${bowler.name}`;

    return {
      runsBatter: 0,
      runsExtras: 0,
      extraType: null,
      isLegalBall: true,
      isWicket: true,
      wicketType,
      dismissedPlayer: striker.name,
      dismissalText,
    };
  }
  if (r < 0.97) {
    return { runsBatter: 0, runsExtras: 1, extraType: 'wide', isLegalBall: false, isWicket: false };
  }
  const nbBatRuns = Math.random() < 0.45 ? 0 : Math.random() < 0.72 ? 1 : Math.random() < 0.92 ? 4 : 6;
  return {
    runsBatter: nbBatRuns,
    runsExtras: 1,
    extraType: 'noball',
    isLegalBall: false,
    isWicket: false,
  };
}

export async function getLeaderboard(matchId) {
  const rows = await Prediction.aggregate([
    { $match: { matchId, status: 'scored' } },
    {
      $group: {
        _id: '$userId',
        userName: { $last: '$userName' },
        totalPoints: { $sum: '$points' },
        exactHits: { $sum: { $cond: [{ $eq: ['$hitType', 'exact'] }, 1, 0] } },
        adjacentHits: { $sum: { $cond: [{ $eq: ['$hitType', 'adjacent'] }, 1, 0] } },
        predictionsCount: { $sum: 1 },
      },
    },
    {
      $lookup: {
        from: 'users',
        localField: '_id',
        foreignField: '_id',
        as: 'userDoc',
      },
    },
    {
      $addFields: {
        currentName: { $ifNull: [{ $arrayElemAt: ['$userDoc.name', 0] }, '$userName'] },
      },
    },
    { $sort: { totalPoints: -1, exactHits: -1, adjacentHits: -1, currentName: 1, _id: 1 } },
    { $limit: 50 },
  ]);

  return rows.map((row, idx) => {
    const userId = row._id.toString();
    const userTag = `#${userId.slice(-4)}`;
    return {
      rank: idx + 1,
      userId,
      userName: row.currentName || row.userName,
      userTag,
      totalPoints: row.totalPoints,
      exactHits: row.exactHits,
      adjacentHits: row.adjacentHits,
      predictionsCount: row.predictionsCount,
    };
  });
}

async function scoreOverIdempotently(matchId, cycleNumber, innings, over) {
  const scoreKey = `${cycleNumber}-${innings}-${over}`;

  // Atomic guard: only the first caller adds scoreKey and proceeds to score
  const locked = await Match.findOneAndUpdate(
    { matchId, scoredOvers: { $ne: scoreKey } },
    { $addToSet: { scoredOvers: scoreKey } },
    { new: true, projection: { matchId: 1 } }
  );

  if (!locked) {
    return null;
  }

  const overBalls = await Ball.find({ matchId, cycleNumber, innings, over }).lean();
  if (overBalls.length === 0) {
    return null;
  }

  const actualRuns = overBalls.reduce((sum, b) => sum + (b.runsTotal || 0), 0);
  const actualBucket = getBucket(actualRuns);

  const pending = await Prediction.find({
    matchId,
    cycleNumber,
    innings,
    over,
    status: 'pending',
  });

  let scoredCount = 0;
  const now = new Date();

  for (const pred of pending) {
    const { points, hitType } = scorePrediction(pred.bucket, actualBucket);
    const updated = await Prediction.updateOne(
      { _id: pred._id, status: 'pending' },
      {
        $set: {
          status: 'scored',
          actualRuns,
          actualBucket,
          points,
          hitType,
          scoredAt: now,
        },
      }
    );
    if (updated.modifiedCount > 0) scoredCount += 1;
  }

  const leaderboard = await getLeaderboard(matchId);
  await publishMatchEvent(matchId, {
    type: 'leaderboard_update',
    matchId,
    cycleNumber,
    innings,
    over,
    actualRuns,
    actualBucket,
    scoredCount,
    leaderboard,
  });

  return { actualRuns, actualBucket, scoredCount, leaderboard };
}

async function generateAndBroadcastInningsSummary(matchSnapshot, cycleNumber, inningsNumber) {
  try {
    const balls = await Ball.find({
      matchId: matchSnapshot.matchId,
      cycleNumber,
    })
      .sort({ seq: 1 })
      .lean();

    const stats = computeInningsStatsFromBalls(matchSnapshot, balls, inningsNumber);
    const generated = await generateInningsSummary(stats);

    const summaryRecord = {
      cycleNumber,
      innings: inningsNumber,
      battingTeam: stats.battingTeam,
      battingCode: stats.battingCode,
      bowlingTeam: stats.bowlingTeam,
      runs: stats.totalRuns,
      wickets: stats.wickets,
      overs: stats.overs,
      runRate: stats.runRate,
      headline: generated.headline,
      highlights: generated.highlights,
      source: generated.source,
      createdAt: new Date(),
    };

    const saved = await Match.findOneAndUpdate(
      {
        matchId: matchSnapshot.matchId,
        inningsSummaries: {
          $not: { $elemMatch: { cycleNumber, innings: inningsNumber } },
        },
      },
      { $push: { inningsSummaries: summaryRecord } },
      { new: true, projection: { matchId: 1 } }
    );

    if (saved) {
      await publishMatchEvent(matchSnapshot.matchId, {
        type: 'innings_summary',
        matchId: matchSnapshot.matchId,
        summary: summaryRecord,
      });
    }
  } catch (err) {
    console.warn(`[simulator] Failed to generate innings summary for ${matchSnapshot.matchId}:`, err.message);
  }
}

async function fireCommentaryAsync(matchId, ballDoc) {
  try {
    const { text } = await generateCommentary(ballDoc);
    await Ball.updateOne(
      { matchId, seq: ballDoc.seq },
      { $set: { commentary: text, commentaryPending: false } }
    );
    await publishMatchEvent(matchId, {
      type: 'commentary',
      matchId,
      seq: ballDoc.seq,
      commentary: text,
    });
  } catch (err) {
    console.warn(`[simulator] Async commentary failed for seq ${ballDoc.seq}:`, err.message);
  }
}

export async function ensureDemoMatch() {
  const existing = await Match.findOne({ matchId: DEMO_MATCH_ID });
  if (existing) {
    return existing;
  }

  const liveState = createInitialInningsState(DEMO_TEAMS, 1);
  try {
    const created = await Match.create({
      matchId: DEMO_MATCH_ID,
      title: 'India Champions vs Australia XI',
      shortTitle: 'IND vs AUS',
      venue: 'M. Chinnaswamy Stadium, Bengaluru',
      format: 'T5 Live',
      tossText: 'IND won the toss and elected to bat first',
      maxOversPerInnings: 5,
      isDemo: true,
      autoSimulate: true,
      status: 'live',
      currentInnings: 1,
      cycleNumber: 1,
      lastSeq: 0,
      target: null,
      resultText: '',
      teams: DEMO_TEAMS,
      liveState,
      inningsSummaries: [],
      scoredOvers: [],
    });

    console.log('[simulator] Seeded always-live "demo" match.');
    return created;
  } catch (err) {
    if (err?.code === 11000) {
      return Match.findOne({ matchId: DEMO_MATCH_ID });
    }
    throw err;
  }
}

export async function resetMatchCycle(matchId, { preserveLastSeq = true } = {}) {
  return withDistributedMatchLock(
    matchId,
    async () => {
    const match = await Match.findOne({ matchId });
    if (!match) {
      const err = new Error(`Match "${matchId}" not found.`);
      err.status = 404;
      throw err;
    }

    const nextCycle = (match.cycleNumber || 1) + 1;
    const freshState = createInitialInningsState(match.teams, 1);

    const update = {
      status: 'live',
      currentInnings: 1,
      cycleNumber: nextCycle,
      cycleCompletedAt: null,
      target: null,
      resultText: '',
      liveState: freshState,
      scoredOvers: [],
    };

    if (!preserveLastSeq) {
      update.lastSeq = 0;
    }

    const updated = await Match.findOneAndUpdate(
      { matchId },
      { $set: update },
      { new: true }
    );

    // Keep Atlas storage bounded while preserving the last 1,800 balls for catch-up replay
    if (updated.lastSeq > MAX_STORED_BALLS) {
      await Ball.deleteMany({ matchId, seq: { $lte: updated.lastSeq - MAX_STORED_BALLS } });
    }

    // Keep only recent cycle summaries so match document stays compact
    if (updated.inningsSummaries.length > 6) {
      await Match.updateOne(
        { matchId },
        { $set: { inningsSummaries: updated.inningsSummaries.slice(-4) } }
      );
    }

    const scoreboard = buildScoreboardSnapshot(updated);
    await publishMatchEvent(matchId, {
      type: 'match_reset',
      matchId,
      cycleNumber: nextCycle,
      scoreboard,
    });

    return updated;
    },
    { waitForLock: true }
  );
}

export async function advanceBall(matchId, { fromAutoTimer = false } = {}) {
  return withDistributedMatchLock(
    matchId,
    async () => {
    let match = await Match.findOne({ matchId });
    if (!match) {
      const err = new Error(`Match "${matchId}" not found.`);
      err.status = 404;
      throw err;
    }

    // Handle completed match cycling cleanly for always-live demo
    if (match.status === 'completed') {
      if (fromAutoTimer && match.cycleCompletedAt) {
        const elapsed = Date.now() - new Date(match.cycleCompletedAt).getTime();
        if (elapsed < env.simCyclePauseMs) {
          return { skipped: true, reason: 'cycle_pause', match: buildScoreboardSnapshot(match) };
        }
      }
      const nextCycle = (match.cycleNumber || 1) + 1;
      const freshState = createInitialInningsState(match.teams, 1);
      // NEVER reset lastSeq — strictly monotonically increasing forever
      match = await Match.findOneAndUpdate(
        { matchId },
        {
          $set: {
            status: 'live',
            currentInnings: 1,
            cycleNumber: nextCycle,
            cycleCompletedAt: null,
            target: null,
            resultText: '',
            liveState: freshState,
            scoredOvers: [],
          },
        },
        { new: true }
      );

      if (match.lastSeq > MAX_STORED_BALLS) {
        await Ball.deleteMany({ matchId, seq: { $lte: match.lastSeq - MAX_STORED_BALLS } });
      }
      if (match.inningsSummaries.length > 6) {
        await Match.updateOne(
          { matchId },
          { $set: { inningsSummaries: match.inningsSummaries.slice(-4) } }
        );
      }

      await publishMatchEvent(matchId, {
        type: 'match_reset',
        matchId,
        cycleNumber: nextCycle,
        scoreboard: buildScoreboardSnapshot(match),
      });
    }

    const cycleNumber = match.cycleNumber || 1;
    const innings = match.currentInnings || 1;
    const maxOvers = match.maxOversPerInnings || 5;
    const totalLegalLimit = maxOvers * 6;
    const ls = structuredClone(match.liveState || createInitialInningsState(match.teams, innings));

    const battingTeam = match.teams[ls.battingTeamIndex];
    const bowlingTeam = match.teams[ls.bowlingTeamIndex];

    // If starting a fresh over after a completed over, reset thisOver strip
    if (ls.legalBalls > 0 && ls.legalBalls % 6 === 0 && (ls.overBallCounts[String(Math.floor(ls.legalBalls / 6) + 1)] || 0) === 0) {
      ls.thisOver = [];
    }

    // Current over number (1-indexed) BEFORE updating legalBalls
    const overNumber = Math.floor(ls.legalBalls / 6) + 1;
    ls.currentOverStarted = Math.max(ls.currentOverStarted || 0, overNumber);
    ls.thisOverNumber = overNumber;
    ls.overBallCounts = ls.overBallCounts || {};
    ls.overBallCounts[String(overNumber)] = (ls.overBallCounts[String(overNumber)] || 0) + 1;

    const outcome = rollDeliveryOutcome(ls.striker, ls.nonStriker, ls.bowler, bowlingTeam);
    const runsTotal = outcome.runsBatter + outcome.runsExtras;

    ls.runs += runsTotal;
    if (outcome.isLegalBall) {
      ls.legalBalls += 1;
      ls.bowler.legalBalls += 1;
    }

    // Batter accounting (wide does not count as ball faced)
    if (outcome.extraType !== 'wide') {
      ls.striker.balls += 1;
    }
    ls.striker.runs += outcome.runsBatter;
    if (outcome.runsBatter === 4) ls.striker.fours += 1;
    if (outcome.runsBatter === 6) ls.striker.sixes += 1;

    // Bowler accounting
    ls.bowler.runs += runsTotal;
    if (outcome.isWicket && outcome.wicketType !== 'run out') {
      ls.bowler.wickets += 1;
    }

    if (outcome.isWicket) {
      ls.wickets += 1;
    }

    const ballInOver = outcome.isLegalBall
      ? ls.legalBalls % 6 === 0
        ? 6
        : ls.legalBalls % 6
      : ls.legalBalls % 6;
    const displayOver = formatOvers(ls.legalBalls);

    const ballStriker = ls.striker.name;
    const ballNonStriker = ls.nonStriker.name;
    const ballBowler = ls.bowler.name;

    const eventLabel = buildBallLabel({
      isWicket: outcome.isWicket,
      extraType: outcome.extraType,
      runsBatter: outcome.runsBatter,
      runsExtras: outcome.runsExtras,
      runsTotal,
    });

    ls.thisOver = [...(ls.thisOver || []), eventLabel];

    saveBatterStat(ls, ls.striker);
    saveBatterStat(ls, ls.nonStriker);
    saveBowlerStat(ls, ls.bowler);

    // Check innings & match end conditions
    const overCompleted = outcome.isLegalBall && ls.legalBalls % 6 === 0;
    const allOut = ls.wickets >= 10;
    const oversFinished = ls.legalBalls >= totalLegalLimit;
    const targetChased = innings === 2 && match.target !== null && ls.runs >= match.target;
    const inningsEnded = allOut || oversFinished || targetChased;

    // Replace dismissed batter before strike rotation
    if (outcome.isWicket && !inningsEnded && ls.nextBatterIndex < battingTeam.players.length) {
      const nextName = battingTeam.players[ls.nextBatterIndex++];
      ls.striker = getOrInitBatter(ls, nextName);
    }

    // Rotate strike on odd batter runs
    if (!inningsEnded && outcome.runsBatter % 2 === 1) {
      const tmp = ls.striker;
      ls.striker = ls.nonStriker;
      ls.nonStriker = tmp;
    }

    // End of over rotation & bowler change
    if (overCompleted && !inningsEnded) {
      const tmp = ls.striker;
      ls.striker = ls.nonStriker;
      ls.nonStriker = tmp;

      ls.bowlerIndex = (ls.bowlerIndex + 1) % bowlingTeam.bowlers.length;
      const nextBowlerName = bowlingTeam.bowlers[ls.bowlerIndex];
      ls.bowler = getOrInitBowler(ls, nextBowlerName);
    }

    let nextStatus = match.status;
    let nextInnings = innings;
    let nextTarget = match.target;
    let nextResultText = match.resultText || '';
    let cycleCompletedAt = null;
    let liveStateToPersist = ls;

    // Upsert current innings summary score inside inningsScores array
    const upsertInningsScore = (arr, scoreObj) => {
      const filtered = (arr || []).filter((s) => s.innings !== scoreObj.innings);
      return [...filtered, scoreObj].sort((a, b) => a.innings - b.innings);
    };

    ls.inningsScores = upsertInningsScore(ls.inningsScores, {
      innings,
      teamCode: battingTeam.code,
      teamName: battingTeam.name,
      runs: ls.runs,
      wickets: ls.wickets,
      legalBalls: ls.legalBalls,
    });

    if (inningsEnded && innings === 1) {
      nextTarget = ls.runs + 1;
      nextInnings = 2;
      nextStatus = 'live';

      const secondInningsState = createInitialInningsState(match.teams, 2);
      secondInningsState.inningsScores = ls.inningsScores;
      liveStateToPersist = secondInningsState;
    } else if (inningsEnded && innings === 2) {
      nextStatus = 'completed';
      cycleCompletedAt = new Date();
      const firstScore = ls.inningsScores.find((s) => s.innings === 1)?.runs || 0;
      const firstTeam = match.teams[0].code;
      const secondTeam = match.teams[1].code;

      if (ls.runs > firstScore) {
        const wicketsLeft = Math.max(1, 10 - ls.wickets);
        nextResultText = `${secondTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
      } else if (ls.runs < firstScore) {
        const margin = firstScore - ls.runs;
        nextResultText = `${firstTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
      } else {
        nextResultText = 'Match tied';
      }
    }

    // Atomically increment lastSeq forever and persist new match snapshot
    const updatedMatch = await Match.findOneAndUpdate(
      { matchId },
      {
        $inc: { lastSeq: 1 },
        $set: {
          status: nextStatus,
          currentInnings: nextInnings,
          target: nextTarget,
          resultText: nextResultText,
          cycleCompletedAt,
          liveState: liveStateToPersist,
        },
      },
      { new: true }
    );

    const seq = updatedMatch.lastSeq;
    const scoreboard = buildScoreboardSnapshot(updatedMatch);

    // If innings 1 just transitioned immediately to innings 2, keep ball's own snapshot faithful to the delivery
    const ballScoreboardSnapshot = {
      ...scoreboard,
      deliveryInningsScore: `${ls.runs}/${ls.wickets}`,
      deliveryInningsOvers: displayOver,
    };

    const ballDoc = await Ball.create({
      matchId,
      seq,
      cycleNumber,
      innings,
      over: overNumber,
      ballInOver,
      displayOver,
      striker: ballStriker,
      nonStriker: ballNonStriker,
      bowler: ballBowler,
      runsBatter: outcome.runsBatter,
      runsExtras: outcome.runsExtras,
      runsTotal,
      extraType: outcome.extraType,
      isLegalBall: outcome.isLegalBall,
      isWicket: outcome.isWicket,
      wicketType: outcome.wicketType || null,
      dismissedPlayer: outcome.dismissedPlayer || null,
      dismissalText: outcome.dismissalText || '',
      eventLabel,
      commentary: '',
      commentaryPending: true,
      scoreboardSnapshot: ballScoreboardSnapshot,
    });

    const plainBall = ballDoc.toObject();
    delete plainBall.scoreboardSnapshot;

    // Broadcast compact live ball event immediately (<1s latency — commentary runs async!)
    await publishMatchEvent(matchId, {
      type: 'ball',
      matchId,
      seq,
      cycleNumber,
      innings,
      over: overNumber,
      ballInOver,
      displayOver,
      striker: ballStriker,
      nonStriker: ballNonStriker,
      bowler: ballBowler,
      runsBatter: outcome.runsBatter,
      runsExtras: outcome.runsExtras,
      runsTotal,
      extraType: outcome.extraType,
      isLegalBall: outcome.isLegalBall,
      isWicket: outcome.isWicket,
      wicketType: outcome.wicketType || null,
      dismissedPlayer: outcome.dismissedPlayer || null,
      dismissalText: outcome.dismissalText || '',
      eventLabel,
      commentary: '',
      commentaryPending: true,
      createdAt: plainBall.createdAt,
      scoreboard,
    });

    // Fire-and-forget async AI commentary (NEVER blocks the live feed)
    void fireCommentaryAsync(matchId, plainBall);

    // Fire-and-forget Web Push notification on wickets
    if (outcome.isWicket) {
      void sendWicketNotification({
        matchId,
        seq,
        score: `${ls.runs}/${ls.wickets} (${displayOver})`,
        title: `WICKET! ${battingTeam.code} ${ls.runs}/${ls.wickets}`,
        body: `${outcome.dismissalText} (${displayOver} ov)`,
      });
    }

    // Score over predictions idempotently when 6 legal balls complete OR innings ends
    if (overCompleted || inningsEnded) {
      try {
        await scoreOverIdempotently(matchId, cycleNumber, innings, overNumber);
      } catch (err) {
        console.warn(`[simulator] Prediction scoring failed for ${matchId} over ${overNumber}:`, err.message);
      }
    }

    // Generate AI innings summary with 3 grounded highlights when innings ends
    if (inningsEnded) {
      void generateAndBroadcastInningsSummary(updatedMatch.toObject(), cycleNumber, innings);
    }

    return {
      ball: plainBall,
      scoreboard,
    };
    },
    { waitForLock: !fromAutoTimer }
  );
}

export async function toggleAutoSimulate(matchId, enabled) {
  const updated = await Match.findOneAndUpdate(
    { matchId },
    { $set: { autoSimulate: Boolean(enabled) } },
    { new: true }
  );
  if (!updated) {
    const err = new Error(`Match "${matchId}" not found.`);
    err.status = 404;
    throw err;
  }
  return buildScoreboardSnapshot(updated);
}

const LEADER_LOCK_KEY = 'krikbuzz:sim:leader';
const LEADER_TTL_MS = Math.max(6000, env.simIntervalMs * 3);

export function startSimulatorLoop() {
  if (simulatorTimer) return;

  simulatorTimer = setInterval(async () => {
    try {
      // Elect a single simulator leader across horizontally scaled instances
      const renewed = await renewRedisLock(LEADER_LOCK_KEY, env.instanceId, LEADER_TTL_MS);
      if (!renewed) {
        const status = await acquireRedisLock(LEADER_LOCK_KEY, env.instanceId, LEADER_TTL_MS);
        if (status === 'busy') {
          return; // Another instance currently owns the simulator loop
        }
      }

      const liveMatches = await Match.find({ autoSimulate: true }, { matchId: 1 }).lean();
      for (const m of liveMatches) {
        void advanceBall(m.matchId, { fromAutoTimer: true }).catch(() => {});
      }
    } catch (err) {
      console.warn('[simulator] Tick error:', err.message);
    }
  }, env.simIntervalMs);

  console.log(
    `[simulator] Started always-live loop (${env.simIntervalMs}ms interval, instance=${env.instanceId}).`
  );
}

export function stopSimulatorLoop() {
  if (simulatorTimer) {
    clearInterval(simulatorTimer);
    simulatorTimer = null;
    void releaseRedisLock(LEADER_LOCK_KEY, env.instanceId);
  }
}
