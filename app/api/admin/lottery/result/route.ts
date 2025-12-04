import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionRole } from "@/lib/auth";
import { recordLotteryWinner } from "@/lib/lottery";

const schema = z.object({
  ticketId: z.string().uuid({ message: "ticketId 必须是有效 UUID" }),
  prizeLabel: z.string().max(120).optional().nullable(),
  operator: z.string().max(120).optional().nullable(),
});

export async function POST(request: NextRequest) {
  try {
    requireSessionRole(request, ["admin", "lottery"]);
    const payload = schema.parse(await request.json());
    const result = await recordLotteryWinner({
      ticketId: payload.ticketId,
      prizeLabel: payload.prizeLabel,
      operator: payload.operator,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ message: error.issues[0]?.message ?? "参数错误" }, { status: 400 });
    }
    const typed = error as Error & { status?: number };
    if (typed.status === 401) {
      return NextResponse.json({ message: "未授权" }, { status: 401 });
    }
    if (typed.status) {
      return NextResponse.json({ message: typed.message }, { status: typed.status });
    }
    console.error("lottery result error", error);
    return NextResponse.json({ message: "记录中奖失败" }, { status: 500 });
  }
}
