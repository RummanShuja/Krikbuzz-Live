import Redis from 'ioredis';
import { env } from './env.js';

let pubClient = null;
let subClient = null;
let redisReady = false;
let warnedOnce = false;

function warnFallback(reason) {
  if (warnedOnce) return;
  warnedOnce = true;
  console.warn(`[redis] Falling back to in-memory pub/sub and rate limiting (${reason}).`);
}

function buildRedisOptions(url) {
  const isTls = url.startsWith('rediss://');
  return {
    lazyConnect: true,
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    connectTimeout: 5000,
    retryStrategy(times) {
      if (times > 5) return null;
      return Math.min(times * 500, 3000);
    },
    ...(isTls ? { tls: { rejectUnauthorized: true } } : {}),
  };
}

export async function initRedis() {
  if (!env.redisUrl) {
    warnFallback('REDIS_URL not configured');
    return { ready: false };
  }

  try {
    const opts = buildRedisOptions(env.redisUrl);
    const pub = new Redis(env.redisUrl, opts);
    const sub = new Redis(env.redisUrl, opts);

    const onError = (err) => {
      if (redisReady) {
        redisReady = false;
      }
      warnFallback(err?.message || 'connection error');
    };

    pub.on('error', onError);
    sub.on('error', onError);

    await Promise.all([pub.connect(), sub.connect()]);
    await pub.ping();

    pubClient = pub;
    subClient = sub;
    redisReady = true;

    pub.on('ready', () => {
      redisReady = true;
    });
    sub.on('ready', () => {
      redisReady = true;
    });
    pub.on('end', () => {
      redisReady = false;
    });
    sub.on('end', () => {
      redisReady = false;
    });

    console.log('[redis] Connected publisher and subscriber clients.');
    return { ready: true };
  } catch (err) {
    redisReady = false;
    warnFallback(err?.message || 'unable to connect');
    if (pubClient) pubClient.disconnect();
    if (subClient) subClient.disconnect();
    pubClient = null;
    subClient = null;
    return { ready: false };
  }
}

export function getRedisClients() {
  return {
    pub: redisReady ? pubClient : null,
    sub: redisReady ? subClient : null,
    ready: redisReady,
  };
}

export async function closeRedis() {
  const clients = [pubClient, subClient].filter(Boolean);
  pubClient = null;
  subClient = null;
  redisReady = false;
  await Promise.allSettled(clients.map((c) => c.quit().catch(() => c.disconnect())));
}
