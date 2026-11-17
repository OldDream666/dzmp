import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decideCheckIn,
  payloadStateFor,
  type CheckInTicketSnapshot,
} from "../lib/checkin.ts";

const issuedTicket: CheckInTicketSnapshot = { status: "issued", checkedInAt: null };

const decodedPayload = (isValid = true, isFresh = true) => payloadStateFor(true, { isValid, isFresh });
const malformedPayload = () => payloadStateFor(false, null);

test("票号可解析但库中查不到票时返回 not_found", () => {
  // 复刻 checkInTicket 的真实入参：解码成功，但拿不到该票的 qr_secret，验签结果为空
  const decision = decideCheckIn(null, payloadStateFor(true, null));

  assert.equal(decision.outcome, "not_found");
  assert.equal(decision.success, false);
  assert.equal(decision.reason, "未找到门票");
});

test("载荷完全无法解码时才判为内容无效", () => {
  const decision = decideCheckIn(null, malformedPayload());

  assert.equal(decision.outcome, "malformed_payload");
  assert.equal(decision.reason, "二维码内容无效");
});

test("签名不匹配时判为签名无效", () => {
  const decision = decideCheckIn(issuedTicket, decodedPayload(false, true));

  assert.equal(decision.outcome, "invalid_signature");
});

test("签名有效但超时判为过期", () => {
  const decision = decideCheckIn(issuedTicket, decodedPayload(true, false));

  assert.equal(decision.outcome, "expired");
});

test("已撤销的门票即使签名有效也不能入场", () => {
  const decision = decideCheckIn({ status: "revoked", checkedInAt: null }, decodedPayload());

  assert.equal(decision.outcome, "revoked");
});

test("已核验的门票再次核验会被拒绝", () => {
  const decision = decideCheckIn({ status: "checked_in", checkedInAt: new Date() }, decodedPayload());

  assert.equal(decision.outcome, "already_checked_in");
  assert.equal(decision.reason, "门票已核验");
});

test("正常门票签到成功", () => {
  const decision = decideCheckIn(issuedTicket, decodedPayload());

  assert.equal(decision.outcome, "success");
  assert.equal(decision.success, true);
  assert.equal(decision.reason, undefined);
});

test("判定顺序与原有实现一致：先验签，再看状态", () => {
  const decision = decideCheckIn({ status: "revoked", checkedInAt: null }, decodedPayload(false, true));

  assert.equal(decision.outcome, "invalid_signature");
});

test("payloadStateFor 在解码成功但无验签结果时仍记为 decoded", () => {
  assert.deepEqual(payloadStateFor(true, null), { kind: "decoded", isValid: false, isFresh: false });
  assert.deepEqual(payloadStateFor(false, null), { kind: "malformed" });
});
