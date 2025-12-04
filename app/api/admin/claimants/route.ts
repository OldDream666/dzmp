import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionRole } from "@/lib/auth";
import { dbQuery } from "@/lib/db";
import { listClaimants, removeClaimants, ClaimantFilter, upsertClaimant } from "@/lib/claim";

function parseFilter(value: string | null): ClaimantFilter {
  if (value === "claimed" || value === "unclaimed") {
    return value;
  }
  return "all";
}

export async function GET(request: NextRequest) {
  try {
    requireSessionRole(request, "admin");
    const { searchParams } = new URL(request.url);
    const page = Number(searchParams.get("page") ?? "1");
    const limit = Number(searchParams.get("limit") ?? "50");
    const search = searchParams.get("q")?.trim();
    const claimed = parseFilter(searchParams.get("claimed"));

    const result = await listClaimants({
      page: Number.isNaN(page) ? 1 : page,
      limit: Number.isNaN(limit) ? 50 : limit,
      search,
      claimed,
    });

    return NextResponse.json(result);
  } catch (error) {
    if ((error as Error & { status?: number }).status === 401) {
      return NextResponse.json({ message: "未授权" }, { status: 401 });
    }
    console.error("list claimants error", error);
    return NextResponse.json({ message: "获取领票名单失败" }, { status: 500 });
  }
}

const deleteSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, "请选择至少一条记录"),
});

const createSchema = z.object({
  studentName: z.string().trim().min(1, "请输入姓名"),
  studentNumber: z.string().trim().min(1, "请输入学号/工号"),
  origin: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value && value.length ? value : null)),
});

export async function POST(request: NextRequest) {
  try {
    requireSessionRole(request, "admin");
    const payload = createSchema.parse(await request.json());
    const existingTicket = await dbQuery<{ id: string }>(
      `SELECT id FROM tickets WHERE student_number = $1 LIMIT 1`,
      [payload.studentNumber]
    );
    if (existingTicket.rowCount) {
      return NextResponse.json({ message: "该学号已拥有门票，请勿重复添加" }, { status: 400 });
    }
    await upsertClaimant(payload);
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ message: error.issues[0]?.message ?? "参数错误" }, { status: 400 });
    }
    if ((error as Error & { status?: number }).status === 401) {
      return NextResponse.json({ message: "未授权" }, { status: 401 });
    }
    console.error("create claimant error", error);
    return NextResponse.json({ message: "新增待领票记录失败" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    requireSessionRole(request, "admin");
    const payload = deleteSchema.parse(await request.json());
    const removed = await removeClaimants(payload.ids);
    return NextResponse.json({ removed });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ message: error.issues[0]?.message ?? "参数错误" }, { status: 400 });
    }
    if ((error as Error & { status?: number }).status === 401) {
      return NextResponse.json({ message: "未授权" }, { status: 401 });
    }
    console.error("remove claimants error", error);
    return NextResponse.json({ message: "删除名单失败" }, { status: 500 });
  }
}
