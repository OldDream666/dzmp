import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { NextRequest } from "next/server";
import { getServerEnv } from "@/lib/env";

export type SessionRole = "admin" | "checkin" | "lottery";

interface SessionPayload {
  role: SessionRole;
  exp: number;
  iat: number;
  nonce: string;
}

const SESSION_COOKIE_NAME = "dzmp_session";
const SESSION_DURATION_MS = 1000 * 60 * 120; // 120 minutes

function getRoleSecret(role: SessionRole) {
  const env = getServerEnv();
  switch (role) {
    case "admin":
      return env.ADMIN_API_TOKEN;
    case "checkin":
      return env.CHECKIN_API_TOKEN;
    case "lottery":
      return env.LOTTERY_API_TOKEN;
    default:
      throw new Error(`Unknown role: ${role}`);
  }
}

function getSessionSecret() {
  return getServerEnv().SESSION_SECRET;
}

// 口令与签名比较使用恒定时间算法，避免通过响应耗时逐字符推断
function safeEqual(a: string, b: string) {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function signSegment(segment: string) {
  return createHmac("sha256", getSessionSecret()).update(segment).digest("base64url");
}

function encodeSession(payload: SessionPayload) {
  const segment = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = signSegment(segment);
  return `${segment}.${signature}`;
}

function decodeSession(token: string | null): SessionPayload | null {
  if (!token) return null;
  const [segment, signature] = token.split(".");
  if (!segment || !signature) return null;
  const expected = signSegment(segment);
  if (!safeEqual(signature, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(segment, "base64url").toString("utf-8")) as SessionPayload;
    if (!payload.exp || !payload.role || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function buildCookie(value: string, maxAgeMs: number) {
  const encoded = encodeURIComponent(value);
  const expires = new Date(Date.now() + maxAgeMs);
  const maxAgeSeconds = Math.floor(maxAgeMs / 1000);
  const secure = process.env.NODE_ENV === "production" ? " Secure;" : "";
  return `${SESSION_COOKIE_NAME}=${encoded}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}; Expires=${expires.toUTCString()};${secure}`;
}

function buildClearCookie() {
  const secure = process.env.NODE_ENV === "production" ? " Secure;" : "";
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0; Expires=${new Date(0).toUTCString()};${secure}`;
}

export function verifyRoleCredential(role: SessionRole, candidate: string) {
  if (!candidate) return false;
  return safeEqual(candidate, getRoleSecret(role));
}

export function createSessionCookie(role: SessionRole) {
  const now = Date.now();
  const payload: SessionPayload = {
    role,
    iat: now,
    exp: now + SESSION_DURATION_MS,
    nonce: randomBytes(8).toString("hex"),
  };
  return { cookie: buildCookie(encodeSession(payload), SESSION_DURATION_MS), payload };
}

export function destroySessionCookie() {
  return buildClearCookie();
}

export function readSession(request: NextRequest): SessionPayload | null {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
  return decodeSession(token);
}

function unauthorized() {
  const error = new Error("未授权的请求");
  (error as Error & { status?: number }).status = 401;
  return error;
}

export function requireSessionRole(request: NextRequest, roles: SessionRole | SessionRole[]) {
  const allowed = Array.isArray(roles) ? roles : [roles];
  const session = readSession(request);
  if (!session || !allowed.includes(session.role)) {
    throw unauthorized();
  }
  return session;
}
