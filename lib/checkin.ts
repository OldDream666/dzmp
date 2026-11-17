export type CheckInOutcome =
  | "success"
  | "malformed_payload"
  | "not_found"
  | "invalid_signature"
  | "expired"
  | "revoked"
  | "already_checked_in";

export type TicketStatus = "issued" | "revoked" | "checked_in";

export interface CheckInTicketSnapshot {
  status: TicketStatus;
  checkedInAt: Date | null;
}

export interface QrVerification {
  isValid: boolean;
  isFresh: boolean;
}

export interface CheckInDecision {
  outcome: CheckInOutcome;
  success: boolean;
  reason?: string;
}

const REASON_TEXT: Record<Exclude<CheckInOutcome, "success">, string> = {
  malformed_payload: "二维码内容无效",
  not_found: "未找到门票",
  invalid_signature: "QR 签名无效",
  expired: "二维码已过期，请刷新",
  revoked: "门票已被撤销",
  already_checked_in: "门票已核验",
};

function reject(outcome: Exclude<CheckInOutcome, "success">): CheckInDecision {
  return { outcome, success: false, reason: REASON_TEXT[outcome] };
}

export function decideCheckIn(
  ticket: CheckInTicketSnapshot | null,
  verification: QrVerification | null
): CheckInDecision {
  if (!verification) return reject("malformed_payload");
  if (!ticket) return reject("not_found");
  if (!verification.isValid) return reject("invalid_signature");
  if (!verification.isFresh) return reject("expired");
  if (ticket.status === "revoked") return reject("revoked");
  if (ticket.checkedInAt) return reject("already_checked_in");
  return { outcome: "success", success: true };
}
