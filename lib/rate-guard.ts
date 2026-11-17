import { NextResponse } from "next/server";
import {
  clientIp,
  consumeRateLimit,
  countFailedStudentNumbers,
  noteFailedStudentNumber,
  peekRateLimit,
  RATE_LIMITS,
  warnMissingClientIpOnce,
  type RateLimitResult,
  type WindowSpec,
} from "@/lib/rate-limit";

function tooManyRequests(result: RateLimitResult) {
  return NextResponse.json(
    { code: "RATE_LIMITED", message: "请求过于频繁，请稍后再试" },
    { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } }
  );
}

function resolveIp(request: Request): string | null {
  const ip = clientIp(request.headers);
  if (!ip) warnMissingClientIpOnce();
  return ip;
}

/** 解析请求体之前的粗粒度洪水兜底。 */
export function guardFlood(request: Request): NextResponse | null {
  const ip = resolveIp(request);
  if (!ip) return null;

  const result = consumeRateLimit(`flood:${ip}`, RATE_LIMITS.floodPerIp.limit, RATE_LIMITS.floodPerIp.windowMs);
  return result.allowed ? null : tooManyRequests(result);
}

/**
 * 按「客户端 IP + 学号」限请求速率。不用纯 IP 是因为校园网大量学生共用出口 IP，
 * 按 IP 限会误伤；这里只负责阻止对同一张票的持续轰炸。
 */
export function guardPerStudent(
  request: Request,
  studentNumber: string,
  spec: WindowSpec
): NextResponse | null {
  const ip = resolveIp(request);
  if (!ip) return null;

  const key = `student:${spec.limit}:${ip}:${studentNumber.trim().toLowerCase()}`;
  const result = consumeRateLimit(key, spec.limit, spec.windowMs);
  return result.allowed ? null : tooManyRequests(result);
}

/**
 * 枚举防线。学号可被连续枚举，所以「换一个学号就换一个桶」的限速挡不住姓名猜测；
 * 但直接按 IP 累计失败次数又会在共用出口 IP 的校园网里误伤所有人。
 * 折中做法是按「该 IP 下失败过的不同学号数」判断：正常用户重试自己的学号只占一个名额，
 * 枚举则必然冒出大量不同学号。
 */
export function guardFailures(request: Request, studentNumber: string): NextResponse | null {
  const ip = resolveIp(request);
  if (!ip) return null;

  const numberKey = `failnum:${ip}:${studentNumber.trim().toLowerCase()}`;
  const perNumber = peekRateLimit(
    numberKey,
    RATE_LIMITS.failedPerStudentIp.limit,
    RATE_LIMITS.failedPerStudentIp.windowMs
  );
  if (!perNumber.allowed) return tooManyRequests(perNumber);

  const spec = RATE_LIMITS.failedDistinctNumbersPerIp;
  const distinct = countFailedStudentNumbers(ip, spec.windowMs);
  if (distinct >= spec.limit) {
    return tooManyRequests({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(spec.windowMs / 1000),
    });
  }

  return null;
}

/** 在确认查询失败后调用，累计失败额度。 */
export function noteFailure(request: Request, studentNumber: string) {
  const ip = resolveIp(request);
  if (!ip) return;

  const normalized = studentNumber.trim().toLowerCase();
  consumeRateLimit(
    `failnum:${ip}:${normalized}`,
    RATE_LIMITS.failedPerStudentIp.limit,
    RATE_LIMITS.failedPerStudentIp.windowMs
  );
  noteFailedStudentNumber(ip, normalized, RATE_LIMITS.failedDistinctNumbersPerIp.windowMs);
}

/** 口令登录的爆破保护。恒定时间比较在无限次尝试下形同虚设，必须限速。 */
export function guardLogin(request: Request): NextResponse | null {
  const ip = resolveIp(request);
  if (!ip) return null;

  const result = consumeRateLimit(
    `login:${ip}`,
    RATE_LIMITS.loginPerIp.limit,
    RATE_LIMITS.loginPerIp.windowMs
  );
  return result.allowed ? null : tooManyRequests(result);
}
