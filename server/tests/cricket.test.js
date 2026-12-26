import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBallLabel,
  buildScoreboardSnapshot,
  computeInningsStatsFromBalls,
  computeMatchStats,
  computeRunRate,
  formatOvers,
  getBucket,
  scorePrediction,
} from '../src/services/cricket.js';

const sampleMatch = {
  matchId: 'demo',
  title: 'India Champions vs Australia XI',
  shortTitle: 'IND vs AUS',
  venue: 'M. Chinnaswamy Stadium',
  format: 'T5 Live',
  tossText: 'IND won the toss',
  maxOversPerInnings: 5,
  status: 'live',
  currentInnings: 1,
  cycleNumber: 1,
  lastSeq: 8,
  target: null,
  teams: [
    { code: 'IND', name: 'India Champions', color: '#3B82F6', players: ['R. Sharma', 'V. Kohli'], bowlers: ['J. Bumrah'] },
    { code: 'AUS', name: 'Australia XI', color: '#F59E0B', players: ['T. Head', 'D. Warner'], bowlers: ['M. Starc'] },
  ],
  liveState: {
    battingTeamIndex: 0,
    runs: 14,
    wickets: 1,
    legalBalls: 6,
    currentOverStarted: 1,
    overBallCounts: { 1: 8 },
    striker: { name: 'V. Kohli', runs: 5, balls: 2, fours: 1, sixes: 0 },
    nonStriker: { name: 'S. Gill', runs: 0, balls: 1, fours: 0, sixes: 0 },
    bowler: { name: 'M. Starc', legalBalls: 6, runs: 13, wickets: 0 },
    thisOver: ['4', 'Wd', '6', '1Nb', '1B', 'W', '0', '1'],
    thisOverNumber: 1,
    inningsScores: [],
  },
};

test('formatOvers counts only legal balls accurately', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(1), '0.1');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(13), '2.1');
  assert.equal(formatOvers(-3), '0.0');
});

test('computeRunRate computes exact run rate to 2 decimal places', () => {
  assert.equal(computeRunRate(10, 0), '0.00');
  assert.equal(computeRunRate(12, 6), '12.00');
  assert.equal(computeRunRate(15, 9), '10.00');
  assert.equal(computeRunRate(7, 3), '14.00');
});

test('getBucket maps over run totals to contract buckets', () => {
  assert.equal(getBucket(0), '0-5');
  assert.equal(getBucket(5), '0-5');
  assert.equal(getBucket(6), '6-10');
  assert.equal(getBucket(10), '6-10');
  assert.equal(getBucket(11), '11+');
  assert.equal(getBucket(28), '11+');
});

test('scorePrediction awards 10 exact, 3 adjacent, 0 miss', () => {
  assert.deepEqual(scorePrediction('0-5', '0-5'), { points: 10, hitType: 'exact' });
  assert.deepEqual(scorePrediction('6-10', '6-10'), { points: 10, hitType: 'exact' });
  assert.deepEqual(scorePrediction('11+', '11+'), { points: 10, hitType: 'exact' });
  assert.deepEqual(scorePrediction('0-5', '6-10'), { points: 3, hitType: 'adjacent' });
  assert.deepEqual(scorePrediction('6-10', '11+'), { points: 3, hitType: 'adjacent' });
  assert.deepEqual(scorePrediction('0-5', '11+'), { points: 0, hitType: 'miss' });
  assert.deepEqual(scorePrediction('11+', '0-5'), { points: 0, hitType: 'miss' });
});

test('buildBallLabel formats wickets, extras, and boundary balls', () => {
  assert.equal(buildBallLabel({ isWicket: true, extraType: null, runsBatter: 0 }), 'W');
  assert.equal(buildBallLabel({ isWicket: true, extraType: 'noball', runsBatter: 0 }), 'Nb+W');
  assert.equal(buildBallLabel({ isWicket: false, extraType: 'wide', runsExtras: 1 }), 'Wd');
  assert.equal(buildBallLabel({ isWicket: false, extraType: 'wide', runsExtras: 2 }), '2Wd');
  assert.equal(buildBallLabel({ isWicket: false, extraType: 'noball', runsBatter: 4 }), '4+Nb');
  assert.equal(buildBallLabel({ isWicket: false, extraType: 'bye', runsExtras: 1 }), '1B');
  assert.equal(buildBallLabel({ isWicket: false, extraType: 'legbye', runsExtras: 2 }), '2Lb');
  assert.equal(buildBallLabel({ isWicket: false, extraType: null, runsTotal: 6 }), '6');
});

