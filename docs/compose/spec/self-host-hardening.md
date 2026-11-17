---
feature: self-host-hardening
status: delivered
updated: 2026-11-17
source: fix/self-host-hardening
---

# 脱离 serverless 与业务/安全加固

## Report

**What was built** — 三部分：

1. **移除 serverless 支持**：删除 Vercel / Lambda 检测与据此分叉的池参数，`pg.Pool` 固定 `max=30`、`min=0`。连接数从此是 `进程数 × max` 的常数，不再随函数实例数漂移。同时删掉 pg 并不解析生效的 `statement_timeout` 池配置项，并给连接建立时的会话 `SET` 补上 `catch`（未处理的 Promise rejection 会直接终止进程）。生产环境注册 SIGTERM/SIGINT 关闭连接池。

2. **领票事务化（业务修复）**：`claimTicketForStudent` 整体包进事务，先用 `SELECT ... FOR UPDATE` 锁住名单行，同一学号的并发领取被串行化；`issueTicket` 支持传入外部事务客户端，使发票与名单回写保持原子；票号分配与查票辅助函数改为接受事务客户端，一次领票只借还一次连接。`INSERT` 用 `SAVEPOINT` 隔离唯一冲突，冲突后回滚到保存点再回读已有票，保持幂等。新增撤销校验：被管理员撤销的票不能再被自助领票改回 `issued`。

3. **安全加固**：公开接口接入限流（三层，见下），口令与会话签名比较改为 `timingSafeEqual`，`/api/auth/login` 增加按 IP 的爆破限速。

**Verification** — Node v26.13.1：`tsc --noEmit` exit 0；`npm run lint` exit 0（零告警）；`npm test` 30 passed；`npm run build` exit 0。

**未验证（重要）** — 本机没有 Docker、没有 Postgres、没有 psql，且 `node:test` 无法解析 `@/` 路径别名，因此**领票的事务与并发行为、FOR UPDATE 的串行化、SAVEPOINT 回滚、票号退回回收池，全部只有静态推理、没有实际执行**。上线前必须在真实库上验证：同一学号并发领取、管理员发放与自助领票交叉、撤销后再次领取。

## [S1] Problem

项目原本部署在 Vercel，`pool.max × 并发函数实例数` 不可控，长期报 `too many clients`。转到自有服务器后连接数问题在架构上消失，但同时暴露出两个此前被掩盖的问题：领票路径是无事务的读-判-写，并发下同一学号会撞唯一约束报 500 且 `nextval` 消耗的票号永久泄漏；公开接口没有任何限流，而 `/api/tickets/lookup` 返回的正是可直接扫码的签名二维码。

## [S2] Design

### S2.1 连接数与进程模型

常驻单进程 + `pg.Pool`，连接数 = `进程数 × DB_POOL_MAX`。`DB_POOL_MAX` 默认 30，Postgres `max_connections` 建议 100。池参数一律经 `intFromEnv` / `nonNegativeIntFromEnv` 解析并做 `Number.isFinite` 兜底——`max: NaN` 会让池永不判满，正好退化成这次要消灭的失控。

### S2.2 三成限流，各管一件事

| 层 | key | 阈值 | 职责 |
| --- | --- | --- | --- |
| 洪水兜底 | IP | 1500 / 分钟 | 挡住明显的流量洪水 |
| 单票轰炸 | IP + 学号 | 40 / 分钟（查询）、10 / 分钟（领票） | 只防对同一张票的持续请求 |
| 枚举防线 | IP 下**失败的不同学号数** | 20 / 10 分钟 | 猜姓名必须冒出大量不同学号 |

枚举防线的设计经过两次推翻。第一版按「IP + 学号」限速——无效，因为枚举时每换一个学号就是一个新桶。第二版按「IP 累计失败次数」——会误伤：校园网大量学生共用出口 IP，十几个未报名学生各重试几次就吃满预算，然后所有人 429。最终按「该 IP 下失败过的不同学号数」计数：正常用户反复重试自己的学号只占一个名额，枚举则必然冒出大量不同学号。

限流是**进程内内存计数**，重启后清零、不跨实例共享。单进程部署下这是刻意简化。

### S2.3 客户端 IP 只信最右侧 XFF

`X-Forwarded-For` 最左一项来自客户端自述，取它等于把限流开关交给攻击者。只取最右侧一项（由我们信任的反向代理追加），`x-real-ip` 兜底。**反向代理必须覆盖而非透传**该头部（Caddy: `header_up X-Forwarded-For {remote_host}`）。解析不到时返回 `null` 并跳过按 IP 的限流，同时告警一次——宁可退化为不限流，也不要让所有请求挤进同一个 `unknown` 桶。

### S2.4 幂等与票号回收

唯一冲突必须按 `constraint` 名收窄（`includes("student_number")`），因为 `tickets` 上 `student_number` 与 `ticket_code` 都是 UNIQUE；只判 SQLSTATE 会把票号冲突误当幂等命中。确认是学号冲突后，把这次未被真正使用的票号写回 `ticket_code_pool`，避免序列出现永久空洞。

## [S3] Out of Scope

- 未执行任何数据库迁移，未接触真实数据。
- 未做页面级冒烟，未做压测（`POOL_MAX=30` 面对上百并发领票时的排队延迟未测）。
- 身份模型未改：姓名 + 学号仍是唯一凭证。限流只降低批量刷取的成本收益，**不解决**「知道同学信息即可取走其二维码」这一结构性问题。
- 数据库只监听 `127.0.0.1`、HTTPS 反代、备份策略属部署层，未落地为代码。

## Tasks

- [x] T1: 移除 serverless 支持并固定池参数
- [x] T2: 领票事务化 + 行锁 + 幂等 + 票号回收 + 撤销校验
- [x] T3: 公开接口三层限流 + 口令/签名恒定时间比较 + 登录限速
- [x] T4: 池参数兜底、SIGTERM 收尾、env 与 README 同步
- [x] T5: 30 条单测通过，四项验证全绿

## Journey log

- 限流设计被独立审查连续推翻两次，这是本轮最有价值的教训：**「按 IP」的额度在校园网里其实是「全楼共享预算」**，阈值必须按最坏峰值定，而不是按单用户直觉定。第一版还犯了方向性错误——按 IP+学号 限速挡不住枚举，因为枚举的本质就是换学号。
- 审查还发现一个既有缺陷：被撤销的票能被自助领票「复活」（`issueTicket` 的查询不过滤状态，命中已撤销行会改回 `issued` 并换新密钥），等于管理员撤销形同虚设。已修。
- 本机无法运行任何涉及数据库的测试（无 Docker / 无 Postgres / node:test 不支持 `@/` 别名），事务类保证只能靠静态推理。这一点必须在上线前用真实库补上，否则「并发安全」只是纸面结论。
