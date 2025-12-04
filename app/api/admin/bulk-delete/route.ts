import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionRole } from "@/lib/auth";
import { deleteTicket } from "@/lib/tickets";

const schema = z.object({
  ticketIds: z.array(z.string().uuid({ message: "ticketId 必须是 UUID" })).min(1, "请选择至少一条门票"),
});

export async function POST(request: NextRequest) {
  try {
    requireSessionRole(request, "admin");
    const payload = schema.parse(await request.json());

    const failures: { ticketId: string; reason: string }[] = [];
    let success = 0;

    for (const ticketId of payload.ticketIds) {
      try {
        const ticket = await deleteTicket(ticketId);
        if (!ticket) {
          failures.push({ ticketId, reason: "门票不存在" });
          continue;
        }
        success += 1;
      } catch (error) {
        failures.push({ ticketId, reason: (error as Error).message ?? "删除失败" });
      }
    }

    const summary = {
      total: payload.ticketIds.length,
      success,
      failed: failures.length,
    };

    return NextResponse.json({ summary, failures });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ message: error.issues[0]?.message ?? "参数错误" }, { status: 400 });
    }

    if ((error as Error & { status?: number }).status === 401) {
      return NextResponse.json({ message: "未授权" }, { status: 401 });
    }

    console.error("bulk delete error", error);
    return NextResponse.json({ message: "批量删除失败" }, { status: 500 });
  }
}
