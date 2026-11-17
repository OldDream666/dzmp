import { test } from "node:test";
import assert from "node:assert/strict";
import { decideCheckIn, type CheckInTicketSnapshot, type QrVerification } from "../lib/checkin.ts";

const validQr: QrVerification = { isValid: true, isFresh: true };
const issuedTicket: CheckInTicketSnapshot = { status: "issued", checkedInAt: null };

test("二维码无法解码时判为格式无效，而不是让请求崩掉", () => {
  const decision = decideCheckIn(null, null);
  assert.equal(decision.outcome, "malformed_payload");
  assert.equal(decision.success, false);
});

test("票不存在时返回 not_found，这条路径此前会因审计写入违反 NOT NULL 而变成 500", () => {
  const decision = decideCheckIn(null, validQr);
  assert.equal(decision.outcome, "not_found");
  assert.equal(decision.success, false);
  assert.equal(decision.reason, "未找到门票");
});

test("签名不匹配时判为签名无效", () => {
  const decision = decideCheckIn(issuedTicket, { isValid: false, isFresh: true });
  assert.equal(decision.outcome, "invalid_signature");
});

test("签名有效但超时判为过期", () => {
  const decision = decideCheckIn(issuedTicket, { isValid: true, isFresh: false });
  assert.equal(decision.outcome, "expired");
});

test("已撤销的门票即使签名有效也不能入场", () => {
  const decision = decideCheckIn({ status: "revoked", checkedInAt: null }, validQr);
  assert.equal(decision.outcome, "revoked");
});

test("已核验的门票再次核验会被拒绝，避免重复入场", () => {
  const decision = decideCheckIn({ status: "checked_in", checkedInAt: new Date() }, validQr);
  assert.equal(decision.outcome, "already_checked_in");
  assert.equal(decision.reason, "门票已核验");
});

test("正常门票签到成功", () => {
  const decision = decideCheckIn(issuedTicket, validQr);
  assert.equal(decision.outcome, "success");
  assert.equal(decision.success, true);
  assert.equal(decision.reason, undefined);
});

test("签名校验先于状态判断，与原有判定顺序一致", () => {
  const decision = decideCheckIn({ status: "revoked", checkedInAt: null }, { isValid: false, isFresh: true });
  assert.equal(decision.outcome, "invalid_signature");
});
