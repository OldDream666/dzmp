export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

// 单进程部署，进程内计数即可；超过阈值时顺带清理过期桶，避免内存无界增长
const PRUNE_THRESHOLD = 5000;

function pruneExpired(now: number) {
  for (const [key, bucket] of buckets) {
    if (now >= bucket.resetAt) {
      buckets.delete(key);
    }
  }
}

/**
 * 固定窗口计数器。key 由调用方拼装（建议包含作用域与标识），
 * now 可注入以便测试窗口边界。
 */
export function consumeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now()
): RateLimitResult {
  if (buckets.size > PRUNE_THRESHOLD) {
    pruneExpired(now);
  }

  const bucket = buckets.get(key);

  if (!bucket || now >= bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: 0 };
  }

  if (bucket.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  bucket.count += 1;
  return { allowed: true, remaining: limit - bucket.count, retryAfterSeconds: 0 };
}

/** 仅用于测试，重置全部计数。 */
export function resetRateLimits() {
  buckets.clear();
}

/** 取客户端 IP。应用仅经反向代理对外时，优先信任代理写入的 X-Forwarded-For。 */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  return "unknown";
}

type WindowSpec = { limit: number; windowMs: number };

export const RATE_LIMITS = {
  /** 单个 客户端+学号 的查询/刷码预算，需高于前端轮询频率（约 14 次/分钟） */
  lookupPerStudent: { limit: 40, windowMs: 60_000 } satisfies WindowSpec,
  /** 领票是低频动作，收紧一些 */
  claimPerStudent: { limit: 10, windowMs: 60_000 } satisfies WindowSpec,
  /**
   * 粗粒度的单 IP 洪水兜底。校园网常见大量学生共用出口 IP，
   * 因此这里不能设得太紧，它只用于挡住明显的洪水，不承担身份校验职责。
   */
  floodPerIp: { limit: 1500, windowMs: 60_000 } satisfies WindowSpec,
} as const;
