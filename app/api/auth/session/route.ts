import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/auth";

export async function GET(request: NextRequest) {
  const session = readSession(request);
  if (!session) {
    return NextResponse.json({ role: null });
  }
  return NextResponse.json({ role: session.role, expiresAt: session.exp });
}