test('computeInningsStatsFromBalls excludes wides/noballs from legal overs and run outs from bowler wickets', () => {
  const balls = [
    { seq: 1, innings: 1, over: 1, displayOver: '0.1', striker: 'R. Sharma', nonStriker: 'V. Kohli', bowler: 'M. Starc', runsBatter: 4, runsExtras: 0, runsTotal: 4, extraType: null, isLegalBall: true, isWicket: false, eventLabel: '4' },
    { seq: 2, innings: 1, over: 1, displayOver: '0.1', striker: 'R. Sharma', nonStriker: 'V. Kohli', bowler: 'M. Starc', runsBatter: 0, runsExtras: 1, runsTotal: 1, extraType: 'wide', isLegalBall: false, isWicket: false, eventLabel: 'Wd' },
    { seq: 3, innings: 1, over: 1, displayOver: '0.1', striker: 'R. Sharma', nonStriker: 'V. Kohli', bowler: 'M. Starc', runsBatter: 2, runsExtras: 1, runsTotal: 3, extraType: 'noball', isLegalBall: false, isWicket: false, eventLabel: '2+Nb' },
    { seq: 4, innings: 1, over: 1, displayOver: '0.2', striker: 'R. Sharma', nonStriker: 'V. Kohli', bowler: 'M. Starc', runsBatter: 0, runsExtras: 1, runsTotal: 1, extraType: 'bye', isLegalBall: true, isWicket: false, eventLabel: '1B' },
    { seq: 5, innings: 1, over: 1, displayOver: '0.3', striker: 'R. Sharma', nonStriker: 'V. Kohli', bowler: 'M. Starc', runsBatter: 0, runsExtras: 0, runsTotal: 0, extraType: null, isLegalBall: true, isWicket: true, wicketType: 'run out', dismissedPlayer: 'R. Sharma', dismissalText: 'R. Sharma run out (T. Head)', eventLabel: 'W' },
    { seq: 6, innings: 1, over: 1, displayOver: '0.4', striker: 'V. Kohli', nonStriker: 'S. Gill', bowler: 'M. Starc', runsBatter: 0, runsExtras: 0, runsTotal: 0, extraType: null, isLegalBall: true, isWicket: true, wicketType: 'bowled', dismissedPlayer: 'V. Kohli', dismissalText: 'V. Kohli b M. Starc', eventLabel: 'W' },
  ];

  const stats = computeInningsStatsFromBalls(sampleMatch, balls, 1);
  assert.equal(stats.totalRuns, 9);
  assert.equal(stats.wickets, 2);
  assert.equal(stats.legalBalls, 4);
  assert.equal(stats.overs, '0.4');
  assert.equal(stats.extras.total, 3);
  assert.equal(stats.extras.wides, 1);
  assert.equal(stats.extras.noballs, 1);
  assert.equal(stats.extras.byes, 1);

  const rohit = stats.batters.find((b) => b.name === 'R. Sharma');
  assert.equal(rohit.runs, 6); // 4 + 2 off bat (wide/bye not credited to batter)
  assert.equal(rohit.balls, 4); // wide does not count as ball faced
  assert.equal(rohit.isOut, true);

  const starc = stats.bowlers.find((b) => b.name === 'M. Starc');
  assert.equal(starc.legalBalls, 4);
  assert.equal(starc.runsConceded, 8); // excludes 1 bye
  assert.equal(starc.wickets, 1); // excludes run out
  assert.equal(stats.fallOfWickets.length, 2);
});

test('computeMatchStats and buildScoreboardSnapshot return consistent shapes', () => {
  const snapshot = buildScoreboardSnapshot(sampleMatch);
  assert.equal(snapshot.overs, '1.0');
  assert.equal(snapshot.runRate, '14.00');
  assert.equal(snapshot.battingTeam.code, 'IND');
  assert.equal(snapshot.activeBatters[0].onStrike, true);

  const stats = computeMatchStats(sampleMatch, []);
  assert.equal(stats.match.matchId, 'demo');
  assert.equal(stats.innings.length, 1);
  assert.equal(stats.last12Balls.length, 0);
});
