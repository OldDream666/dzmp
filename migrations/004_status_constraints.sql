-- 004: 为状态类自由文本列加取值约束
--
-- 背景：tickets.status 与 checkins.result 都是 TEXT，合法取值只由 TypeScript
-- 类型约束，数据库层没有防线。手工 psql 操作或未来新增代码都可能写入非法值。
--
-- 更重要的是 tickets 的一致性：检票的并发安全依赖
--   UPDATE ... WHERE id = $1 AND checked_in_at IS NULL AND status <> 'revoked'
-- 若某行出现 status = 'checked_in' 但 checked_in_at IS NULL 的脏数据，
-- 这道条件更新就会被绕过，同一张票可能被二次核验。
-- 因此除取值约束外，额外约束「已核验状态必须带核验时间」。

ALTER TABLE tickets DROP CONSTRAINT IF EXISTS tickets_status_check;
ALTER TABLE tickets ADD CONSTRAINT tickets_status_check
  CHECK (status IN ('issued', 'revoked', 'checked_in'));

ALTER TABLE tickets DROP CONSTRAINT IF EXISTS tickets_checked_in_consistency_check;
ALTER TABLE tickets ADD CONSTRAINT tickets_checked_in_consistency_check
  CHECK (status <> 'checked_in' OR checked_in_at IS NOT NULL);

-- 取值需与 lib/checkin.ts 的 CheckInOutcome 保持一致
ALTER TABLE checkins DROP CONSTRAINT IF EXISTS checkins_result_check;
ALTER TABLE checkins ADD CONSTRAINT checkins_result_check
  CHECK (
    result IN (
      'success',
      'malformed_payload',
      'not_found',
      'invalid_signature',
      'expired',
      'revoked',
      'already_checked_in'
    )
  );
