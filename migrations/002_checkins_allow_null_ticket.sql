-- 002: 允许检票审计记录「未匹配到门票」的失败扫描
--
-- 背景：checkins.ticket_id 原为 NOT NULL。扫到不存在或伪造的二维码时，
-- logFailedScan(null, ...) 会违反该约束抛出错误，接口因此返回 500「检票失败」，
-- 前端既拿不到真实原因，这次失败也没有落库。
--
-- 失败扫描本身是合法的审计事件，只是没有对应的门票记录，故放宽为非空。

ALTER TABLE checkins
  ALTER COLUMN ticket_id DROP NOT NULL;
