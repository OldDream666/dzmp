import { NextRequest, NextResponse } from "next/server";
import { requireSessionRole } from "@/lib/auth";

export async function POST(request: NextRequest) {
  try {
    requireSessionRole(request, "admin");
    return NextResponse.json({ ok: true });
  } catch (error) {
    if ((error as Error & { status?: number }).status === 401) {
      return NextResponse.json({ message: "未授权" }, { status: 401 });
    }
    console.error("verify admin token error", error);
    return NextResponse.json({ message: "验证失败" }, { status: 500 });
  }
}
