import { test } from "node:test";
import assert from "node:assert/strict";
import { decodePayload, QR_MAX_AGE_MS, signQrPayload, verifyQrPayload } from "../lib/qr.ts";

const SECRET = "test-secret-0123456789abcdef";
const TICKET_ID = "11111111-1111-4111-8111-111111111111";
const BASE_TS = 1_700_000_000_000;

test("正常签发的二维码验证通过", () => {
  const payload = signQrPayload(TICKET_ID, SECRET, BASE_TS);
  const result = verifyQrPayload(payload, SECRET, BASE_TS);

  assert.equal(result.isValid, true);
  assert.equal(result.isFresh, true);
  assert.equal(result.ticketId, TICKET_ID);
  assert.equal(result.ts, BASE_TS);
});

test("换成别的密钥就验不过", () => {
  const payload = signQrPayload(TICKET_ID, SECRET, BASE_TS);
  const result = verifyQrPayload(payload, "another-secret-0123456789", BASE_TS);

  assert.equal(result.isValid, false);
});

test("篡改时间戳会导致签名失效", () => {
  const payload = signQrPayload(TICKET_ID, SECRET, BASE_TS);
  const renewed = decodePayload(payload);
  const tampered = Buffer.from(
    JSON.stringify({ ...renewed, ts: BASE_TS + 1000 }),
    "utf-8"
  ).toString("base64url");

  const result = verifyQrPayload(tampered, SECRET, BASE_TS + 1000);
  assert.equal(result.isValid, false);
});

test("有效期为 30 秒，边界上仍算新鲜、越界即过期", () => {
  const payload = signQrPayload(TICKET_ID, SECRET, BASE_TS);

  const atBoundary = verifyQrPayload(payload, SECRET, BASE_TS + QR_MAX_AGE_MS);
  const overBoundary = verifyQrPayload(payload, SECRET, BASE_TS + QR_MAX_AGE_MS + 1);

  assert.equal(atBoundary.isFresh, true);
  assert.equal(overBoundary.isFresh, false);
});

test("结构不完整的载荷解码时抛错", () => {
  const bad = Buffer.from(JSON.stringify({ ticketId: TICKET_ID }), "utf-8").toString("base64url");
  assert.throws(() => decodePayload(bad));
});
