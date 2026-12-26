import { Router } from 'express';
import { PushSubscription } from '../models/PushSubscription.js';
import { optionalAuth } from '../middleware/auth.js';
import { getVapidPublicKey, isPushEnabled } from '../services/push.js';
import { checkRateLimit } from '../services/rateLimiter.js';

const router = Router();

function isValidPushEndpoint(endpoint) {
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol === 'https:') return true;
    return parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

router.get('/vapid-public-key', (_req, res) => {
  res.status(200).json({
    enabled: isPushEnabled(),
    publicKey: getVapidPublicKey(),
  });
});

router.post('/subscribe', optionalAuth, async (req, res, next) => {
  try {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const limit = await checkRateLimit('push', ip, 20, 60_000);
    if (!limit.allowed) {
      return res.status(429).json({ error: 'Too many push subscription requests. Try again shortly.' });
    }

    const sub = req.body?.subscription || req.body;
    const endpoint = String(sub?.endpoint || '').trim();
    const p256dh = String(sub?.keys?.p256dh || '').trim();
    const auth = String(sub?.keys?.auth || '').trim();
    const matchId = String(req.body?.matchId || 'demo').trim() || 'demo';

    if (!endpoint || !p256dh || !auth || !isValidPushEndpoint(endpoint)) {
      return res.status(400).json({ error: 'Invalid Web Push subscription payload.' });
    }

    await PushSubscription.findOneAndUpdate(
      { endpoint },
      {
        $set: {
          endpoint,
          keys: { p256dh, auth },
          userId: req.user?.id || null,
          matchId,
        },
      },
      { upsert: true, new: true }
    );

    return res.status(201).json({ subscribed: true, enabled: isPushEnabled() });
  } catch (err) {
    return next(err);
  }
});

router.delete('/subscribe', optionalAuth, async (req, res, next) => {
  try {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const limit = await checkRateLimit('push', ip, 20, 60_000);
    if (!limit.allowed) {
      return res.status(429).json({ error: 'Too many push subscription requests. Try again shortly.' });
    }

    const endpoint = String(req.body?.endpoint || '').trim();
    if (!endpoint) {
      return res.status(400).json({ error: 'Subscription endpoint is required.' });
    }

    const existing = await PushSubscription.findOne({ endpoint }).lean();
    if (existing?.userId) {
      const ownerId = existing.userId.toString();
      if (!req.user || (req.user.id !== ownerId && req.user.role !== 'admin')) {
        return res.status(403).json({ error: 'Forbidden. You cannot remove another user subscription.' });
      }
    }

    await PushSubscription.deleteOne({ endpoint });
    return res.status(200).json({ unsubscribed: true });
  } catch (err) {
    return next(err);
  }
});

export default router;
