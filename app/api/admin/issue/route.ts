import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { issueTicket } from "@/lib/tickets";
import { requireSessionRole } from "@/lib/auth";

const schema = z.object({
  studentName: z.string().min(1, "姓名不能为空"),
  studentNumber: z.string().min(1, "学号/工号不能为空"),
  issuedBy: z.string().min(1, "发放人不能为空"),
});

export async function POST(request: NextRequest) {
  try {
    requireSessionRole(request, "admin");
    const payload = schema.parse(await request.json());
    const result = await issueTicket(payload);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ message: error.issues[0]?.message ?? "参数错误" }, { status: 400 });
    }

    if ((error as Error & { status?: number }).status === 401) {
      return NextResponse.json({ message: "未授权" }, { status: 401 });
    }

    console.error("issue ticket error", error);
    return NextResponse.json({ message: "发放门票失败" }, { status: 500 });
  }
}
