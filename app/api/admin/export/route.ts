import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { Buffer } from "node:buffer";
import { z } from "zod";
import { requireSessionRole } from "@/lib/auth";
import { getAllTickets } from "@/lib/tickets";

const schema = z.object({
  search: z.string().optional().nullable(),
});

export async function POST(request: NextRequest) {
  try {
    requireSessionRole(request, "admin");
    const payload = schema.parse(await request.json().catch(() => ({})));
    const tickets = await getAllTickets(payload.search);

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Tickets");
    sheet.columns = [
      { header: "姓名", key: "studentName", width: 16 },
      { header: "学号/工号", key: "studentNumber", width: 16 },
      { header: "门票编号", key: "ticketCode", width: 14 },
      { header: "状态", key: "status", width: 12 },
      { header: "发放人", key: "issuedBy", width: 16 },
      { header: "发放时间", key: "issuedAt", width: 22 },
      { header: "核验时间", key: "checkedInAt", width: 22 },
      { header: "核验闸口", key: "checkedInGate", width: 16 },
      { header: "检票员", key: "checkedInVerifier", width: 16 },
    ];

    tickets.forEach((ticket) => {
      sheet.addRow({
        studentName: ticket.studentName,
        studentNumber: ticket.studentNumber,
        ticketCode: ticket.ticketCode ?? "-",
        status: ticket.status,
        issuedBy: ticket.issuedBy ?? "-",
        issuedAt: ticket.issuedAt,
        checkedInAt: ticket.checkedInAt ?? "-",
        checkedInGate: ticket.checkedInGate ?? "-",
        checkedInVerifier: ticket.checkedInVerifier ?? "-",
      });
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const fileName = `tickets-${Date.now()}.xlsx`;
    return new NextResponse(Buffer.from(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileName}"`,
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ message: error.issues[0]?.message ?? "参数错误" }, { status: 400 });
    }
    if ((error as Error & { status?: number }).status === 401) {
      return NextResponse.json({ message: "未授权" }, { status: 401 });
    }
    console.error("export tickets error", error);
    return NextResponse.json({ message: "导出失败" }, { status: 500 });
  }
}
