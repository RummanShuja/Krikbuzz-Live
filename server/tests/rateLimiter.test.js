import test from 'node:test';
import assert from 'node:assert/strict';
import {
  __resetMemoryRateLimitsForTests,
  checkMemoryRateLimit,
} from '../src/services/rateLimiter.js';

test.beforeEach(() => {
  __resetMemoryRateLimitsForTests();
});

test('sliding window allows 5 messages in 10s and blocks the 6th until oldest expires', () => {
  const key = 'krikbuzz:rl:chat:user-1';
  const base = 1_000_000;

  for (let i = 0; i < 5; i += 1) {
    const res = checkMemoryRateLimit(key, 5, 10_000, base + i * 100);
    assert.equal(res.allowed, true);
    assert.equal(res.remaining, 4 - i);
  }

  const blocked = checkMemoryRateLimit(key, 5, 10_000, base + 1000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterMs > 0);

  // Separate user has independent quota
  const other = checkMemoryRateLimit('krikbuzz:rl:chat:user-2', 5, 10_000, base + 1000);
  assert.equal(other.allowed, true);

  // After oldest message slides out of the 10s window, 1 new message is allowed
  const recovered = checkMemoryRateLimit(key, 5, 10_000, base + 10_001);
  assert.equal(recovered.allowed, true);
});
