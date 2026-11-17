## 概述

学院元旦晚会电子门票系统基于 **Next.js 16 + Node.js + PostgreSQL** 打造，包含学生自助取票、管理员发放/撤销、检票口扫码核验三大端。项目使用 App Router、Tailwind CSS、`pg` 数据库驱动以及 `@yudiel/react-qr-scanner` 实现端到端的二维码验证闭环。

### 主要特性

- **学生入口（`/`）**：姓名+学号/工号验证后自动弹出门票 Modal，保留最近一次提交信息，展示唯一门票编号并支持二维码倒计时刷新与状态提示。
- **领票入口（`/claim`）**：仅面向已导入“报名成功名单”的同学开放，输入姓名+学号即可完成自助领票；支持重复打开查看已领取门票，并自动提示是否为“已领取”状态。
- **管理端（`/admin`）**：管理员令牌登录，支持 Excel 批量发放/删除、分页搜索、发放人追踪、待领票名单导入&查看以及一键导出全量门票 Excel。
- **抽奖大屏（`/lottery`）**：仅限已入场观众参与，默认展示纯净 LED 动画与中奖墙，可用快捷键+隐藏控制面板写回中奖结果。
- **检票端（`/checkin`）**：摄像头扫码或扫码枪/粘贴方式录入二维码，实时调用后台接口完成签名校验、核验及日志记录。
- **后端能力**：Node.js API Route + PostgreSQL，自动建表、二维码签名（HMAC）、检票日志、状态同步。
- **票号策略**：所有新票自动分配 `20260000-20269999` 区段的顺序编号，删除的票号会回收再利用，管理员与检票端均可查看，学生端支持复制。

## 技术栈

- Next.js 16（App Router）
- React 19 + Tailwind CSS v4
- Node.js 20+、TypeScript、Zod
- PostgreSQL（`pg` 驱动）
- React QR 组件：`react-qr-code` / `@yudiel/react-qr-scanner`

## 快速开始

1. **安装依赖**

	```bash
	npm install
	```

2. **配置环境变量**

	复制 `.env.example` 为 `.env.local`（或 `.env`）并填写：

	```env
	DATABASE_URL=postgres://USER:PASSWORD@HOST:PORT/DATABASE
	ADMIN_API_TOKEN=管理员后台登录口令
	CHECKIN_API_TOKEN=检票端登录口令
	LOTTERY_API_TOKEN=抽奖端登录口令
	SESSION_SECRET=至少32字节的随机字符串
	```

	> 说明：三个口令分别用于 `/api/auth/login` 在管理员/检票/抽奖端发放短期 Session Cookie，浏览器只在登录表单中使用一次；`SESSION_SECRET` 用于对 Cookie 进行签名，应与数据库密钥一样妥善保管并定期轮换。

