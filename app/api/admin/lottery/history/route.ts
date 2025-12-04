import { NextRequest, NextResponse } from "next/server";
import { requireSessionRole } from "@/lib/auth";
import { listLotteryResults } from "@/lib/lottery";

export async function GET(request: NextRequest) {
  try {
    requireSessionRole(request, ["admin", "lottery"]);
    const { searchParams } = new URL(request.url);
    const limitParam = searchParams.get("limit");
    const limit = limitParam ? Math.min(Math.max(Number(limitParam), 1), 200) : 30;
    const results = await listLotteryResults(limit);
    return NextResponse.json({ results });
  } catch (error) {
    if ((error as Error & { status?: number }).status === 401) {
      return NextResponse.json({ message: "未授权" }, { status: 401 });
    }
    console.error("lottery history error", error);
    return NextResponse.json({ message: "历史记录获取失败" }, { status: 500 });
  }
}
