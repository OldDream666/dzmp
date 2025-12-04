import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionRole } from "@/lib/auth";
import { checkInTicket } from "@/lib/tickets";

const schema = z.object({
  qrPayload: z.string().min(10, "二维码内容异常"),
  gate: z.string().optional(),
  verifier: z.string().optional(),
});

export async function POST(request: NextRequest) {
  try {
    requireSessionRole(request, ["admin", "checkin"]);
    const payload = schema.parse(await request.json());
    const result = await checkInTicket(payload.qrPayload, payload.gate ?? "", payload.verifier ?? "");

    if (!result.success) {
      return NextResponse.json(result, { status: 409 });
    }

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ message: error.issues[0]?.message ?? "参数错误" }, { status: 400 });
    }

    if ((error as Error & { status?: number }).status === 401) {
      return NextResponse.json({ message: "未授权" }, { status: 401 });
    }

    console.error("check-in error", error);
    return NextResponse.json({ message: "检票失败" }, { status: 500 });
  }
}
