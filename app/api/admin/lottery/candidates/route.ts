import { NextRequest, NextResponse } from "next/server";
import { requireSessionRole } from "@/lib/auth";
import { getLotteryCandidates } from "@/lib/lottery";

export async function GET(request: NextRequest) {
  try {
    requireSessionRole(request, ["admin", "lottery"]);
    const candidates = await getLotteryCandidates();
    return NextResponse.json({ candidates });
  } catch (error) {
    if ((error as Error & { status?: number }).status === 401) {
      return NextResponse.json({ message: "未授权" }, { status: 401 });
    }
    console.error("lottery candidates error", error);
    return NextResponse.json({ message: (error as Error).message ?? "候选名单获取失败" }, { status: 500 });
  }
}
