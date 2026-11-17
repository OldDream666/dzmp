---
feature: project-issues-fix
status: delivered
updated: 2026-11-17
source: fix/project-issues
---

# 项目既有缺陷集中修复

## Report

**What was built** — 修复了 6 类既有缺陷，全部改动集中在服务端判定逻辑、管理/检票/抽奖三个前端与运维配置：

1. 检票：判定逻辑抽为纯函数 `lib/checkin.ts`（`QrPayloadState` + `payloadStateFor` + `decideCheckIn`），核验改为事务内条件 UPDATE，失败审计容错，迁移 002 放宽 `checkins.ticket_id`。
2. 抽奖：候选池排除已中奖者、事务内查重返回 409 并捕获 `23505`、迁移 003 建立唯一索引，前端本轮确认锁定 + 本地已中奖去重 + 快捷键防长按。
3. 管理端：统计口径改用纯函数 `summarizeTickets` 与接口对齐，13 处 `alert` 改为页面内提示，发放与批量删除增加进行中状态。
4. 环境与安全：`.env.example` 纳入版本库并补全 3 个变量，移除未使用的 `QR_SIGNING_SECRET`，下线无鉴权的 `/api/debug/db-status`，迁移脚本入库并改读 `DATABASE_URL`，`deleteTicket` 事务化，`allocateTicketCode` 加上限，删除死代码 `ensureSchema`，修正事务隔离级别的设置时机。
5. 测试：`npm test`（node:test）覆盖检票判定、二维码时效、统计口径共 19 个用例。
6. 内容：活动时间与年份文案更新为 2026-12-31 跨年。

**Verification** — Node v26.13.1：

- `npx tsc --noEmit`：exit 0
- `npm run lint`：exit 0，修复前为 1 error + 4 warning，现已零告警
- `npm test`：19 passed / 0 failed
- `npm run build`：exit 0，路由表与修复前一致（删除了 `/api/debug/db-status`）
- 独立审查：首轮发现 1 处 critical（`not_found` 不可达）与 4 处中等问题，均已按 S2.9 修复并复验

**未验证** — 未连接任何数据库，迁移 002/003 未执行；无页面级冒烟。检票扫码链路的 `zxing-wasm` 大版本升级、以及事务与并发行为均需在真实环境人工确认。

## [S1] Problem

接手复审后确认项目存在一批会影响现场使用的缺陷，按危害排序：

1. 检票扫到格式合法但库中不存在的票时必然返回 500 —— 失败审计以 `ticket_id = NULL` 写入 `checkins`，而该列是 `NOT NULL`，约束冲突被路由兜成「检票失败」，真实原因「未找到门票」永远不显示，审计也不落库。
2. 同一张票可被重复核验入场 —— `checkInTicket` 先读 `checked_in_at` 再无条件 `UPDATE`，两步之间既无事务也无原子条件，两个闸口并发扫描都会成功。
3. 同一观众可重复中奖 —— 候选池不排除已中奖者、`lottery_results.ticket_id` 无唯一约束、前端确认按钮无锁定，三层防线全缺。
4. 管理端统计在降级路径下算错 —— 把「状态为 issued 的数量」当作 `issued`，再减 `checkedIn`，导致「未核验」恒为 0。
5. 工程与运维：`.env.example` 从未入库且缺 3 个必需变量；`QR_SIGNING_SECRET` 被强制要求但从未使用；`/api/debug/db-status` 无鉴权；迁移脚本未入库且硬编码生产库口令；`deleteTicket` 无事务；`allocateTicketCode` 为无界循环；项目零测试、lint 有 1 个 error。

## [S2] Design

### S2.1 检票判定抽为纯函数

新增 `lib/checkin.ts`，把判定与「载荷是否可解析」「票是否存在」「验签是否通过」三件事分开表达：

- `QrPayloadState` 为判别联合：`{ kind: "malformed" }` 或 `{ kind: "decoded", isValid, isFresh }`。
- `payloadStateFor(decoded, verification)` 由「解码是否成功」与「验签结果」推导载荷状态。**解码成功但拿不到验签结果时仍记为 `decoded`** —— 这一点是必须的：票号能解析但库中查无此票时，载荷本身并非无效，若记成 `malformed` 就会把「未找到门票」误报成「内容无效」。
- `decideCheckIn(ticket, payload)` 返回 `{ outcome, success, reason }`，判定顺序与原实现一致（签名 → 时效 → 撤销 → 已核验），并新增 `malformed_payload`：解码失败不再抛到路由层变成 500。

`checkInTicket` 只负责取数、调用 `payloadStateFor` + `decideCheckIn`、落库。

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

