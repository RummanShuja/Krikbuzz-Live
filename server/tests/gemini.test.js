import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REFUSAL_MESSAGE,
  __setGeminiClientForTests,
  answerFromStatsFallback,
  answerMatchQuestion,
  buildAllowedNumberSet,
  checkLocalModeration,
  extractNumericTokens,
  generateCommentary,
  generateInningsSummary,
  moderateChat,
  shouldRotateError,
  verifyGroundedNumbers,
} from '../src/services/gemini.js';

const mockStats = {
  match: {
    matchId: 'demo',
    title: 'India Champions vs Australia XI',
    status: 'live',
    currentInnings: 1,
    maxOversPerInnings: 5,
    cycleNumber: 1,
    target: null,
    resultText: '',
  },
  teams: [
    { code: 'IND', name: 'India Champions' },
    { code: 'AUS', name: 'Australia XI' },
  ],
  innings: [
    {
      inningsNumber: 1,
      battingTeam: 'India Champions',
      battingCode: 'IND',
      bowlingTeam: 'Australia XI',
      bowlingCode: 'AUS',
      totalRuns: 34,
      wickets: 2,
      legalBalls: 12,
      overs: '2.0',
      runRate: '17.00',
      extras: { total: 2, wides: 2, noballs: 0, byes: 0, legbyes: 0 },
      batters: [
        { name: 'S. Yadav', runs: 19, balls: 7, fours: 2, sixes: 1, strikeRate: 271.4, isOut: false, dismissal: 'not out' },
        { name: 'R. Sharma', runs: 13, balls: 5, fours: 1, sixes: 1, strikeRate: 260, isOut: true, dismissal: 'b M. Starc' },
      ],
      bowlers: [
        { name: 'K. Yadav', legalBalls: 6, runsConceded: 12, wickets: 2, overs: '1.0', economy: 12 },
        { name: 'M. Starc', legalBalls: 6, runsConceded: 20, wickets: 0, overs: '1.0', economy: 20 },
      ],
      fallOfWickets: [
        { wicketNumber: 1, score: '15/1', over: '1.1', batter: 'R. Sharma', bowler: 'M. Starc', dismissal: 'b M. Starc' },
      ],
      overByOver: [
        { over: 1, runs: 16, wickets: 1, legalBalls: 6, bucket: '11+' },
        { over: 2, runs: 18, wickets: 1, legalBalls: 6, bucket: '11+' },
      ],
      totalDeliveriesRecorded: 14,
    },
  ],
  last12Balls: [
    { seq: 13, displayOver: '1.5', eventLabel: '4' },
    { seq: 14, displayOver: '2.0', eventLabel: '6' },
  ],
};

test.afterEach(() => {
  __setGeminiClientForTests(undefined);
});

test('checkLocalModeration blocks profanity/leetspeak/slurs and allows friendly banter', () => {
  assert.equal(checkLocalModeration('What a brilliant cover drive!').allowed, true);
  assert.equal(checkLocalModeration('Bowler is under pressure now').allowed, true);
  assert.equal(checkLocalModeration('you are a total f u c k').allowed, true); // spaced-out normal sentence
  assert.equal(checkLocalModeration('what a fucking joke').allowed, false);
  assert.equal(checkLocalModeration('sh1t umpiring').allowed, false);
  assert.equal(checkLocalModeration('go kill yourself').allowed, false);
});

test('answerFromStatsFallback disambiguates S. Yadav vs K. Yadav and refuses out-of-scope questions', () => {
  const bowlingAns = answerFromStatsFallback('How did Yadav bowl?', mockStats);
  assert.match(bowlingAns, /K\. Yadav/);
  assert.match(bowlingAns, /2\/12/);

  const battingAns = answerFromStatsFallback('How many runs did Yadav score?', mockStats);
  assert.match(battingAns, /S\. Yadav/);
  assert.match(battingAns, /19 runs/);

  const weatherAns = answerFromStatsFallback('What is the weather forecast?', mockStats);
  assert.equal(weatherAns, REFUSAL_MESSAGE);

  const predictAns = answerFromStatsFallback('Who will win this match?', mockStats);
  assert.equal(predictAns, REFUSAL_MESSAGE);
});

