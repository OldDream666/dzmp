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

/**
 * 载荷的解析状态。必须与「是否查到票」分开表达：
 * 票号能解析但库中无此票时，载荷并非格式无效，判定应落到 not_found。
 */
export type QrPayloadState =
  | { kind: "malformed" }
  | { kind: "decoded"; isValid: boolean; isFresh: boolean };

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

/**
 * 由「解码是否成功」与「验签结果」推导载荷状态。
 * 解码成功但验签结果缺失（例如查不到票、拿不到该票的 qr_secret）时，
 * 仍然记为 decoded，避免把「查无此票」误报成「内容无效」。
 */
export function payloadStateFor(
  decoded: boolean,
  verification: QrVerification | null
): QrPayloadState {
  if (!decoded) return { kind: "malformed" };
  return {
    kind: "decoded",
    isValid: verification?.isValid ?? false,
    isFresh: verification?.isFresh ?? false,
  };
}

export function decideCheckIn(
  ticket: CheckInTicketSnapshot | null,
  payload: QrPayloadState
): CheckInDecision {
  if (payload.kind === "malformed") return reject("malformed_payload");
  if (!ticket) return reject("not_found");
  if (!payload.isValid) return reject("invalid_signature");
  if (!payload.isFresh) return reject("expired");
  if (ticket.status === "revoked") return reject("revoked");
  if (ticket.checkedInAt) return reject("already_checked_in");
  return { outcome: "success", success: true };
}
