import 'dotenv/config';
import crypto from 'node:crypto';

const parseList = (value, fallback) => {
  if (!value || !value.trim()) return fallback;
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
};

const parseBool = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  return fallback;
};

const DEV_JWT_FALLBACK = 'dev-insecure-jwt-secret-change-in-production';
const nodeEnv = process.env.NODE_ENV || 'development';
const rawJwtSecret = (process.env.JWT_SECRET || '').trim();

if (nodeEnv === 'production' && (!rawJwtSecret || rawJwtSecret === DEV_JWT_FALLBACK)) {
  throw new Error('JWT_SECRET must be set to a strong secret in production.');
}

export const env = {
  nodeEnv,
  port: Number(process.env.PORT) || 4000,
  instanceId: (process.env.INSTANCE_ID || crypto.randomUUID().slice(0, 8)).trim(),
  mongoUri: (process.env.MONGODB_URI || '').trim(),
  jwtSecret: rawJwtSecret || DEV_JWT_FALLBACK,
  adminEmail: (process.env.ADMIN_EMAIL || 'admin@krikbuzz.live').trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  redisUrl: (process.env.REDIS_URL || '').trim(),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModels: parseList(process.env.GEMINI_MODELS, [
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-4-hydrogen',
    'gemma-4-31b-it',
  ]),
  vapidPublicKey: (process.env.VAPID_PUBLIC_KEY || '').trim(),
  vapidPrivateKey: (process.env.VAPID_PRIVATE_KEY || '').trim(),
  vapidSubject: (process.env.VAPID_SUBJECT || 'mailto:admin@krikbuzz.live').trim(),
  corsOrigins: parseList(process.env.CORS_ORIGIN, ['*']),
  simulatorEnabled: parseBool(process.env.SIMULATOR_ENABLED, true),
  simIntervalMs: Math.max(500, Number(process.env.SIM_INTERVAL_MS) || 2600),
  simCyclePauseMs: Math.max(500, Number(process.env.SIM_CYCLE_PAUSE_MS) || 2800),
};
