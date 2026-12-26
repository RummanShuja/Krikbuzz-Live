export const BUCKETS = ['0-5', '6-10', '11+'];

const BUCKET_INDEX = {
  '0-5': 0,
  '6-10': 1,
  '11+': 2,
};

export function formatOvers(legalBalls) {
  const safe = Math.max(0, Math.floor(Number(legalBalls) || 0));
  return `${Math.floor(safe / 6)}.${safe % 6}`;
}

export function computeRunRate(runs, legalBalls) {
  const safeBalls = Number(legalBalls) || 0;
  if (safeBalls <= 0) return '0.00';
  return ((Number(runs) || 0) / (safeBalls / 6)).toFixed(2);
}

export function getBucket(runs) {
  const safe = Number(runs) || 0;
  if (safe <= 5) return '0-5';
  if (safe <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predictedBucket, actualBucket) {
  const p = BUCKET_INDEX[predictedBucket];
  const a = BUCKET_INDEX[actualBucket];
  if (p === undefined || a === undefined) {
    return { points: 0, hitType: 'miss' };
  }
  const diff = Math.abs(p - a);
  if (diff === 0) return { points: 10, hitType: 'exact' };
  if (diff === 1) return { points: 3, hitType: 'adjacent' };
  return { points: 0, hitType: 'miss' };
}

export function buildBallLabel(ball) {
  if (ball.isWicket) {
    if (ball.extraType === 'noball') return 'Nb+W';
    if (ball.runsBatter > 0) return `W+${ball.runsBatter}`;
    return 'W';
  }
  if (ball.extraType === 'wide') {
    return ball.runsExtras > 1 ? `${ball.runsExtras}Wd` : 'Wd';
  }
  if (ball.extraType === 'noball') {
    return ball.runsBatter > 0 ? `${ball.runsBatter}+Nb` : 'Nb';
  }
  if (ball.extraType === 'bye') return `${ball.runsExtras}B`;
  if (ball.extraType === 'legbye') return `${ball.runsExtras}Lb`;
  return String(ball.runsTotal);
}

export function buildScoreboardSnapshot(match) {
  const ls = match.liveState || {};
  const inningsNum = match.currentInnings || 1;
  const maxOvers = match.maxOversPerInnings || 5;
  const totalLegalLimit = maxOvers * 6;
  const runs = ls.runs || 0;
  const wickets = ls.wickets || 0;
  const legalBalls = ls.legalBalls || 0;
  const overs = formatOvers(legalBalls);
  const runRate = computeRunRate(runs, legalBalls);
  const battingIndex = ls.battingTeamIndex ?? (inningsNum === 1 ? 0 : 1);
  const bowlingIndex = battingIndex === 0 ? 1 : 0;
  const battingTeam = match.teams?.[battingIndex] || { code: 'T1', name: 'Team 1', color: '#10B981' };
  const bowlingTeam = match.teams?.[bowlingIndex] || { code: 'T2', name: 'Team 2', color: '#F59E0B' };

  const currentCycleSummaries = (match.inningsSummaries || []).filter(
    (s) => s.cycleNumber === (match.cycleNumber || 1)
  );

  const inningsScores = (ls.inningsScores || []).map((s) => ({
    innings: s.innings,
    teamCode: s.teamCode,
    teamName: s.teamName,
    runs: s.runs,
    wickets: s.wickets,
    legalBalls: s.legalBalls,
    overs: formatOvers(s.legalBalls),
    runRate: computeRunRate(s.runs, s.legalBalls),
  }));

  const target = match.target ?? null;
  const ballsRemaining = Math.max(0, totalLegalLimit - legalBalls);
  const runsNeeded = inningsNum === 2 && target !== null ? Math.max(0, target - runs) : null;
  const requiredRunRate =
    inningsNum === 2 && target !== null && match.status === 'live'
      ? runsNeeded === 0
        ? '0.00'
        : ballsRemaining > 0
          ? (runsNeeded / (ballsRemaining / 6)).toFixed(2)
          : '—'
      : null;

  const activeBatters = [ls.striker, ls.nonStriker]
    .filter(Boolean)
    .map((b, idx) => ({
      name: b.name,
      runs: b.runs || 0,
      balls: b.balls || 0,
      fours: b.fours || 0,
      sixes: b.sixes || 0,
      strikeRate: b.balls > 0 ? ((b.runs / b.balls) * 100).toFixed(1) : '0.0',
      onStrike: idx === 0,
    }));

  const activeBowler = ls.bowler
    ? {
        name: ls.bowler.name,
        legalBalls: ls.bowler.legalBalls || 0,
        overs: formatOvers(ls.bowler.legalBalls || 0),
        runs: ls.bowler.runs || 0,
        wickets: ls.bowler.wickets || 0,
        economy: computeRunRate(ls.bowler.runs || 0, ls.bowler.legalBalls || 0),
      }
    : null;

  return {
    id: match.matchId,
    matchId: match.matchId,
    title: match.title,
    shortTitle: match.shortTitle,
    venue: match.venue,
    format: match.format,
    tossText: match.tossText,
    status: match.status,
    isDemo: Boolean(match.isDemo),
    autoSimulate: Boolean(match.autoSimulate),
    cycleNumber: match.cycleNumber || 1,
    maxOversPerInnings: maxOvers,
    innings: inningsNum,
    runs,
    wickets,
    legalBalls,
    overs,
    runRate,
    lastSeq: match.lastSeq || 0,
    currentActiveOver: ls.currentOverStarted || 0,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    resultText: match.resultText || '',
    teams: (match.teams || []).map((t) => ({
      code: t.code,
      name: t.name,
      color: t.color,
      accent: t.accent,
    })),
    battingTeam: {
      code: battingTeam.code,
      name: battingTeam.name,
      color: battingTeam.color,
    },
    bowlingTeam: {
      code: bowlingTeam.code,
      name: bowlingTeam.name,
      color: bowlingTeam.color,
    },
    activeBatters,
    activeBowler,
    thisOver: Array.isArray(ls.thisOver) ? ls.thisOver : [],
    thisOverNumber: ls.thisOverNumber || Math.max(1, Math.floor(legalBalls / 6) + 1),
    inningsScores,
    inningsSummaries: currentCycleSummaries,
    overBallCounts: ls.overBallCounts || {},
    updatedAt: new Date().toISOString(),
  };
}

export function computeInningsStatsFromBalls(match, balls, inningsNumber) {
  const inningsBalls = balls.filter((b) => b.innings === inningsNumber);
  const battingIndex = inningsNumber === 1 ? 0 : 1;
  const bowlingIndex = battingIndex === 0 ? 1 : 0;
  const battingTeam = match.teams?.[battingIndex] || { name: `Team ${battingIndex + 1}`, code: `T${battingIndex + 1}` };
  const bowlingTeam = match.teams?.[bowlingIndex] || { name: `Team ${bowlingIndex + 1}`, code: `T${bowlingIndex + 1}` };

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { total: 0, wides: 0, noballs: 0, byes: 0, legbyes: 0 };

  const battersMap = new Map();
  const bowlersMap = new Map();
  const overMap = new Map();
  const fallOfWickets = [];

  const getBatter = (name) => {
    if (!battersMap.has(name)) {
      battersMap.set(name, {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        dismissal: 'not out',
      });
    }
    return battersMap.get(name);
  };

  const getBowler = (name) => {
    if (!bowlersMap.has(name)) {
      bowlersMap.set(name, {
        name,
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noballs: 0,
      });
    }
    return bowlersMap.get(name);
  };

  for (const b of inningsBalls) {
    totalRuns += b.runsTotal || 0;
    if (b.isLegalBall) legalBalls += 1;

    if (b.runsExtras > 0) {
      extras.total += b.runsExtras;
      if (b.extraType === 'wide') extras.wides += b.runsExtras;
      else if (b.extraType === 'noball') extras.noballs += b.runsExtras;
      else if (b.extraType === 'bye') extras.byes += b.runsExtras;
      else if (b.extraType === 'legbye') extras.legbyes += b.runsExtras;
    }

    const batter = getBatter(b.striker);
    // Ensure non-striker appears once involved at the crease
    if (b.nonStriker) getBatter(b.nonStriker);

    if (b.extraType !== 'wide') {
      batter.balls += 1;
    }
    if (b.extraType !== 'bye' && b.extraType !== 'legbye') {
      batter.runs += b.runsBatter || 0;
      if (b.runsBatter === 4) batter.fours += 1;
      if (b.runsBatter === 6) batter.sixes += 1;
    }

    const bowler = getBowler(b.bowler);
    if (b.isLegalBall) bowler.legalBalls += 1;
    if (b.extraType === 'wide') bowler.wides += b.runsExtras || 1;
    if (b.extraType === 'noball') bowler.noballs += 1;
    if (b.extraType !== 'bye' && b.extraType !== 'legbye') {
      bowler.runsConceded += b.runsTotal || 0;
    }

    if (b.isWicket) {
      wickets += 1;
      const outName = b.dismissedPlayer || b.striker;
      const outBatter = getBatter(outName);
      outBatter.isOut = true;
      outBatter.dismissal = b.dismissalText || b.wicketType || 'out';

      const wType = (b.wicketType || '').toLowerCase();
      if (!wType.includes('run out')) {
        bowler.wickets += 1;
      }

      fallOfWickets.push({
        wicketNumber: wickets,
        score: `${totalRuns}/${wickets}`,
        over: b.displayOver || formatOvers(legalBalls),
        batter: outName,
        bowler: b.bowler,
        dismissal: b.dismissalText || b.wicketType || 'out',
      });
    }

    const overKey = b.over;
    if (!overMap.has(overKey)) {
      overMap.set(overKey, {
        over: overKey,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        cumulativeScore: 0,
        cumulativeWickets: 0,
      });
    }
    const ov = overMap.get(overKey);
    ov.runs += b.runsTotal || 0;
    if (b.isWicket) ov.wickets += 1;
    if (b.isLegalBall) ov.legalBalls += 1;
    ov.cumulativeScore = totalRuns;
    ov.cumulativeWickets = wickets;
  }

  const batters = Array.from(battersMap.values()).map((bat) => ({
    ...bat,
    strikeRate: bat.balls > 0 ? Number(((bat.runs / bat.balls) * 100).toFixed(1)) : 0,
  }));

  const bowlers = Array.from(bowlersMap.values()).map((bw) => ({
    ...bw,
    overs: formatOvers(bw.legalBalls),
    economy: bw.legalBalls > 0 ? Number((bw.runsConceded / (bw.legalBalls / 6)).toFixed(2)) : 0,
  }));

  const overByOver = Array.from(overMap.values())
    .sort((a, b) => a.over - b.over)
    .map((ov) => ({
      ...ov,
      bucket: getBucket(ov.runs),
    }));

  return {
    inningsNumber,
    battingTeam: battingTeam.name,
    battingCode: battingTeam.code,
    bowlingTeam: bowlingTeam.name,
    bowlingCode: bowlingTeam.code,
    totalRuns,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: computeRunRate(totalRuns, legalBalls),
    extras,
    batters,
    bowlers,
    fallOfWickets,
    overByOver,
    totalDeliveriesRecorded: inningsBalls.length,
  };
}

export function computeMatchStats(match, balls) {
  const inningsNumbers = Array.from(
    new Set([1, match.currentInnings || 1, ...balls.map((b) => b.innings)])
  ).sort((a, b) => a - b);

  const innings = inningsNumbers.map((n) => computeInningsStatsFromBalls(match, balls, n));

  const last12Balls = balls.slice(-12).map((b) => ({
    seq: b.seq,
    innings: b.innings,
    over: b.over,
    displayOver: b.displayOver,
    striker: b.striker,
    nonStriker: b.nonStriker,
    bowler: b.bowler,
    runsBatter: b.runsBatter,
    runsExtras: b.runsExtras,
    runsTotal: b.runsTotal,
    extraType: b.extraType,
    isLegalBall: b.isLegalBall,
    isWicket: b.isWicket,
    dismissalText: b.dismissalText || '',
    eventLabel: b.eventLabel,
  }));

  return {
    match: {
      matchId: match.matchId,
      title: match.title,
      venue: match.venue,
      format: match.format,
      status: match.status,
      currentInnings: match.currentInnings || 1,
      maxOversPerInnings: match.maxOversPerInnings || 5,
      cycleNumber: match.cycleNumber || 1,
      target: match.target ?? null,
      resultText: match.resultText || '',
    },
    teams: (match.teams || []).map((t) => ({ code: t.code, name: t.name })),
    innings,
    last12Balls,
  };
}
