-- 003: 同一张门票只能中奖一次
--
-- 背景：lottery_results.ticket_id 原本只有普通索引，候选人查询也不排除已中奖者，
-- 前端确认按钮又没有锁定，同一观众可能被反复写入中奖记录。
--
-- 本迁移先清理历史遗留的重复中奖（同一 ticket 保留最早的一条），
-- 再建立唯一索引作为并发下的最终保证。
-- 注意：清理会删除重复的中奖记录，执行前请先备份
--   SELECT ticket_id, COUNT(*) FROM lottery_results GROUP BY ticket_id HAVING COUNT(*) > 1;

DELETE FROM lottery_results a
USING lottery_results b
WHERE a.ticket_id = b.ticket_id
  AND a.created_at > b.created_at;

-- created_at 完全相同的重复行用 ctid 兜底，确保每组只留一行
DELETE FROM lottery_results a
USING lottery_results b
WHERE a.ticket_id = b.ticket_id
  AND a.created_at = b.created_at
  AND a.ctid > b.ctid;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_lottery_results_ticket
  ON lottery_results (ticket_id);
