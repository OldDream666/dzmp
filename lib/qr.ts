import { createHmac, randomBytes } from "crypto";

export const QR_MAX_AGE_MS = 1000 * 30; // 30 seconds

export type EncodedQrPayload = string;

export interface QrPayload {
  ticketId: string;
  ts: number;
  sig: string;
}

export function generateQrSecret() {
  return randomBytes(32).toString("hex");
}

export function encodePayload(payload: QrPayload): EncodedQrPayload {
  return Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
}

export function decodePayload(value: EncodedQrPayload): QrPayload {
  const raw = Buffer.from(value, "base64url").toString("utf-8");
  const parsed = JSON.parse(raw) as QrPayload;
  if (!parsed.ticketId || !parsed.ts || !parsed.sig) {
    throw new Error("Invalid QR payload structure");
  }
  return parsed;
}

export function signQrPayload(ticketId: string, qrSecret: string, timestamp = Date.now()): EncodedQrPayload {
  const base = `${ticketId}:${timestamp}`;
  const sig = createHmac("sha256", qrSecret).update(base).digest("base64url");
  return encodePayload({ ticketId, ts: timestamp, sig });
}

export function verifyQrPayload(value: EncodedQrPayload, qrSecret: string, now: number = Date.now()) {
  const payload = decodePayload(value);
  const expected = createHmac("sha256", qrSecret)
    .update(`${payload.ticketId}:${payload.ts}`)
    .digest("base64url");

  const isFresh = now - payload.ts <= QR_MAX_AGE_MS;
  const isValid = expected === payload.sig;

  return {
    ...payload,
    isFresh,
    isValid,
  };
}
