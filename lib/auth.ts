import { NextRequest } from "next/server";
import { getServerEnv } from "@/lib/env";

export function assertAdminToken(request: NextRequest) {
  const provided = request.headers.get("x-admin-token") || extractBearer(request.headers.get("authorization"));
  const { ADMIN_API_TOKEN } = getServerEnv();

  if (!provided || provided !== ADMIN_API_TOKEN) {
    const error = new Error("未授权的请求");
    (error as Error & { status?: number }).status = 401;
    throw error;
  }
}

function extractBearer(value: string | null) {
  if (!value) return null;
  if (value.toLowerCase().startsWith("bearer ")) {
    return value.slice(7);
  }
  return null;
}
