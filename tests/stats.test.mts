import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeTickets } from "../lib/stats.ts";

type Ticket = Parameters<typeof summarizeTickets>[0][number];
const makeTicket = (status: Ticket["status"]): Ticket => ({ status } as Ticket);

test("空列表统计全为 0", () => {
  const stats = summarizeTickets([]);

  assert.deepEqual(stats, { total: 0, issued: 0, checkedIn: 0, notCheckedIn: 0, revoked: 0 });
});

test("撤销票计入总数但不计入已发放", () => {
  const stats = summarizeTickets([makeTicket("issued"), makeTicket("issued"), makeTicket("revoked")]);

  assert.equal(stats.total, 3);
  assert.equal(stats.issued, 2);
  assert.equal(stats.revoked, 1);
  assert.equal(stats.notCheckedIn, 2);
});

test("已核验多于待核验时，待核验数不会被算成 0", () => {
  // 旧实现把「状态为 issued 的数量」当成 issued，导致 issued - checkedIn 恒为 0 或负数
  const stats = summarizeTickets([
    makeTicket("issued"),
    makeTicket("checked_in"),
    makeTicket("checked_in"),
    makeTicket("checked_in"),
    makeTicket("checked_in"),
  ]);

  assert.equal(stats.issued, 5);
  assert.equal(stats.checkedIn, 4);
  assert.equal(stats.notCheckedIn, 1);
});

test("全部已核验时待核验为 0", () => {
  const stats = summarizeTickets([makeTicket("checked_in"), makeTicket("checked_in")]);

  assert.equal(stats.issued, 2);
  assert.equal(stats.notCheckedIn, 0);
});

test("全部撤销时已发放与待核验均为 0", () => {
  const stats = summarizeTickets([makeTicket("revoked"), makeTicket("revoked")]);

  assert.equal(stats.total, 2);
  assert.equal(stats.revoked, 2);
  assert.equal(stats.issued, 0);
  assert.equal(stats.notCheckedIn, 0);
});
