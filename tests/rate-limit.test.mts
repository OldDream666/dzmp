import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clientIp,
  consumeRateLimit,
  countFailedStudentNumbers,
  noteFailedStudentNumber,
  peekRateLimit,
  resetRateLimits,
} from "../lib/rate-limit.ts";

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

test("clientIp 取 X-Forwarded-For 最右侧一项，忽略客户端自述的最左值", () => {
  const headers = new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.7" });
  assert.equal(clientIp(headers), "10.0.0.7");
});

test("clientIp 在没有 XFF 时回退到 x-real-ip", () => {
  const headers = new Headers({ "x-real-ip": "10.0.0.9" });
  assert.equal(clientIp(headers), "10.0.0.9");
});

test("clientIp 取不到来源时返回 null，调用方应跳过按 IP 限流", () => {
  assert.equal(clientIp(new Headers()), null);
  assert.equal(clientIp(new Headers({ "x-forwarded-for": " , " })), null);
});

test("peekRateLimit 只读，不消耗额度", () => {
  resetRateLimits();
  const now = 5_000_000;

  const first = peekRateLimit("p", 1, 1000, now);
  const second = peekRateLimit("p", 1, 1000, now);

  assert.equal(first.allowed, true);
  assert.equal(second.allowed, true);

  consumeRateLimit("p", 1, 1000, now);
  assert.equal(peekRateLimit("p", 1, 1000, now).allowed, false);
});
test("失败学号按去重计数：同一学号重试多次只占一个名额", () => {
  resetRateLimits();
  const now = 6_000_000;

  noteFailedStudentNumber("10.0.0.1", "20260001", 600_000, now);
  noteFailedStudentNumber("10.0.0.1", "20260001", 600_000, now + 1000);
  noteFailedStudentNumber("10.0.0.1", "20260001", 600_000, now + 2000);

  assert.equal(countFailedStudentNumbers("10.0.0.1", 600_000, now + 3000), 1);
});

test("失败学号按 IP 隔离，不同 IP 互不影响", () => {
  resetRateLimits();
  const now = 7_000_000;

  noteFailedStudentNumber("10.0.0.1", "20260001", 600_000, now);
  noteFailedStudentNumber("10.0.0.2", "20260002", 600_000, now);

  assert.equal(countFailedStudentNumbers("10.0.0.1", 600_000, now), 1);
  assert.equal(countFailedStudentNumbers("10.0.0.2", 600_000, now), 1);
});

test("失败学号超出窗口后不再计数", () => {
  resetRateLimits();
  const start = 8_000_000;

  noteFailedStudentNumber("10.0.0.1", "20260001", 1000, start);
  assert.equal(countFailedStudentNumbers("10.0.0.1", 1000, start + 500), 1);
  assert.equal(countFailedStudentNumbers("10.0.0.1", 1000, start + 1000), 0);
});