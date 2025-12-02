import { NextResponse } from "next/server";
import { z } from "zod";
import { getTicketByStudent } from "@/lib/tickets";

const schema = z.object({
  name: z.string().min(1),
  studentNumber: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = schema.parse(json);
    const result = await getTicketByStudent(payload.name, payload.studentNumber);

    if (!result) {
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
