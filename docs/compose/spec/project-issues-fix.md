---
feature: project-issues-fix
status: designed
updated: 2026-11-17
source: fix/project-issues
---

# 项目既有缺陷集中修复

## Report

## [S1] Problem

接手复审后确认项目存在一批会影响现场使用的缺陷，按危害排序：

1. 检票扫到格式合法但库中不存在的票时必然返回 500 —— 失败审计以 `ticket_id = NULL` 写入 `checkins`，而该列是 `NOT NULL`，约束冲突被路由兜成「检票失败」，真实原因「未找到门票」永远不显示，审计也不落库。
2. 同一张票可被重复核验入场 —— `checkInTicket` 先读 `checked_in_at` 再无条件 `UPDATE`，两步之间既无事务也无原子条件，两个闸口并发扫描都会成功。
3. 同一观众可重复中奖 —— 候选池不排除已中奖者、`lottery_results.ticket_id` 无唯一约束、前端确认按钮无锁定，三层防线全缺。
4. 管理端统计在降级路径下算错 —— 把「状态为 issued 的数量」当作 `issued`，再减 `checkedIn`，导致「未核验」恒为 0。
5. 工程与运维：`.env.example` 从未入库且缺 3 个必需变量；`QR_SIGNING_SECRET` 被强制要求但从未使用；`/api/debug/db-status` 无鉴权；迁移脚本未入库且硬编码生产库口令；`deleteTicket` 无事务；`allocateTicketCode` 为无界循环；项目零测试、lint 有 1 个 error。

## [S2] Design

### S2.1 检票判定抽为纯函数

新增 `lib/checkin.ts` 的 `decideCheckIn(ticket, verification)`，返回 `{ outcome, success, reason }`。判定顺序与原实现保持一致（签名 → 时效 → 撤销 → 已核验），并新增 `malformed_payload`：解码失败不再抛到路由层变成 500。`checkInTicket` 只负责取数、调用判定、落库。

### S2.2 核验改为原子条件更新

成功路径放进 `withTransaction`，`UPDATE` 加 `checked_in_at IS NULL AND status <> 'revoked'` 条件；`rowCount === 0` 说明并发中已被其他闸口核验，回读最新状态并返回「门票已核验」。审计写入与状态更新同事务。

### S2.3 失败审计容错

`logFailedScan` 内部 `try/catch` 并 `console.error`。审计写失败不应把一次本已失败的核验升级成 500，否则前端连原因都拿不到。配合迁移 002 放宽 `checkins.ticket_id` 为可空后，未匹配门票的失败扫描也能完整落库。

### S2.4 抽奖三层防线

- 候选池：`NOT EXISTS (SELECT 1 FROM lottery_results ...)` 排除已中奖者。
- 写入：事务内先查重返回 409，并捕获 `23505` 唯一冲突（迁移 003 建立唯一索引后即为并发下的最终保证）。
- 前端：本轮确认后 `lockedWinners` 非空即忽略再次确认；本地候选池用 `awardedIds` 排除两次刷新之间已开出者，刷新后以服务端结果为准；快捷键忽略 `event.repeat`。

### S2.5 统计口径对齐

新增 `lib/stats.ts` 的纯函数 `summarizeTickets`，定义 `issued = total - revoked`、`notCheckedIn = issued - checkedIn`，与 `/api/admin/tickets/stats` 的语义一致。管理端降级路径改为收集全部分页数据后调用该函数，并抽出纯函数以便测试。

### S2.6 环境与安全

`.env.example` 加入 `.gitignore` 例外并补全 `CHECKIN_API_TOKEN`、`LOTTERY_API_TOKEN`、`SESSION_SECRET`；移除从未使用的 `QR_SIGNING_SECRET` 强制项；删除无鉴权的调试路由；`scripts/` 改为只入库 `run-migrations.js`，连接串改读 `DATABASE_URL`，脚本按文件名顺序执行全部迁移并以 `schema_versions` 记录，可安全重复执行。

### S2.7 测试

使用 Node 内置 `node:test`，零新依赖，测试文件为 `.mts`（避免给项目加 `"type": "module"` 而影响 CommonJS 脚本）。`verifyQrPayload` 增加可注入的 `now` 参数以便测试时效边界；`tsconfig` 开启 `allowImportingTsExtensions`（项目已有 `noEmit`）。

### S2.8 迁移只写不执行

本次**不连接任何数据库**。迁移 002、003 仅写入仓库，由部署方执行 `npm run migrate`。其中 003 会清理历史重复中奖记录（同一 ticket 保留最早一条），执行前需备份。

## [S3] Out of Scope

- 不执行任何数据库迁移，不接触生产数据。
- 不做页面级手工冒烟（需要真实数据库）。检票扫码链路的 `zxing-wasm` 大版本升级仍需人工实扫确认。
- 活动主题「马到成工，共赴新元」是 2026 马年的谐音，2027 为羊年，是否更换属文案决策，本次未改。
- 未引入组件级测试与集成测试。

## Tasks

- [ ] T1: 检票链路 —— 未找到门票 500、并发重复入场、重复扫码卡死
- [ ] T2: 抽奖链路 —— 候选池过滤、唯一约束迁移、409 冲突、前端确认锁
- [ ] T3: 管理端 —— 统计口径、alert 改内联提示、按钮防重复提交
- [ ] T4: 环境与安全 —— env 模板、无用密钥、调试接口、迁移脚本、事务与编号保护、lint 归零
- [ ] T5: 测试骨架 —— node:test 覆盖检票判定、二维码、统计口径
- [ ] T6: 内容 —— 活动时间与年份文案

## Journey log
