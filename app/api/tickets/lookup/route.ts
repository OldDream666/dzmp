import { NextResponse } from "next/server";
import { z } from "zod";
import { getTicketByStudent } from "@/lib/tickets";

const payloadSchema = z.object({
  name: z.string().min(1, "请输入姓名"),
  studentNumber: z.string().min(1, "请输入学号/工号"),
});

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = payloadSchema.parse(json);
    const result = await getTicketByStudent(payload.name, payload.studentNumber);

    if (!result) {
      return NextResponse.json({ message: "未找到对应门票" }, { status: 404 });
    }

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ message: error.issues[0]?.message ?? "参数错误" }, { status: 400 });
    }

    console.error("lookup ticket error", error);
    return NextResponse.json({ message: "查询失败，请稍后再试" }, { status: 500 });
  }
}
