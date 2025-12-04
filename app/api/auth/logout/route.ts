import { NextResponse } from "next/server";
import { destroySessionCookie } from "@/lib/auth";

export async function POST() {
  const response = NextResponse.json({ ok: true });
  response.headers.set("Set-Cookie", destroySessionCookie());
  return response;
}