### S2.9 审查发现的问题与处置

独立审查在首轮实现上发现 1 处 critical 与若干中等缺陷，均已修复：

- **critical：`not_found` 在真实调用链不可达。** 首版 `verification` 只在 `if (ticket)` 内赋值，票不存在时恒为 `null`，而判定先看 `!verification` 再看 `!ticket`，于是「查无此票」被误报成「二维码内容无效」，`not_found` 成为死代码 —— S1.1 只修掉了 500，真实原因仍显示不出来。修法即 S2.1 的 `QrPayloadState` 重构。首版测试用 `decideCheckIn(null, validQr)` 断言通过，但调用方永远产不出该入参组合，属于虚假通过；现已改为断言 `decideCheckIn(null, payloadStateFor(true, null))` 这一真实组合。
- 竞争回退的审计标签错：提示会区分「已核验/已撤销」，审计却恒写 `already_checked_in`，已按实际状态区分。
- 分页聚合顺序不稳定：`ORDER BY issued_at DESC` 无唯一 tiebreaker，批量发放的票 `issued_at` 相同时跨页可能重复或遗漏，已补 `, id ASC`。
- 抽奖候选耗尽无反馈：`startRolling` 判断的是原始 `candidates`，全员中奖后会进入 `rolling=true` 却无候选人，界面停在「抽奖进行中」。已改为按过滤后的池子判断并给出提示。
- 批量确认中途失败时，已成功写入的记录未进本地状态，重试必然再次 409。已在失败分支把已成功者补进 `history` / `awardedIds` / `lockedWinners`。
- `withTransaction` 原先把 `SET TRANSACTION ISOLATION LEVEL` 放在 `BEGIN` 之前，Postgres 只发 WARNING 而不生效；已移到 `BEGIN` 之后。
- 删除 `lib/db.ts` 的死代码 `ensureSchema()`：它与 `migrations/` 构成双份 schema 基线，且不含本次新增的约束，留着容易误导。README 相应改为「schema 以 migrations 为唯一来源」。
- 迁移脚本版本号解析改为匹配前导数字，并加入会话级 advisory lock，避免并发部署重复应用。

## [S3] Out of Scope

- 不执行任何数据库迁移，不接触生产数据。
- 不做页面级手工冒烟（需要真实数据库）。检票扫码链路的 `zxing-wasm` 大版本升级仍需人工实扫确认。
- 年份类文案已随活动时间更新为 2027，但活动主题口号「马到成工，共赴新元」是 2026 马年的谐音，2027 为羊年，是否更换属文案决策，本次未改，需产品确认。
- 未引入组件级测试与集成测试；判断逻辑之外的数据库行为（事务、并发、迁移）仍无自动化防线。

## Tasks

- [x] T1: 检票链路 —— 未找到门票 500、并发重复入场、重复扫码卡死
- [x] T2: 抽奖链路 —— 候选池过滤、唯一约束迁移、409 冲突、前端确认锁
- [x] T3: 管理端 —— 统计口径、alert 改内联提示、按钮防重复提交
- [x] T4: 环境与安全 —— env 模板、无用密钥、调试接口、迁移脚本、事务与编号保护、lint 归零
- [x] T5: 测试骨架 —— node:test 覆盖检票判定、二维码、统计口径
- [x] T6: 内容 —— 活动时间与年份文案

## Journey log

- 这次唯一的 critical 是「修复本身制造的新缺陷」：为了让检票不再 500，我把「载荷无法解码」与「查不到票」都折进了 `verification = null`，结果判定顺序把后者误判成前者。500 消失了，但真实原因仍然显示不出来 —— 只修掉症状而没修对语义。
- 更值得记住的是测试为什么没拦住它：我用 `decideCheckIn(null, validQr)` 断言 `not_found`，而真实调用链永远产不出这个入参组合。纯函数测试如果不同时验证「调用方能否产出该入参」，通过只是自我安慰。最终把「载荷状态解析」也抽成纯函数 `payloadStateFor` 并断言真实组合，才真正锁住这条路径。
- `.env.example` 被发现从未进入版本库（被 `.gitignore` 的 `.env*` 一并忽略）—— 这比「缺变量」严重得多：新克隆的仓库连模板都没有。排查这类问题不能只看文件是否存在，要看 `git ls-files`。
- 审查还指出 `withTransaction` 把 `SET TRANSACTION ISOLATION LEVEL` 放在 `BEGIN` 之前（Postgres 只发 WARNING 不生效）。这意味着项目历史上任何「依赖隔离级别」的假设都不成立；本次的原子性由条件 UPDATE 提供，不依赖隔离级别。
