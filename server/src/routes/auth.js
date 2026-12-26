import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { checkRateLimit } from '../services/rateLimiter.js';

const router = Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function enforceAuthRateLimit(req, res) {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const limit = await checkRateLimit('auth', ip, 30, 60_000);
  if (!limit.allowed) {
    const retrySec = Math.ceil(limit.retryAfterMs / 1000);
    res.set('Retry-After', String(retrySec));
    res.status(429).json({
      error: `Too many authentication attempts. Try again in ${retrySec}s.`,
    });
    return false;
  }
  return true;
}

router.post('/signup', async (req, res, next) => {
  try {
    if (!(await enforceAuthRateLimit(req, res))) return;
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const name = String(req.body?.name || '').trim();

    if (!EMAIL_REGEX.test(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    if (name.length < 2 || name.length > 60) {
      return res.status(400).json({ error: 'Name must be between 2 and 60 characters.' });
    }

    const existing = await User.findOne({ email }).lean();
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({
      email,
      passwordHash,
      name,
      role: 'fan',
    });

    const token = signToken(user);
    return res.status(201).json({
      token,
      user: user.toSafeJSON(),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    return next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    if (!(await enforceAuthRateLimit(req, res))) return;
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const match = await bcrypt.compare(password, user.passwordHash);
    if (!match) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signToken(user);
    return res.status(200).json({
      token,
      user: user.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(401).json({ error: 'Account no longer exists.' });
    }
    return res.status(200).json({ user: user.toSafeJSON() });
  } catch (err) {
    return next(err);
  }
});

export default router;
