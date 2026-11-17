import { NextResponse } from "next/server";
import { z } from "zod";
import { getTicketByStudent } from "@/lib/tickets";
import { guardFailures, guardFlood, guardPerStudent, noteFailure } from "@/lib/rate-guard";
import { RATE_LIMITS } from "@/lib/rate-limit";

const STUDENT_NUMBER_PATTERN = /^[0-9A-Za-z-]+$/;

const payloadSchema = z.object({
  name: z.string().trim().min(1, "请输入姓名"),
  studentNumber: z
    .string()
    .trim()
    .min(1, "请输入学号/工号")
    .max(32, "学号/工号长度异常")
    .regex(STUDENT_NUMBER_PATTERN, "学号/工号仅支持数字、字母或连字符"),
});

function errorResponse(status: number, code: string, message: string, hint: string) {
  return NextResponse.json({ code, message, hint }, { status });
}

export async function POST(request: Request) {
  const flood = guardFlood(request);
  if (flood) return flood;

  try {
    const json = await request.json();
    const payload = payloadSchema.parse(json);

    const limited = guardPerStudent(request, payload.studentNumber, RATE_LIMITS.lookupPerStudent);
    if (limited) return limited;

    const blocked = guardFailures(request, payload.studentNumber);
    if (blocked) return blocked;

    const result = await getTicketByStudent(payload.name, payload.studentNumber);

    if (!result) {
      noteFailure(request, payload.studentNumber);
      return errorResponse(
        404,
        "NOT_FOUND",
        "未找到对应门票",
        "请确认姓名与学号/工号一致，如确认填写的信息是否正确。"
      );
    }

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse(
        400,
        "INVALID_INPUT",
        error.issues[0]?.message ?? "参数错误",
        "请完整正确填写姓名与学号/工号。"
      );
    }

    console.error("lookup ticket error", error);
    return errorResponse(500, "SERVER_ERROR", "查询失败，请稍后再试", "系统繁忙，请稍后重试或联系管理员人工处理。");
  }
}
