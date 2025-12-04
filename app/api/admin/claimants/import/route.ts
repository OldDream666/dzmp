import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { requireSessionRole } from "@/lib/auth";
import { dbQuery } from "@/lib/db";
import { upsertClaimant } from "@/lib/claim";

interface BulkFailure {
  row: number;
  reason: string;
}

function extractText(cell: ExcelJS.Cell | undefined) {
  if (!cell) return "";
  const value = cell.text ?? cell.value;
  if (value == null) return "";
  return String(value).trim();
}

export async function POST(request: NextRequest) {
  try {
    requireSessionRole(request, "admin");
    const formData = await request.formData();
    const file = formData.get("file");

    if (!file || typeof file === "string") {
      return NextResponse.json({ message: "请上传 Excel 文件" }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(arrayBuffer as ExcelJS.Buffer);
    const worksheet = workbook.worksheets[0];

    if (!worksheet) {
      return NextResponse.json({ message: "未在文件中找到工作表" }, { status: 400 });
    }

    const validationFailures: BulkFailure[] = [];
    const entries: { row: number; studentName: string; studentNumber: string; origin: string | null }[] = [];

    worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const studentName = extractText(row.getCell(1));
      const studentNumber = extractText(row.getCell(2));
      const origin = extractText(row.getCell(3)) || null;

      if (!studentName || !studentNumber) {
        if (!studentName && !studentNumber) {
          return;
        }
        validationFailures.push({ row: rowNumber, reason: "姓名或学号/工号缺失" });
        return;
      }

      entries.push({ row: rowNumber, studentName, studentNumber, origin });
    });

    let success = 0;
    const runtimeFailures: BulkFailure[] = [];
    for (const entry of entries) {
      try {
        const existingTicket = await dbQuery<{ id: string }>(
          `SELECT id FROM tickets WHERE student_number = $1 LIMIT 1`,
          [entry.studentNumber]
        );
        if (existingTicket.rowCount) {
          runtimeFailures.push({ row: entry.row, reason: "该学号已拥有门票" });
          continue;
        }
        await upsertClaimant({
          studentName: entry.studentName,
          studentNumber: entry.studentNumber,
          origin: entry.origin,
        });
        success += 1;
      } catch (error) {
        runtimeFailures.push({ row: entry.row, reason: (error as Error).message ?? "导入失败" });
      }
    }

    const failures = [...validationFailures, ...runtimeFailures];
    const summary = {
      total: entries.length + validationFailures.length,
      success,
      failed: failures.length,
    };

    return NextResponse.json({ summary, failures });
  } catch (error) {
    console.error("claimant import error", error);
    if ((error as Error & { status?: number }).status === 401) {
      return NextResponse.json({ message: "未授权" }, { status: 401 });
    }
    return NextResponse.json({ message: "导入领票名单失败" }, { status: 500 });
  }
}
