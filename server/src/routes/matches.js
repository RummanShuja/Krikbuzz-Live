import { Router } from 'express';
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { Prediction } from '../models/Prediction.js';
import { ChatMessage } from '../models/ChatMessage.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import {
  BUCKETS,
  buildScoreboardSnapshot,
  computeMatchStats,
} from '../services/cricket.js';
import { answerMatchQuestion, moderateChat } from '../services/gemini.js';
import { publishMatchEvent } from '../services/pubsub.js';
import { checkChatRateLimit } from '../services/rateLimiter.js';
import {
  advanceBall,
  getLeaderboard,
  resetMatchCycle,
  toggleAutoSimulate,
} from '../services/simulator.js';

const router = Router();

async function findMatchOr404(matchId, res) {
  const match = await Match.findOne({ matchId }).lean();
  if (!match) {
    res.status(404).json({ error: `Match "${matchId}" not found.` });
    return null;
  }
  return match;
}

// GET /api/matches
router.get('/', async (_req, res, next) => {
  try {
    const matches = await Match.find().sort({ isDemo: -1, updatedAt: -1 }).lean();
    return res.status(200).json({
      matches: matches.map((m) => buildScoreboardSnapshot(m)),
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/matches/:id
router.get('/:id', async (req, res, next) => {
  try {
    const match = await findMatchOr404(req.params.id, res);
    if (!match) return;
    return res.status(200).json({ match: buildScoreboardSnapshot(match) });
  } catch (err) {
    return next(err);
  }
});

// GET /api/matches/:id/balls?since=<seq>
router.get('/:id/balls', async (req, res, next) => {
  try {
    const match = await findMatchOr404(req.params.id, res);
    if (!match) return;

    const rawSince = req.query.since;
    let since = 0;
    if (rawSince !== undefined && rawSince !== '') {
      const parsed = Number(rawSince);
      if (!Number.isFinite(parsed) || parsed < 0 || !Number.isInteger(parsed)) {
        return res.status(400).json({ error: 'Query param "since" must be a non-negative integer.' });
      }
      since = parsed;
    }

    const balls = await Ball.find({
      matchId: req.params.id,
      seq: { $gt: since },
    })
      .select('-scoreboardSnapshot')
      .sort({ seq: 1 })
      .lean();

    return res.status(200).json({ balls });
  } catch (err) {
    return next(err);
  }
});

// GET /api/matches/:id/summaries
router.get('/:id/summaries', async (req, res, next) => {
  try {
    const match = await findMatchOr404(req.params.id, res);
    if (!match) return;

    const summaries = (match.inningsSummaries || []).filter(
      (s) => s.cycleNumber === (match.cycleNumber || 1)
    );
    return res.status(200).json({ summaries });
  } catch (err) {
    return next(err);
  }
});

// GET /api/matches/:id/predictions/me (auth required)
router.get('/:id/predictions/me', requireAuth, async (req, res, next) => {
  try {
    const match = await findMatchOr404(req.params.id, res);
    if (!match) return;

    const predictions = await Prediction.find({
      matchId: req.params.id,
      cycleNumber: match.cycleNumber || 1,
      userId: req.user.id,
    })
      .sort({ innings: 1, over: 1 })
      .lean();

    return res.status(200).json({ predictions });
  } catch (err) {
    return next(err);
  }
});

// POST /api/matches/:id/predictions (auth required)
router.post('/:id/predictions', requireAuth, async (req, res, next) => {
  try {
    const match = await findMatchOr404(req.params.id, res);
    if (!match) return;

    const innings = Number(req.body?.innings);
    const over = Number(req.body?.over);
    const bucket = String(req.body?.bucket || '').trim();

    if (![1, 2].includes(innings)) {
      return res.status(400).json({ error: 'Innings must be 1 or 2.' });
    }
    if (!Number.isInteger(over) || over < 1 || over > (match.maxOversPerInnings || 5)) {
      return res.status(400).json({
        error: `Over must be an integer between 1 and ${match.maxOversPerInnings || 5}.`,
      });
    }
    if (!BUCKETS.includes(bucket)) {
      return res.status(400).json({ error: 'Bucket must be one of "0-5", "6-10", or "11+".' });
    }

    if (match.status === 'completed') {
      return res.status(409).json({
        error: 'This match cycle is complete. Predictions open again once the next match starts.',
      });
    }

    const currentInnings = match.currentInnings || 1;
    const cycleNumber = match.cycleNumber || 1;

    if (innings < currentInnings) {
      return res.status(409).json({
        error: `Innings ${innings} has already ended. Predictions are locked.`,
      });
    }

    if (innings === currentInnings) {
      const ls = match.liveState || {};
      const currentActiveOver = ls.currentOverStarted || 0;
      const recordedInOver = (ls.overBallCounts && ls.overBallCounts[String(over)]) || 0;

      if (over <= currentActiveOver || recordedInOver > 0) {
        return res.status(409).json({
          error: `Predictions for Innings ${innings}, Over ${over} are locked because the over has already started.`,
        });
      }

      const existingBall = await Ball.exists({
        matchId: match.matchId,
        cycleNumber,
        innings,
        over,
      });
      if (existingBall) {
        return res.status(409).json({
          error: `Predictions for Innings ${innings}, Over ${over} are locked because balls have already been bowled.`,
        });
      }
    }

    const prediction = await Prediction.create({
      matchId: match.matchId,
      cycleNumber,
      userId: req.user.id,
      userName: req.user.name,
      innings,
      over,
      bucket,
      status: 'pending',
    });

    // Post-insert guard closes the small TOCTOU race if the over started mid-request
    if (innings === currentInnings) {
      const startedAfterInsert = await Ball.exists({
        matchId: match.matchId,
        cycleNumber,
        innings,
        over,
      });
      if (startedAfterInsert) {
        await Prediction.deleteOne({ _id: prediction._id });
        return res.status(409).json({
          error: `Predictions for Innings ${innings}, Over ${over} are locked because the over just started.`,
        });
      }
    }

    return res.status(201).json({
      prediction: {
        id: prediction._id.toString(),
        matchId: prediction.matchId,
        cycleNumber: prediction.cycleNumber,
        innings: prediction.innings,
        over: prediction.over,
        bucket: prediction.bucket,
        status: prediction.status,
        createdAt: prediction.createdAt,
      },
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        error: 'You have already submitted a prediction for this over.',
      });
    }
    return next(err);
  }
});

// GET /api/matches/:id/leaderboard
router.get('/:id/leaderboard', async (req, res, next) => {
  try {
    const match = await findMatchOr404(req.params.id, res);
    if (!match) return;

    const leaderboard = await getLeaderboard(match.matchId);
    return res.status(200).json({ leaderboard });
  } catch (err) {
    return next(err);
  }
});

// GET /api/matches/:id/chat
router.get('/:id/chat', async (req, res, next) => {
  try {
    const match = await findMatchOr404(req.params.id, res);
    if (!match) return;

    const docs = await ChatMessage.find({ matchId: match.matchId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    const messages = docs.reverse().map((m) => ({
      id: m._id.toString(),
      matchId: m.matchId,
      userId: m.userId.toString(),
      userName: m.userName,
      userRole: m.userRole,
      text: m.text,
      createdAt: m.createdAt,
    }));

    return res.status(200).json({ messages });
  } catch (err) {
    return next(err);
  }
});

// POST /api/matches/:id/chat (auth required)
router.post('/:id/chat', requireAuth, async (req, res, next) => {
  try {
    const match = await findMatchOr404(req.params.id, res);
    if (!match) return;

    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'Message text cannot be empty.' });
    }
    if (text.length > 300) {
      return res.status(400).json({ error: 'Message text cannot exceed 300 characters.' });
    }

    // Sliding-window rate limit: 5 messages per 10 seconds per user
    const limit = await checkChatRateLimit(req.user.id, 5, 10000);
    if (!limit.allowed) {
      const retrySec = Math.ceil(limit.retryAfterMs / 1000);
      res.set('Retry-After', String(retrySec));
      return res.status(429).json({
        error: `Rate limit exceeded (max 5 messages per 10 seconds). Try again in ${retrySec}s.`,
        retryAfterMs: limit.retryAfterMs,
      });
    }

    // Synchronous moderation BEFORE persisting or broadcasting
    const moderation = await moderateChat(text);
    if (!moderation.allowed) {
      return res.status(422).json({
        error: 'Message blocked by moderation.',
        reason: moderation.reason || 'Content violates community guidelines.',
      });
    }

    const doc = await ChatMessage.create({
      matchId: match.matchId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      text,
    });

    const message = {
      id: doc._id.toString(),
      matchId: doc.matchId,
      userId: doc.userId.toString(),
      userName: doc.userName,
      userRole: doc.userRole,
      text: doc.text,
      createdAt: doc.createdAt,
    };

    await publishMatchEvent(match.matchId, {
      type: 'chat',
      matchId: match.matchId,
      message,
    });

    return res.status(201).json({ message });
  } catch (err) {
    return next(err);
  }
});

// POST /api/matches/:id/ask
router.post('/:id/ask', async (req, res, next) => {
  try {
    const match = await findMatchOr404(req.params.id, res);
    if (!match) return;

    const question = String(req.body?.question || '').trim();
    if (!question) {
      return res.status(400).json({ error: 'Question cannot be empty.' });
    }
    if (question.length > 400) {
      return res.status(400).json({ error: 'Question cannot exceed 400 characters.' });
    }

    const balls = await Ball.find({
      matchId: match.matchId,
      cycleNumber: match.cycleNumber || 1,
    })
      .sort({ seq: 1 })
      .lean();

    const stats = computeMatchStats(match, balls);
    const { answer, source } = await answerMatchQuestion(question, stats);

    return res.status(200).json({
      answer,
      source,
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/matches/:id/simulate (admin only)
router.post('/:id/simulate', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const matchId = req.params.id;
    const action = String(req.body?.action || 'step').toLowerCase();

    if (action === 'toggle') {
      const enabled =
        typeof req.body?.autoSimulate === 'boolean' ? req.body.autoSimulate : false;
      const scoreboard = await toggleAutoSimulate(matchId, enabled);
      return res.status(200).json({ scoreboard });
    }

    if (action === 'reset') {
      const resetMatch = await resetMatchCycle(matchId, { preserveLastSeq: true });
      return res.status(200).json({ scoreboard: buildScoreboardSnapshot(resetMatch) });
    }

    const result = await advanceBall(matchId, { fromAutoTimer: false });
    if (result?.skipped) {
      return res.status(409).json({ error: 'Simulation is momentarily busy; please retry.' });
    }
    return res.status(200).json({
      seq: result.ball?.seq ?? result.scoreboard?.lastSeq,
      ball: result.ball,
      scoreboard: result.scoreboard,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
