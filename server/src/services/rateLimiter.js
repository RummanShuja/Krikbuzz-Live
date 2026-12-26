import crypto from 'node:crypto';
import { getRedisClients } from '../config/redis.js';

const memoryBuckets = new Map();

// Atomic sliding-window rate limiter using a Redis sorted set
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local maxReq = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)

if count < maxReq then
  redis.call('ZADD', key, now, member)
  redis.call('PEXPIRE', key, window + 1000)
  return {1, maxReq - count - 1, 0}
end

local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
local oldestTs = oldest[2] and tonumber(oldest[2]) or now
local retryAfter = math.max(100, (oldestTs + window) - now)
return {0, 0, retryAfter}
`;

export function checkMemoryRateLimit(key, maxRequests, windowMs, now = Date.now()) {
  const cutoff = now - windowMs;
  const timestamps = (memoryBuckets.get(key) || []).filter((ts) => ts > cutoff);

  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0] || now;
    const retryAfterMs = Math.max(100, oldest + windowMs - now);
    memoryBuckets.set(key, timestamps);
    return { allowed: false, remaining: 0, retryAfterMs };
  }

  timestamps.push(now);
  memoryBuckets.set(key, timestamps);

  // Light periodic cleanup to prevent unbounded growth
  if (memoryBuckets.size > 1000) {
    for (const [k, list] of memoryBuckets.entries()) {
      const pruned = list.filter((ts) => ts > cutoff);
      if (pruned.length === 0) memoryBuckets.delete(k);
      else memoryBuckets.set(k, pruned);
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - timestamps.length),
    retryAfterMs: 0,
  };
}

export async function checkRateLimit(bucket, id, maxRequests, windowMs) {
  const key = `krikbuzz:rl:${bucket}:${id}`;
  const { pub, ready } = getRedisClients();

  if (ready && pub) {
    try {
      const now = Date.now();
      const member = `${now}:${crypto.randomUUID()}`;
      const result = await pub.eval(
        SLIDING_WINDOW_LUA,
        1,
        key,
        String(now),
        String(windowMs),
        String(maxRequests),
        member
      );
      return {
        allowed: Number(result[0]) === 1,
        remaining: Number(result[1]) || 0,
        retryAfterMs: Number(result[2]) || 0,
      };
    } catch {
      // Seamlessly fall back to in-memory limiter if Redis hiccups
    }
  }

  return checkMemoryRateLimit(key, maxRequests, windowMs);
}

export async function checkChatRateLimit(userId, maxRequests = 5, windowMs = 10000) {
  return checkRateLimit('chat', userId, maxRequests, windowMs);
}

export function __resetMemoryRateLimitsForTests() {
  memoryBuckets.clear();
}