test('verifyGroundedNumbers accepts grounded numbers and rejects hallucinated figures', () => {
  assert.deepEqual(
    extractNumericTokens('IND scored 34/2 at 17.00 RR in 2.0 ov').map((t) => t.num),
    [34, 2, 17, 2]
  );

  const allowed = buildAllowedNumberSet(mockStats, { includeDerivedStats: true });
  assert.equal(verifyGroundedNumbers('S. Yadav leads with 19 off 7 balls (SR 271.4).', allowed).ok, true);
  const bad = verifyGroundedNumbers('S. Yadav leads with 47 off 29 balls in front of 35000 fans.', allowed);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.ungrounded, ['47', '29', '35000']);
});

test('shouldRotateError rotates on transient/429/404 errors and stops on non-model 400 errors', () => {
  assert.equal(shouldRotateError({ status: 429, message: 'Quota exceeded' }), true);
  assert.equal(shouldRotateError({ status: 404, message: 'Not found' }), true);
  assert.equal(shouldRotateError({ status: 503, message: 'Unavailable' }), true);
  assert.equal(shouldRotateError({ status: 400, message: 'Invalid response_format schema' }), false);
  assert.equal(shouldRotateError({ status: 400, message: 'Unknown model not supported' }), true);
});

test('moderateChat and generateInningsSummary send valid TextResponseFormat JSON schema', async () => {
  const captured = [];
  __setGeminiClientForTests({
    interactions: {
      create: async (params) => {
        captured.push(params);
        if (params.response_format?.schema?.properties?.allowed) {
          return { output_text: JSON.stringify({ allowed: false, reason: 'Harassment detected' }) };
        }
        return {
          output_text: JSON.stringify({
            headline: 'IND finishes on 34/2 (2.0)',
            highlights: [
              'IND posted 34/2 in 2.0 overs (RR 17.00).',
              'S. Yadav top-scored with 19 off 7 balls.',
              'K. Yadav took 2/12 in 1.0 over.',
            ],
          }),
        };
      },
    },
  });

  const modRes = await moderateChat('you are worthless garbage and should leave');
  assert.equal(modRes.allowed, false);
  assert.equal(modRes.source, 'gemini');
  assert.equal(captured[0].response_format.type, 'text');
  assert.equal(captured[0].response_format.mime_type, 'application/json');
  assert.equal(captured[0].response_format.schema.type, 'object');

  const sumRes = await generateInningsSummary(mockStats.innings[0]);
  assert.equal(sumRes.source, 'gemini');
  assert.equal(sumRes.highlights.length, 3);
  assert.equal(captured[1].response_format.type, 'text');
  assert.equal(captured[1].response_format.mime_type, 'application/json');
  assert.equal(captured[1].response_format.schema.type, 'object');
});

test('answerMatchQuestion and generateCommentary reject hallucinated numbers from LLM', async () => {
  __setGeminiClientForTests({
    interactions: {
      create: async () => ({
        output_text: 'S. Yadav smashed 88 off 22 balls with a 104m six at 148 km/h!',
      }),
    },
  });

  const askRes = await answerMatchQuestion('Who is the top scorer?', mockStats);
  assert.equal(askRes.source, 'stats-engine-verified');
  assert.match(askRes.answer, /19 runs off 7 balls/);

  const commRes = await generateCommentary({
    displayOver: '2.0',
    striker: 'S. Yadav',
    nonStriker: 'R. Pant',
    bowler: 'M. Starc',
    runsBatter: 6,
    runsExtras: 0,
    runsTotal: 6,
    extraType: null,
    isWicket: false,
    dismissalText: '',
    eventLabel: '6',
  });
  assert.equal(commRes.source, 'template-verified');
  assert.match(commRes.text, /MASSIVE SIX/);
});
