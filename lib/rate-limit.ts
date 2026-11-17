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

// 记录每个出口 IP 在时间窗内「失败过的不同学号」
const failedNumbersByIp = new Map<string, Map<string, number>>();

let warnedMissingIp = false;

// 单进程部署，进程内计数即可；超过阈值时顺带清理过期桶，避免内存无界增长
const PRUNE_THRESHOLD = 5000;

function pruneExpired(now: number) {
  for (const [key, bucket] of buckets) {
    if (now >= bucket.resetAt) {
      buckets.delete(key);
    }
  }
}

function retryAfter(bucket: Bucket, now: number) {
  return Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
}

/** 只读检查，不消耗额度。用于「先判断是否已被封禁，再决定要不要计入」。 */
export function peekRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now()
): RateLimitResult {
  const bucket = buckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    return { allowed: true, remaining: limit, retryAfterSeconds: 0 };
  }
  if (bucket.count >= limit) {
    return { allowed: false, remaining: 0, retryAfterSeconds: retryAfter(bucket, now) };
  }
  return { allowed: true, remaining: limit - bucket.count, retryAfterSeconds: 0 };
}

/** 固定窗口计数器。now 可注入以便测试窗口边界。 */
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
    return { allowed: false, remaining: 0, retryAfterSeconds: retryAfter(bucket, now) };
  }

  bucket.count += 1;
  return { allowed: true, remaining: limit - bucket.count, retryAfterSeconds: 0 };
}

/** 仅用于测试，重置全部计数。 */
export function resetRateLimits() {
  buckets.clear();
  failedNumbersByIp.clear();
}

export interface WindowSpec {
  limit: number;
  windowMs: number;
}

/**
 * 记录一次失败涉及到的学号。枚举的特征是「同一出口 IP 下冒出大量不同学号」，
 * 因此这里按不同学号去重计数，而不是累计失败次数——后者在校园共用出口 IP 的
 * 场景里会被正常用户的重试迅速吃满，反而把所有人挡在门外。
 */
export function noteFailedStudentNumber(
  ip: string,
  studentNumber: string,
  windowMs: number,
  now: number = Date.now()
) {
  let perIp = failedNumbersByIp.get(ip);
  if (!perIp) {
    perIp = new Map();
    failedNumbersByIp.set(ip, perIp);
  }

  for (const [number, at] of perIp) {
    if (now - at >= windowMs) perIp.delete(number);
  }

  if (!perIp.has(studentNumber)) {
    perIp.set(studentNumber, now);
  }
}

export function countFailedStudentNumbers(ip: string, windowMs: number, now: number = Date.now()): number {
  const perIp = failedNumbersByIp.get(ip);
  if (!perIp) return 0;

  let count = 0;
  for (const [number, at] of perIp) {
    if (now - at < windowMs) count += 1;
    else perIp.delete(number);
  }
  return count;
}

/** 解析不到来源 IP 时只告警一次，避免日志被刷爆，也避免静默失去整层限流。 */
export function warnMissingClientIpOnce() {
  if (warnedMissingIp) return;
  warnedMissingIp = true;
  console.warn(
    "未能从请求头解析客户端 IP（缺少 X-Forwarded-For / X-Real-IP），按 IP 的限流已跳过。请检查反向代理是否覆盖该头部。"
  );
}

export const RATE_LIMITS = {
  /** 单个 客户端+学号 的查询/刷码预算，需高于前端轮询频率（约 14 次/分钟） */
  lookupPerStudent: { limit: 40, windowMs: 60_000 },
  /** 领票是低频动作，收紧一些 */
  claimPerStudent: { limit: 10, windowMs: 60_000 },
  /**
   * 粗粒度的单 IP 洪水兜底。校园网大量学生共用出口 IP，
   * 因此这里不能设得太紧，它只挡明显的洪水。
   */
  floodPerIp: { limit: 1500, windowMs: 60_000 },
  /**
   * 真正的枚举防线：只对「查询失败」计数。
   * 枚举学号必须靠猜姓名，每次猜错都消耗这里；正常学生输错几次不会触顶。
   */
  failedPerStudentIp: { limit: 5, windowMs: 600_000 },
  /**
   * 真正的枚举防线：同一出口 IP 下去重的失败学号数量。
   * 只对「查询失败」计数，且按学号去重——正常用户反复重试自己的学号只占 1 个名额，
   * 而枚举必须冒出大量不同学号，因此这里是唯一按「最坏峰值」定也不误伤正常人的维度。
   */
  failedDistinctNumbersPerIp: { limit: 20, windowMs: 600_000 },
  /**
   * 三端口令的爆破保护。
   * 上限需高于「活动开始时 8 名检票员 + 管理员 + 抽奖主持人共用同一出口 IP 连续登录」
   * 这一正常峰值，否则会误封自己人。
   */
  loginPerIp: { limit: 30, windowMs: 600_000 },
} as const satisfies Record<string, WindowSpec>;

/**
 * 取客户端 IP。
 *
 * 只取 X-Forwarded-For 最右侧一项：该值由我们信任的反向代理追加，
 * 客户端无法伪造；最左侧一项来自客户端自述，取它等于把限流交给攻击者。
 * 因此反向代理必须覆盖而非透传客户端自带的 XFF。
 *
 * 无法判断来源时返回 null，调用方应跳过按 IP 的限流——
 * 宁可退化为不限流，也不要让所有请求挤进同一个 "unknown" 桶。
 */
export function clientIp(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    const rightmost = parts[parts.length - 1];
    if (rightmost) return rightmost;
  }

  const realIp = headers.get("x-real-ip");
  if (realIp) return realIp.trim();

  return null;
}