3. **启动开发服务器**

	```bash
	npm run dev
	```

	打开 [http://localhost:3000](http://localhost:3000) 进行调试：

	- `/`：学生端-领取电子票
	- `/admin`：后台发放与列表管理
	- `/checkin`：检票员扫码核验

## 数据库与表结构

请在部署前通过迁移脚本显式创建/升级数据库 schema：

- 使用 `npm run migrate` 按文件名顺序执行 `migrations/` 下的全部脚本（推荐）。已执行过的版本会记录在 `schema_versions` 表中并自动跳过，可安全重复执行；连接串取自 `DATABASE_URL`（该命令会同时加载根目录的 `.env`）。

当前迁移：

- `001_init_schema.sql`：初始表结构、票号序列与编号回收触发器
- `002_checkins_allow_null_ticket.sql`：放宽 `checkins.ticket_id` 为可空，使未匹配门票的失败扫描能够落库
- `003_lottery_unique_ticket.sql`：清理重复中奖记录并为 `lottery_results.ticket_id` 建立唯一索引
- `004_status_constraints.sql`：为 `tickets.status`、`checkins.result` 加取值约束，并约束「已核验状态必须带核验时间」

- `tickets`：门票主表（姓名、学号/工号、状态、二维码密钥、核验信息等）
- `checkins`：检票日志（闸口、检票员、扫描原文、结果）
- `ticket_claimants`：报名成功但尚未领取的名单，记录姓名、学号、来源、导入时间以及是否已领取，供 `/claim` 页面校验。

推荐在部署前运行迁移脚本，避免应用与迁移同时操作 schema。
你可以使用项目自带的脚本：

```bash
# 在部署前或本地运行一次
npm run migrate
```

数据库 schema 以 `migrations/` 下的脚本为唯一来源，运行时不再自动建表。

### 门票编号分配

- 通过 `ticket_code_seq` 序列强制在 `20260000-20269999` 间顺序分配，已满时抛错提醒扩容。
- 旧数据会在启动时自动补齐缺失编号，保证 `ticket_code` 唯一。
- 删除门票会将其编号写入回收池，新发门票会优先复用。
- 前台展示 `ticketCode`，便于对账或人工核验。

## API 速览

| 方法 | 路径 | 说明 |
| ---- | ---- | ---- |
| `POST` | `/api/tickets/lookup` | 学生端输入姓名+学号/工号查询门票与二维码 |
| `POST` | `/api/claim` | 领票页输入姓名+学号/工号进行校验，通过后即时发放门票 |
| `POST` | `/api/tickets/qr` | 学生端刷新二维码（同样依赖姓名+学号/工号） |
| `POST` | `/api/admin/issue` | 管理端发放/更新门票（需管理员会话） |
| `POST` | `/api/admin/bulk-issue` | 上传 Excel 批量发放门票（需管理员会话） |
| `POST` | `/api/admin/claimants/import` | 上传 Excel 导入“待领票名单”，仅校验姓名、学号/工号及来源（需管理员会话） |
| `GET` | `/api/admin/claimants` | 分页查看待领票名单，支持 `q`、`claimed`、`page`、`limit` 参数（需管理员会话） |
| `DELETE` | `/api/admin/claimants` | 批量移除待领票名单中的记录（需管理员会话） |
| `POST` | `/api/admin/delete` | 永久删除门票及其检票记录（需管理员会话） |
| `POST` | `/api/admin/bulk-delete` | 批量删除选中的门票（需管理员会话） |
| `GET` | `/api/admin/tickets` | 管理端分页/搜索门票列表（支持 `q`、`page`、`limit` 查询参数，需管理员会话） |
| `POST` | `/api/admin/export` | 导出全部门票（可带 `search` 字段过滤，需管理员会话） |
| `GET` | `/api/admin/lottery/candidates` | 抽奖候选人列表，仅返回已入场且未中过奖的门票（需管理员会话） |
| `GET` | `/api/admin/lottery/history` | 最近中奖记录，支持 `limit` 查询参数（需管理员会话） |
| `POST` | `/api/admin/lottery/result` | 写入中奖结果，参数包含 `ticketId` 与可选 `prizeLabel`（需管理员会话） |
| `POST` | `/api/check-in` | 检票核验接口（摄像头扫码/扫码枪输入的原文，需检票端会话） |

所有受保护接口都依赖 `/api/auth/login` 签发的 HttpOnly Session Cookie；管理员、检票员与抽奖主持人在各自页面输入对应口令后，浏览器会自动携带 Cookie 完成后续请求，无需再拼接头信息。

## 二维码与安全

- 每张票生成独立 `qr_secret`，二维码内容包含 `ticketId + 时间戳 + HMAC`，单次有效期 30 秒，二维码过期后客户端会立即自动刷新。
- 检票端会根据闸口、检票员信息写入日志，并对过期、撤销、重复使用等场景给出提示。
- 建议将三个端口令与 `SESSION_SECRET` 存储在安全的密钥管理系统，并定期轮换。

## 部署建议

本项目按「自有服务器 + 常驻 Node 进程」部署，不使用 serverless 平台：

- Node.js 20.9+（推荐 26 LTS），单进程 `next start`（可用 systemd 守护），配置 `DATABASE_URL`、三个端口令与 `SESSION_SECRET`。
- PostgreSQL 与应用同机部署，只监听 `127.0.0.1`，不要暴露公网；同机连接会自动跳过 SSL。
- 连接数上限为 `进程数 × DB_POOL_MAX`（默认 30）。不要启用多进程 cluster，否则需同步下调 `DB_POOL_MAX` 或提高 Postgres 的 `max_connections`。
- 必须通过 HTTPS 反向代理（推荐 Caddy）对外提供服务：检票页调用摄像头依赖安全上下文，纯 HTTP 下扫码不可用。
- **反向代理必须覆盖 `X-Forwarded-For`（而非透传客户端自带的值）**，例如 Caddy 的 `header_up X-Forwarded-For {remote_host}`。应用只采信该头部最右侧一项；取值缺失时会跳过按 IP 的限流，以免所有请求挤进同一个计数桶。
- 接口限流是**进程内内存计数**，重启后清零、不跨实例共享；单进程部署下这是刻意的简化。
- 建议将管理端与检票端路径限制在校园网或 VPN 范围内，并做好数据库定时备份与恢复演练。

## Excel 批量导入

- 模板列顺序固定为：`姓名`、`学号/工号`、`发放人/来源`。第一行视为表头，不会写入数据库。
- 支持 `.xlsx`/`.xls`，上传后系统会逐行校验，缺少姓名学号/工号的记录会跳过并返回错误清单。
- **批量发放**（`/api/admin/bulk-issue`）会立即生成/更新门票；**名单导入**（`/api/admin/claimants/import`）只写入 `ticket_claimants`，供 `/claim` 页面后续自助领取，两者共用同一 Excel 模板。
- 同一个学号重复导入会自动视为“更新”操作，发放接口会重新生成二维码密钥，名单导入接口则仅刷新姓名与来源。
- 导入结果会返回成功/失败统计，可在管理端查看最多 5 条错误详情，并在“待领票名单”列表中按状态筛选、搜索或移除异常记录。

## 列表分页与批量导出

- 管理端列表默认每页展示 50 条数据，可通过搜索框模糊匹配姓名/学号/工号并自动从第一页重新加载。接口 `/api/admin/tickets` 会返回 `total`、`page`、`pageSize`，前端据此展示“第 X/Y 页 | 显示 A-B / Total”的范围提示，并在边界禁用翻页按钮。
- 每条门票都带有 `issuedBy` 字段，桌面/移动视图都会显示发放人信息；勾选仅用于批量删除，避免误删时也能及时确认数量。
- “导出全部” 会忽略当前选择，直接向 `/api/admin/export` 提交（可选的）搜索词，后台会导出匹配该条件的整份数据，由 `exceljs` 生成包含姓名、学号/工号、门票编号、状态、发放/核验时间、核验闸口等字段的 Excel（文件名形如 `tickets-<timestamp>.xlsx`）。

如需扩展通知推送或与校园统一认证对接，可在 `lib/tickets.ts` 和对应 API Route 基础上继续迭代。

## LED 抽奖大屏

- 抽奖入口位于 `/lottery`，进入后需输入管理员口令，验证成功会拉取所有已入场（`checked_in`）且未中过奖的观众名单。
- 页面默认隐藏所有按钮与文字提示，但仍可使用快捷键（Space 开始/暂停、Enter 确认、R 重新抽）；按 `Ctrl/Cmd + K` 可呼出控制面板执行按钮操作、修改奖项、设置“每轮抽取数量”或刷新名单，中奖人信息依旧通过 `/api/admin/lottery/result` 写入 `lottery_results` 表并同步中奖墙。
- 控制面板设置“每轮抽取数量”后，左侧滚动区会同时显示对应数量的候选卡片，主持人在暂停后按一次“确认”即可批量写入多名中奖观众。
- 如需导出中奖数据，可直接查询 `lottery_results` 表或扩展后台 API；抽奖记录与门票信息存在外键关联，可追溯到具体观众。
