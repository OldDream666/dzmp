import { NextResponse } from "next/server";
import { clientIp, consumeRateLimit, RATE_LIMITS, type RateLimitResult } from "@/lib/rate-limit";

function tooManyRequests(result: RateLimitResult) {
  return NextResponse.json(
    { message: "请求过于频繁，请稍后再试" },
    { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } }
  );
}

/** 解析请求体之前的粗粒度洪水兜底。 */
export function guardFlood(request: Request): NextResponse | null {
  const key = `flood:${clientIp(request.headers)}`;
  const result = consumeRateLimit(key, RATE_LIMITS.floodPerIp.limit, RATE_LIMITS.floodPerIp.windowMs);
  return result.allowed ? null : tooManyRequests(result);
}

/**
 * 按「客户端 IP + 学号」限流。不用纯 IP 是因为校园网大量学生共用出口 IP，
 * 按 IP 限会误伤；按学号限可以挡住对同一张票的持续试探。
 */
export function guardPerStudent(
  request: Request,
  studentNumber: string,
  spec: { limit: number; windowMs: number }
): NextResponse | null {
  const key = `student:${spec.limit}:${clientIp(request.headers)}:${studentNumber.trim().toLowerCase()}`;
  const result = consumeRateLimit(key, spec.limit, spec.windowMs);
  return result.allowed ? null : tooManyRequests(result);
}
