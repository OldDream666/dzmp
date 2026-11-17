import { test } from "node:test";
import assert from "node:assert/strict";
import { consumeRateLimit, resetRateLimits } from "../lib/rate-limit.ts";

test("窗口内允许到上限，超出后拒绝", () => {
  resetRateLimits();
  const now = 1_000_000;

  for (let i = 0; i < 3; i += 1) {
    const result = consumeRateLimit("k", 3, 1000, now);
    assert.equal(result.allowed, true);
  }

  const blocked = consumeRateLimit("k", 3, 1000, now);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds >= 1);
});

test("窗口过期后计数重置", () => {
  resetRateLimits();
  const start = 2_000_000;

  consumeRateLimit("k", 1, 1000, start);
  assert.equal(consumeRateLimit("k", 1, 1000, start).allowed, false);
  assert.equal(consumeRateLimit("k", 1, 1000, start + 1000).allowed, true);
});

test("不同 key 之间互不影响", () => {
  resetRateLimits();
  const now = 3_000_000;

  consumeRateLimit("a", 1, 1000, now);
  const other = consumeRateLimit("b", 1, 1000, now);

  assert.equal(other.allowed, true);
});

test("retryAfter 反映剩余窗口而不是写死值", () => {
  resetRateLimits();
  const start = 4_000_000;

  consumeRateLimit("k", 1, 60_000, start);
  const blocked = consumeRateLimit("k", 1, 60_000, start + 15_000);

  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 45);
});
