import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';

let client = null;
let customClient = undefined;
const modelCooldownUntil = new Map();

export function __setGeminiClientForTests(mockClient) {
  customClient = mockClient;
  modelCooldownUntil.clear();
}

function getClient() {
  if (customClient !== undefined) return customClient;
  if (!env.geminiApiKey) return null;
  if (!client) {
    client = new GoogleGenAI({ apiKey: env.geminiApiKey });
  }
  return client;
}

export function shouldRotateError(err) {
  const status = Number(err?.status || err?.statusCode || err?.code || 0);
  const msg = String(err?.message || '').toLowerCase();

  if (status === 400) {
    // Only rotate on 400 when the specific model name/feature is unsupported
    return (
      msg.includes('model') &&
      (msg.includes('not found') || msg.includes('not supported') || msg.includes('unknown'))
    );
  }
  if ([404, 408, 429, 500, 502, 503, 504].includes(status)) return true;
  if (
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('resource_exhausted') ||
    msg.includes('not found') ||
    msg.includes('timeout') ||
    msg.includes('overloaded') ||
    msg.includes('unavailable') ||
    msg.includes('econnreset') ||
    msg.includes('fetch failed')
  ) {
    return true;
  }
  return false;
}

async function runWithTimeout(promise, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new Error(`Gemini request timed out after ${timeoutMs}ms`);
          timeoutErr.status = 408;
          reject(timeoutErr);
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function buildJsonResponseFormat(schema) {
  return {
    type: 'text',
    mime_type: 'application/json',
    schema,
  };
}

async function generateTextWithFallback({
  input,
  systemInstruction,
  maxOutputTokens = 300,
  timeoutMs = 5000,
  budgetMs = 9000,
  jsonSchema,
  operation = 'generate',
}) {
  const ai = getClient();
  if (!ai || env.geminiModels.length === 0) return null;

  const startedAt = Date.now();
  const now = startedAt;
  const eligible = env.geminiModels.filter((m) => (modelCooldownUntil.get(m) || 0) <= now);
  const modelsToTry = eligible.length > 0 ? eligible : env.geminiModels;

  for (const model of modelsToTry) {
    const remainingBudget = budgetMs - (Date.now() - startedAt);
    if (remainingBudget <= 250) break;

    const effectiveTimeout = Math.min(timeoutMs, remainingBudget);

    try {
      const params = {
        model,
        input,
        system_instruction: systemInstruction,
        store: false,
        generation_config: {
          max_output_tokens: maxOutputTokens,
        },
      };
      if (jsonSchema) {
        params.response_format = buildJsonResponseFormat(jsonSchema);
      }

      const interaction = await runWithTimeout(ai.interactions.create(params), effectiveTimeout);
      const text = interaction?.output_text?.trim();
      if (text) {
        return { text, model };
      }
      console.warn(`[gemini] ${operation} returned empty output_text (model=${model}).`);
    } catch (err) {
      const status = Number(err?.status || err?.statusCode || 0);
      const shortMsg = String(err?.message || 'unknown error').slice(0, 180);
      console.warn(`[gemini] ${operation} failed (model=${model}, status=${status || 'n/a'}): ${shortMsg}`);

      if (status === 429 || status === 404 || shortMsg.toLowerCase().includes('quota')) {
        modelCooldownUntil.set(model, Date.now() + 60_000);
      }
      if (!shouldRotateError(err)) {
        break;
      }
    }
  }

  return null;
}

// Fast local profanity / slur / harassment filter (always runs first as synchronous guard)
const ABUSIVE_PATTERNS = [
  /\b(f+u+c+k+(?:ing|ed|er|ers|s|wit|tard)?|s+h+i+t+(?:ty|ting|ted|s|head)?|b+u+l+l+s+h+i+t+|b+i+t+c+h+(?:es|ing|ed|y)?|a+s+s+h+o+l+e+s?|b+a+s+t+a+r+d+s?|d+i+c+k+(?:head|s)?|c+u+n+t+s?|m+o+t+h+e+r+f+u+c+k+(?:er|ers|ing)?|w+h+o+r+e+s?|s+l+u+t+s?)\b/i,
  /\b(n+i+g+g+(?:e*r|a)s?|f+a+g+(?:g*o*t)?s?|r+e+t+a+r+d+(?:ed|s)?|k+i+k+e+s?|c+h+i+n+k+s?|s+p+i+c+s?)\b/i,
  /\b(kill yourself|kys|i will kill you|die you|go die|hope you die|shoot you)\b/i,
  /\b(idiots?|morons?|stupid bastard|loser scam|hate speech|racial slur|chutiya|madarchod|behenchod|bhosdike|harami|randi|gandu)\b/i,
];

export function checkLocalModeration(text) {
  const normalized = String(text || '')
    .replace(/[@4]/g, 'a')
    .replace(/3/g, 'e')
    .replace(/[1!]/g, 'i')
    .replace(/0/g, 'o')
    .replace(/\$/g, 's');

  for (const regex of ABUSIVE_PATTERNS) {
    if (regex.test(text) || regex.test(normalized)) {
      return {
        allowed: false,
        reason: 'Message contains profanity, slurs, or abusive language.',
        source: 'local',
      };
    }
  }
  return { allowed: true, reason: '', source: 'local' };
}

export async function moderateChat(text) {
  const local = checkLocalModeration(text);
  if (!local.allowed) return local;

  const result = await generateTextWithFallback({
    operation: 'moderateChat',
    systemInstruction:
      'You are a strict live sports chat moderator. Flag profanity, slurs, hate speech, harassment, threats, spam scams, or severe toxicity. Allow normal friendly cricket banter (e.g. "what a shot!", "bowler is struggling", "come on team!"). Respond strictly with JSON matching the schema.',
    input: `Evaluate this chat message: ${JSON.stringify(text)}`,
    maxOutputTokens: 200,
    timeoutMs: 3500,
    budgetMs: 5500,
    jsonSchema: {
      type: 'object',
      properties: {
        allowed: { type: 'boolean' },
        reason: { type: 'string' },
      },
      required: ['allowed', 'reason'],
    },
  });

  if (!result) return local;

  try {
    const cleaned = result.text.replace(/^```json\s*/i, '').replace(/```$/, '').trim();
    const parsed = JSON.parse(cleaned);
    if (typeof parsed.allowed === 'boolean') {
      return {
        allowed: parsed.allowed,
        reason: parsed.allowed
          ? ''
          : parsed.reason || 'Message flagged as abusive or disrespectful by AI moderation.',
        source: 'gemini',
      };
    }
  } catch {
    console.warn('[gemini] moderateChat returned unparseable JSON.');
  }
  return local;
}

// Numeric grounding utilities: verify every number in LLM output exists in the supplied match data
export function extractNumericTokens(text) {
  const cleaned = String(text || '').replace(/,\s*(?=\d{3}\b)/g, '');
  const matches = cleaned.match(/\d+(?:\.\d+)?/g);
  if (!matches) return [];
  return matches.map((raw) => ({ raw, num: Number(raw) })).filter((item) => Number.isFinite(item.num));
}

function addNumberWithForms(set, value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return;
  set.add(num);
  set.add(Math.round(num));
  set.add(Number(num.toFixed(1)));
  set.add(Number(num.toFixed(2)));
}

function collectNumbersDeep(value, set) {
  if (value === null || value === undefined) return;
  if (typeof value === 'number') {
    addNumberWithForms(set, value);
    return;
  }
  if (typeof value === 'string') {
    for (const token of extractNumericTokens(value)) {
      addNumberWithForms(set, token.num);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectNumbersDeep(item, set);
    return;
  }
  if (typeof value === 'object') {
    for (const val of Object.values(value)) collectNumbersDeep(val, set);
  }
}

export function buildAllowedNumberSet(data, { includeDerivedStats = false } = {}) {
  const allowed = new Set([0, 1, 2, 3, 4, 5, 6]);
  collectNumbersDeep(data, allowed);

  if (includeDerivedStats && data && typeof data === 'object') {
    allowed.add(10);
    allowed.add(12);
    const maxOvers = Number(data.match?.maxOversPerInnings || data.maxOversPerInnings || 0);
    const inningsList = Array.isArray(data.innings) ? data.innings : [];
    const target = data.match?.target;

    for (const inn of inningsList) {
      if (maxOvers > 0) {
        const ballsLeft = Math.max(0, maxOvers * 6 - (inn.legalBalls || 0));
        addNumberWithForms(allowed, ballsLeft);
      }
      if (target !== null && target !== undefined && inn.inningsNumber === 2) {
        const runsNeeded = Math.max(0, Number(target) - (inn.totalRuns || 0));
        addNumberWithForms(allowed, runsNeeded);
        if (maxOvers > 0) {
          const ballsLeft = Math.max(0, maxOvers * 6 - (inn.legalBalls || 0));
          if (ballsLeft > 0) addNumberWithForms(allowed, runsNeeded / (ballsLeft / 6));
        }
      }
      const totalFours = (inn.batters || []).reduce((s, b) => s + (b.fours || 0), 0);
      const totalSixes = (inn.batters || []).reduce((s, b) => s + (b.sixes || 0), 0);
      addNumberWithForms(allowed, totalFours);
      addNumberWithForms(allowed, totalSixes);
      addNumberWithForms(allowed, totalFours + totalSixes);
      addNumberWithForms(allowed, Math.max(0, 10 - (inn.wickets || 0)));
    }

    if (inningsList.length >= 2) {
      const r1 = inningsList[0]?.totalRuns || 0;
      const r2 = inningsList[1]?.totalRuns || 0;
      addNumberWithForms(allowed, Math.abs(r1 - r2));
      addNumberWithForms(allowed, r1 + r2);
    }
  }

  return allowed;
}

export function verifyGroundedNumbers(text, allowedNumbers) {
  const tokens = extractNumericTokens(text);
  const ungrounded = [];
  for (const { raw, num } of tokens) {
    if (
      !allowedNumbers.has(num) &&
      !allowedNumbers.has(Number(num.toFixed(1))) &&
      !allowedNumbers.has(Number(num.toFixed(2)))
    ) {
      ungrounded.push(raw);
    }
  }
  return { ok: ungrounded.length === 0, ungrounded };
}

export function buildFallbackCommentary(ball) {
  const ov = ball.displayOver;
  if (ball.isWicket) {
    return `${ov} WICKET! ${ball.bowler} strikes — ${ball.dismissalText || `${ball.dismissedPlayer} is out`}. Huge breakthrough!`;
  }
  if (ball.extraType === 'wide') {
    return `${ov} Wide ball from ${ball.bowler} — strays off line, ${ball.runsExtras} extra added to the total.`;
  }
  if (ball.extraType === 'noball') {
    return `${ov} No-ball! ${ball.bowler} oversteps and ${ball.striker} collects ${ball.runsBatter} off the bat (${ball.runsTotal} total).`;
  }
  if (ball.runsBatter === 6) {
    return `${ov} MASSIVE SIX! ${ball.striker} launches ${ball.bowler} cleanly over the ropes!`;
  }
  if (ball.runsBatter === 4) {
    return `${ov} FOUR! Crisp timing from ${ball.striker}, racing away to the boundary off ${ball.bowler}.`;
  }
  if (ball.runsBatter === 0) {
    return `${ov} Dot ball — tidy line from ${ball.bowler}, ${ball.striker} watches it closely.`;
  }
  if (ball.runsBatter === 1) {
    return `${ov} ${ball.striker} works ${ball.bowler} into the gap for a quick single.`;
  }
  return `${ov} ${ball.striker} picks up ${ball.runsBatter} runs off ${ball.bowler} with smart running.`;
}

export async function generateCommentary(ball) {
  const factPayload = {
    over: ball.displayOver,
    striker: ball.striker,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    runsBatter: ball.runsBatter,
    runsExtras: ball.runsExtras,
    runsTotal: ball.runsTotal,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    dismissal: ball.dismissalText || null,
    label: ball.eventLabel,
  };

  const result = await generateTextWithFallback({
    operation: 'generateCommentary',
    systemInstruction:
      'You are an electric cricket TV commentator. Write ONE crisp broadcast commentary sentence (max 22 words) using ONLY the facts in the JSON. Never invent venue, crowd, shot distance, ball speed, or match score numbers not present in the JSON.',
    input: JSON.stringify(factPayload),
    maxOutputTokens: 160,
    timeoutMs: 4500,
    budgetMs: 7000,
  });

  if (!result) {
    return { text: buildFallbackCommentary(ball), source: 'template' };
  }

  const text = result.text.replace(/^["']|["']$/g, '').trim();
  const allowed = buildAllowedNumberSet(factPayload, { includeDerivedStats: false });
  const check = verifyGroundedNumbers(text, allowed);
  if (!check.ok) {
    console.warn(`[gemini] generateCommentary rejected ungrounded numbers: ${check.ungrounded.join(', ')}`);
    return { text: buildFallbackCommentary(ball), source: 'template-verified' };
  }

  return { text, source: 'gemini' };
}

export function buildFallbackInningsSummary(stats) {
  const topBatter = [...stats.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const topBowler = [...stats.bowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0];
  const bestOver = [...stats.overByOver].sort((a, b) => b.runs - a.runs)[0];

  const h1 = `${stats.battingTeam} posted ${stats.totalRuns}/${stats.wickets} in ${stats.overs} overs (RR ${stats.runRate}).`;
  const h2 = topBatter
    ? `${topBatter.name} led the batting with ${topBatter.runs} off ${topBatter.balls} balls (${topBatter.fours}x4, ${topBatter.sixes}x6).`
    : 'No batter recorded runs in this innings.';
  const h3 =
    topBowler && topBowler.wickets > 0
      ? `${topBowler.name} topped the bowling with ${topBowler.wickets}/${topBowler.runsConceded} in ${topBowler.overs} overs.`
      : bestOver
        ? `Highest-scoring over was Over ${bestOver.over} with ${bestOver.runs} runs.`
        : `Extras contributed ${stats.extras.total} runs (${stats.extras.wides}w, ${stats.extras.noballs}nb).`;

  return {
    headline: `${stats.battingCode} finishes on ${stats.totalRuns}/${stats.wickets} (${stats.overs})`,
    highlights: [h1, h2, h3],
    source: 'template',
  };
}

export async function generateInningsSummary(stats) {
  const result = await generateTextWithFallback({
    operation: 'generateInningsSummary',
    systemInstruction:
      'You are a cricket broadcast analyst. Produce an innings recap strictly grounded in the provided JSON stats. Do not invent any numbers or facts. Return ONLY JSON matching the schema with EXACTLY 3 concise highlight bullets.',
    input: JSON.stringify(stats),
    maxOutputTokens: 450,
    timeoutMs: 6500,
    budgetMs: 9000,
    jsonSchema: {
      type: 'object',
      properties: {
        headline: { type: 'string' },
        highlights: {
          type: 'array',
          items: { type: 'string' },
          minItems: 3,
          maxItems: 3,
        },
      },
      required: ['headline', 'highlights'],
    },
  });

  if (!result) return buildFallbackInningsSummary(stats);

  try {
    const cleaned = result.text.replace(/^```json\s*/i, '').replace(/```$/, '').trim();
    const parsed = JSON.parse(cleaned);
    if (parsed.headline && Array.isArray(parsed.highlights) && parsed.highlights.length === 3) {
      const headline = String(parsed.headline).trim();
      const highlights = parsed.highlights.map((h) => String(h).trim());
      const allowed = buildAllowedNumberSet({ innings: [stats], match: { maxOversPerInnings: 5 } }, { includeDerivedStats: true });
      const check = verifyGroundedNumbers([headline, ...highlights].join(' '), allowed);
      if (!check.ok) {
        console.warn(`[gemini] generateInningsSummary rejected ungrounded numbers: ${check.ungrounded.join(', ')}`);
        return buildFallbackInningsSummary(stats);
      }
      return {
        headline,
        highlights,
        source: 'gemini',
      };
    }
  } catch {
    console.warn('[gemini] generateInningsSummary returned unparseable JSON.');
  }
  return buildFallbackInningsSummary(stats);
}

export const REFUSAL_MESSAGE =
  'I cannot answer that from the stored match data. I can only answer questions using the current match scoreboard, batters, bowlers, overs, fall of wickets, extras, and last 12 deliveries.';

function formatBatterLine(bat) {
  return `${bat.name} (${bat.team}, Innings ${bat.innings}): ${bat.runs} runs off ${bat.balls} balls (${bat.fours} fours, ${bat.sixes} sixes, SR ${bat.strikeRate}) — ${bat.dismissal}.`;
}

function formatBowlerLine(bw) {
  return `${bw.name} (${bw.team}, Innings ${bw.innings}): ${bw.wickets}/${bw.runsConceded} in ${bw.overs} overs (economy ${bw.economy}).`;
}

function matchesPlayerName(queryLower, fullName) {
  const full = fullName.toLowerCase();
  if (queryLower.includes(full)) return 'exact';

  const normalizedFull = full.replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
  if (queryLower.includes(normalizedFull)) return 'exact';

  const tokens = normalizedFull.split(' ').filter((t) => t.length > 3);
  for (const token of tokens) {
    const rx = new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (rx.test(queryLower)) return 'token';
  }
  return null;
}

export function answerFromStatsFallback(question, stats) {
  const q = String(question || '').toLowerCase();

  // Explicitly refuse out-of-scope questions that stored match data cannot answer
  const unanswerablePatterns = [
    /\b(weather|rain|temperature|humidity|wind|forecast|pitch report|dew|toss winner reason)\b/,
    /\b(who will win|predict|win probability|odds|bet|future|next ball)\b/,
    /\b(career|history|age|birthday|salary|ipl|world cup|ranking|net worth|wife|coach|umpire|referee|crowd|attendance|capacity|ticket|sponsor|broadcast|channel)\b/,
    /\b(president|capital|recipe|code|python|javascript|math|movie|song|stock|bitcoin|news)\b/,
  ];
  if (unanswerablePatterns.some((rx) => rx.test(q))) {
    return REFUSAL_MESSAGE;
  }

  const activeInn =
    stats.innings.find((i) => i.inningsNumber === stats.match.currentInnings) ||
    stats.innings[stats.innings.length - 1];

  if (!activeInn || activeInn.totalDeliveriesRecorded === 0) {
    return 'No balls have been bowled in the current match cycle yet, so there are no live stats available to report.';
  }

  const allBatters = stats.innings.flatMap((inn) =>
    inn.batters.map((b) => ({ ...b, team: inn.battingCode, innings: inn.inningsNumber }))
  );
  const allBowlers = stats.innings.flatMap((inn) =>
    inn.bowlers.map((b) => ({ ...b, team: inn.bowlingCode, innings: inn.inningsNumber }))
  );

  const askingBowling = /\b(bowl|bowled|bowling|wicket|wickets|economy|conceded|spell)\b/.test(q);
  const askingBatting = /\b(bat|batted|batting|run|runs|score|scored|strike rate|four|fours|six|sixes)\b/.test(q);

  // Disambiguate player matches (e.g. S. Yadav vs K. Yadav) across BOTH batters and bowlers
  const exactBatters = allBatters.filter((b) => matchesPlayerName(q, b.name) === 'exact');
  const exactBowlers = allBowlers.filter((b) => matchesPlayerName(q, b.name) === 'exact');
  const tokenBatters = allBatters.filter((b) => matchesPlayerName(q, b.name) === 'token');
  const tokenBowlers = allBowlers.filter((b) => matchesPlayerName(q, b.name) === 'token');

  const matchedBatters = exactBatters.length > 0 ? exactBatters : tokenBatters;
  const matchedBowlers = exactBowlers.length > 0 ? exactBowlers : tokenBowlers;

  if (matchedBatters.length > 0 || matchedBowlers.length > 0) {
    if (askingBowling && matchedBowlers.length > 0) {
      return matchedBowlers.map(formatBowlerLine).join(' ');
    }
    if (askingBatting && matchedBatters.length > 0) {
      return matchedBatters.map(formatBatterLine).join(' ');
    }
    // If both share a surname (e.g. "Yadav") with no role hint, return both roles clearly
    const uniqueNames = new Set([
      ...matchedBatters.map((b) => b.name),
      ...matchedBowlers.map((b) => b.name),
    ]);
    if (uniqueNames.size > 1) {
      const parts = [
        ...matchedBatters.map(formatBatterLine),
        ...matchedBowlers.map(formatBowlerLine),
      ];
      return parts.join(' ');
    }
    if (matchedBatters.length > 0) return formatBatterLine(matchedBatters[0]);
    return formatBowlerLine(matchedBowlers[0]);
  }

  if (/\b(last 12|recent|last ball|previous ball|latest)\b/.test(q)) {
    const summary = stats.last12Balls.map((b) => `${b.displayOver}: ${b.eventLabel}`).join(', ');
    return `Last ${stats.last12Balls.length} deliveries: ${summary}.`;
  }

  if (/\b(fall of wicket|fow|wicket.*fall|dismissal)\b/.test(q)) {
    if (activeInn.fallOfWickets.length === 0) {
      return `No wickets have fallen yet in Innings ${activeInn.inningsNumber} (${activeInn.battingCode} ${activeInn.totalRuns}/${activeInn.wickets}).`;
    }
    const list = activeInn.fallOfWickets
      .map((f) => `${f.wicketNumber}. ${f.batter} at ${f.score} (${f.over})`)
      .join('; ');
    return `Fall of wickets for ${activeInn.battingCode}: ${list}.`;
  }

  if (/\b(top wicket|best bowler|most wicket|leading wicket|bowler|bowling|economy)\b/.test(q)) {
    const sorted = [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);
    const best = sorted[0];
    if (!best) return 'No bowling figures are recorded yet.';
    return `Top bowler: ${best.name} (${best.team}) with ${best.wickets}/${best.runsConceded} in ${best.overs} overs (economy ${best.economy}).`;
  }

  if (/\b(top scorer|highest scorer|most runs|best batter|batter|batting|strike rate|four|six|boundar)\b/.test(q)) {
    const sorted = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
    const top = sorted[0];
    if (!top) return 'No batting figures are recorded yet.';
    return `Top scorer: ${top.name} (${top.team}) with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}).`;
  }

  if (/\b(over by over|over-by-over|highest over|best over|each over)\b/.test(q)) {
    const list = activeInn.overByOver
      .map((o) => `Over ${o.over}: ${o.runs} runs/${o.wickets} wkt`)
      .join(', ');
    return `Innings ${activeInn.inningsNumber} (${activeInn.battingCode}) over-by-over: ${list}.`;
  }

  if (/\b(extra|wide|no ball|noball|bye|legbye)\b/.test(q)) {
    const e = activeInn.extras;
    return `Extras in Innings ${activeInn.inningsNumber} (${activeInn.battingCode}): ${e.total} total (${e.wides} wides, ${e.noballs} no-balls, ${e.byes} byes, ${e.legbyes} leg-byes).`;
  }

  if (/\b(score|total|run rate|crr|target|result|status|who is winning|summary|update|runs|wickets|overs)\b/.test(q)) {
    const parts = stats.innings.map(
      (i) => `${i.battingCode} ${i.totalRuns}/${i.wickets} (${i.overs} ov, RR ${i.runRate})`
    );
    const targetNote =
      stats.match.target !== null ? ` Target: ${stats.match.target}.` : '';
    const resultNote = stats.match.resultText ? ` Result: ${stats.match.resultText}.` : '';
    return `Match scoreboard: ${parts.join(' | ')}.${targetNote}${resultNote}`;
  }

  return REFUSAL_MESSAGE;
}

export async function answerMatchQuestion(question, stats) {
  const result = await generateTextWithFallback({
    operation: 'answerMatchQuestion',
    systemInstruction: [
      'You are Krikbuzz Live Match Analyst.',
      'Answer the user question STRICTLY and EXCLUSIVELY from the provided JSON match data.',
      'NEVER invent, guess, extrapolate, or estimate any number, player statistic, weather, pitch condition, career stat, future prediction, or outside fact.',
      'If the provided JSON cannot answer the question completely and accurately, explicitly refuse with: "I cannot answer that from the stored match data." and briefly note what match stats you can answer.',
      'Keep answers crisp (1-3 sentences) and cite exact figures from the JSON.',
    ].join(' '),
    input: `MATCH_DATA_JSON:\n${JSON.stringify(stats)}\n\nUSER_QUESTION: ${question}`,
    maxOutputTokens: 400,
    timeoutMs: 6500,
    budgetMs: 9000,
  });

  if (!result) {
    return { answer: answerFromStatsFallback(question, stats), source: 'stats-engine' };
  }

  const allowed = buildAllowedNumberSet(stats, { includeDerivedStats: true });
  const check = verifyGroundedNumbers(result.text, allowed);
  if (!check.ok) {
    console.warn(`[gemini] answerMatchQuestion rejected ungrounded numbers: ${check.ungrounded.join(', ')}`);
    return { answer: answerFromStatsFallback(question, stats), source: 'stats-engine-verified' };
  }

  return { answer: result.text, source: 'gemini' };
}
