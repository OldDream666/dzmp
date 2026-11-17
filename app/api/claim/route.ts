import { NextResponse } from "next/server";
import { z } from "zod";
import { claimTicketForStudent, ClaimError } from "@/lib/claim";
import { guardFailures, guardFlood, guardPerStudent, noteFailure } from "@/lib/rate-guard";
import { RATE_LIMITS } from "@/lib/rate-limit";

const STUDENT_NUMBER_PATTERN = /^[0-9A-Za-z-]+$/;

const schema = z.object({
  name: z.string().trim().min(1, "请输入姓名"),
  studentNumber: z
    .string()
    .trim()
    .min(1, "请输入学号/工号")
    .max(32, "学号/工号长度异常")
    .regex(STUDENT_NUMBER_PATTERN, "学号/工号仅支持数字、字母或连字符"),
});

export async function POST(request: Request) {
  const flood = guardFlood(request);
  if (flood) return flood;

  let studentNumber = "";

  try {
    const payload = schema.parse(await request.json());
    studentNumber = payload.studentNumber;

    const limited = guardPerStudent(request, payload.studentNumber, RATE_LIMITS.claimPerStudent);
    if (limited) return limited;

    const blocked = guardFailures(request, payload.studentNumber);
    if (blocked) return blocked;

    const result = await claimTicketForStudent(payload.name, payload.studentNumber);
    return NextResponse.json({ ...result.payload, alreadyClaimed: result.alreadyClaimed });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ message: error.issues[0]?.message ?? "参数错误" }, { status: 400 });
    }
    if (error instanceof ClaimError) {
      if (error.code === "not_found" || error.code === "name_mismatch") {
        noteFailure(request, studentNumber);
      }
      const status = error.code === "not_found" ? 404 : 409;
      return NextResponse.json({ message: error.message, code: error.code }, { status });
    }
    console.error("claim ticket error", error);
    return NextResponse.json({ message: "领票失败，请稍后再试" }, { status: 500 });
  }
}
