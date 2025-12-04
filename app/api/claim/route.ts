import { NextResponse } from "next/server";
import { z } from "zod";
import { claimTicketForStudent, ClaimError } from "@/lib/claim";

const schema = z.object({
  name: z.string().min(1, "请输入姓名"),
  studentNumber: z.string().min(1, "请输入学号/工号"),
});

export async function POST(request: Request) {
  try {
    const payload = schema.parse(await request.json());
    const result = await claimTicketForStudent(payload.name, payload.studentNumber);
    return NextResponse.json({ ...result.payload, alreadyClaimed: result.alreadyClaimed });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ message: error.issues[0]?.message ?? "参数错误" }, { status: 400 });
    }
    if (error instanceof ClaimError) {
      const status =
        error.code === "not_found" ? 404 : error.code === "name_mismatch" ? 409 : 409;
      return NextResponse.json({ message: error.message, code: error.code }, { status });
    }
    console.error("claim ticket error", error);
    return NextResponse.json({ message: "领票失败，请稍后再试" }, { status: 500 });
  }
}
