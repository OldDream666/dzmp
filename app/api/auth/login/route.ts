import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSessionCookie, verifyRoleCredential } from "@/lib/auth";
import { guardLogin } from "@/lib/rate-guard";

const roles = ["admin", "checkin", "lottery"] as const;
const schema = z.object({
  role: z.enum(roles),
  token: z.string().min(1, "请输入口令"),
});

export async function POST(request: NextRequest) {
  // 恒定时间比较只能消除侧信道，挡不住无限次爆破，必须配限速
  const limited = guardLogin(request);
  if (limited) return limited;

  try {
    const payload = schema.parse(await request.json());
    if (!verifyRoleCredential(payload.role, payload.token)) {
      return NextResponse.json({ message: "口令不正确" }, { status: 401 });
    }
    const { cookie, payload: session } = createSessionCookie(payload.role);
    const response = NextResponse.json({ role: session.role, expiresAt: session.exp });
    response.headers.set("Set-Cookie", cookie);
    return response;
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ message: error.issues[0]?.message ?? "参数错误" }, { status: 400 });
    }
    console.error("auth login error", error);
    return NextResponse.json({ message: "登录失败" }, { status: 500 });
  }
}
