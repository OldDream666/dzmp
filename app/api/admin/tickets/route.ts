import { NextRequest, NextResponse } from "next/server";
import { listTickets } from "@/lib/tickets";
import { requireSessionRole } from "@/lib/auth";

export async function GET(request: NextRequest) {
  try {
    requireSessionRole(request, "admin");
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("q") ?? undefined;
    const limit = searchParams.get("limit") ? Number(searchParams.get("limit")) : undefined;
    const page = searchParams.get("page") ? Number(searchParams.get("page")) : undefined;
    const result = await listTickets({ search, limit, page });
    return NextResponse.json(result);
  } catch (error) {
    if ((error as Error & { status?: number }).status === 401) {
      return NextResponse.json({ message: "未授权" }, { status: 401 });
    }

    console.error("list tickets error", error);
    return NextResponse.json({ message: "查询失败" }, { status: 500 });
  }
}
