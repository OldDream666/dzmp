import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionRole } from "@/lib/auth";
import { deleteTicket } from "@/lib/tickets";

const schema = z.object({
  ticketId: z.string().uuid({ message: "ticketId 必须是 UUID" }),
});

export async function POST(request: NextRequest) {
  try {
    requireSessionRole(request, "admin");
    const payload = schema.parse(await request.json());
    const ticket = await deleteTicket(payload.ticketId);

    if (!ticket) {
      return NextResponse.json({ message: "门票不存在" }, { status: 404 });
    }

    return NextResponse.json(ticket);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ message: error.issues[0]?.message ?? "参数错误" }, { status: 400 });
    }

    if ((error as Error & { status?: number }).status === 401) {
      return NextResponse.json({ message: "未授权" }, { status: 401 });
    }

    console.error("delete ticket error", error);
    return NextResponse.json({ message: "删除失败" }, { status: 500 });
  }
}
