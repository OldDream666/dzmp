import { NextResponse } from "next/server";
import { z } from "zod";
import { getTicketByStudent } from "@/lib/tickets";
import { guardFailures, guardFlood, guardPerStudent, noteFailure } from "@/lib/rate-guard";
import { RATE_LIMITS } from "@/lib/rate-limit";

const schema = z.object({
  name: z.string().min(1),
  studentNumber: z.string().min(1),
});

export async function POST(request: Request) {
  const flood = guardFlood(request);
  if (flood) return flood;

  try {
    const json = await request.json();
    const payload = schema.parse(json);

    const limited = guardPerStudent(request, payload.studentNumber, RATE_LIMITS.lookupPerStudent);
    if (limited) return limited;

    const blocked = guardFailures(request, payload.studentNumber);
    if (blocked) return blocked;

    const result = await getTicketByStudent(payload.name, payload.studentNumber);

    if (!result) {
      noteFailure(request, payload.studentNumber);
      return NextResponse.json({ message: "未找到门票" }, { status: 404 });
    }

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ message: error.issues[0]?.message ?? "参数错误" }, { status: 400 });
    }

    console.error("refresh qr error", error);
    return NextResponse.json({ message: "刷新失败" }, { status: 500 });
  }
}
