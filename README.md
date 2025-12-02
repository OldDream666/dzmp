## 概述

学院元旦晚会电子门票系统基于 **Next.js 14 + Node.js + PostgreSQL** 打造，包含学生自助取票、管理员发放/撤销、检票口扫码核验三大端。项目使用 App Router、Tailwind CSS、`pg` 数据库驱动以及 `@yudiel/react-qr-scanner` 实现端到端的二维码验证闭环。

### 主要特性

- **学生入口（`/`）**：姓名+学号/工号验证后自动弹出门票 Modal，保留最近一次提交信息，展示唯一门票编号并支持二维码倒计时刷新与状态提示。
- **管理端（`/admin`）**：管理员令牌登录，支持 Excel 批量发放/删除、分页搜索、发放人追踪以及一键导出全量门票 Excel。
- **抽奖大屏（`/lottery`）**：仅限已入场观众参与，默认展示纯净 LED 动画与中奖墙，可用快捷键+隐藏控制面板写回中奖结果。
- **检票端（`/checkin`）**：摄像头扫码或扫码枪/粘贴方式录入二维码，实时调用后台接口完成签名校验、核验及日志记录。
- **后端能力**：Node.js API Route + PostgreSQL，自动建表、二维码签名（HMAC）、检票日志、状态同步。
- **票号策略**：所有新票自动分配 `20260000-20269999` 区段的顺序编号，删除的票号会回收再利用，管理员与检票端均可查看，学生端支持复制。

## 技术栈

- Next.js 14（App Router）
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
	ADMIN_API_TOKEN=自定义管理员/检票口令
	QR_SIGNING_SECRET=至少16字节的随机字符串
	```

	> 说明：管理员端与检票端共用 `ADMIN_API_TOKEN`，用于所有受保护 API。

3. **启动开发服务器**

	```bash
	npm run dev
	```

	打开 [http://localhost:3000](http://localhost:3000) 进行调试：

	- `/`：学生端-领取电子票
	- `/admin`：后台发放与列表管理
	- `/checkin`：检票员扫码核验

## 数据库与表结构

首次请求数据库时会自动建表：

- `tickets`：门票主表（姓名、学号/工号、状态、二维码密钥、核验信息等）
- `checkins`：检票日志（闸口、检票员、扫描原文、结果）

无需单独迁移脚本，只要 `DATABASE_URL` 可用即可。

### 门票编号分配

- 通过 `ticket_code_seq` 序列强制在 `20260000-20269999` 间顺序分配，已满时抛错提醒扩容。
- 旧数据会在启动时自动补齐缺失编号，保证 `ticket_code` 唯一。
- 删除门票会将其编号写入回收池，新发门票会优先复用。
- 前台展示 `ticketCode`，便于对账或人工核验。

## API 速览

| 方法 | 路径 | 说明 |
| ---- | ---- | ---- |
| `POST` | `/api/tickets/lookup` | 学生端输入姓名+学号/工号查询门票与二维码 |
| `POST` | `/api/tickets/qr` | 学生端刷新二维码（同样依赖姓名+学号/工号） |
| `POST` | `/api/admin/issue` | 管理端发放/更新门票（需 `x-admin-token`） |
| `POST` | `/api/admin/bulk-issue` | 上传 Excel 批量发放门票 |
| `POST` | `/api/admin/delete` | 永久删除门票及其检票记录 |
| `POST` | `/api/admin/bulk-delete` | 批量删除选中的门票 |
| `GET` | `/api/admin/tickets` | 管理端分页/搜索门票列表（支持 `q`、`page`、`limit` 查询参数） |
| `POST` | `/api/admin/export` | 导出全部门票（可带 `search` 字段过滤） |
| `GET` | `/api/admin/lottery/candidates` | 抽奖候选人列表，仅返回已入场且未中过奖的门票 |
| `GET` | `/api/admin/lottery/history` | 最近中奖记录，支持 `limit` 查询参数 |
| `POST` | `/api/admin/lottery/result` | 写入中奖结果，参数包含 `ticketId` 与可选 `prizeLabel` |
| `POST` | `/api/check-in` | 检票核验接口（摄像头扫码/扫码枪输入的原文） |

所有受保护接口都需要在请求头附带 `x-admin-token: <ADMIN_API_TOKEN>` 或 `Authorization: Bearer <token>`。

## 二维码与安全

- 每张票生成独立 `qr_secret`，二维码内容包含 `ticketId + 时间戳 + HMAC`，单次有效期 30 秒，二维码过期后客户端会立即自动刷新。
- 检票端会根据闸口、检票员信息写入日志，并对过期、撤销、重复使用等场景给出提示。
- 建议将 `ADMIN_API_TOKEN` 与 `QR_SIGNING_SECRET` 存储在安全的密钥管理系统，并定期轮换。

## 部署建议

- Node.js 20+ 运行环境，配置 `DATABASE_URL`、`ADMIN_API_TOKEN`、`QR_SIGNING_SECRET`。
- PostgreSQL 建议开启 SSL（`.env.example` 中提供样例），并做好自动备份。
- 结合 Vercel/自建服务器部署时，可将管理端与检票端路径限制在校园网或 VPN 环境，进一步提升安全性。

## Excel 批量导入

- 模板列顺序固定为：`姓名`、`学号/工号`、`发放人`（可留空）。第一行视为表头，不会写入数据库。
- 支持 `.xlsx`/`.xls`，上传后系统会逐行校验，缺少姓名学号/工号的记录会跳过并返回错误清单。
- 同一个学号重复导入会自动视为“更新”操作，重新生成二维码密钥并重置核验状态。
- 导入结果会返回成功/失败统计，可在管理端查看最多 5 条错误详情，方便调整原始 Excel。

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
