import { NextRequest, NextResponse } from "next/server";
import { assertAdminToken } from "@/lib/auth";
import { getTicketStats } from "@/lib/tickets";

export async function GET(request: NextRequest) {
  try {
    assertAdminToken(request);
    const stats = await getTicketStats();
    return NextResponse.json(stats);
  } catch (error) {
    if ((error as Error & { status?: number }).status === 401) {
      return NextResponse.json({ message: "未授权" }, { status: 401 });
    }
    console.error("stats endpoint error", error);
    return NextResponse.json({ message: "统计失败" }, { status: 500 });
  }
}
