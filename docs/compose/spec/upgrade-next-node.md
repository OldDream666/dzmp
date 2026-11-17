---
feature: upgrade-next-node
status: delivered
updated: 2026-11-17
source: upgrade/next-16.4-node-26
---

# Next.js 与 Node.js 运行时升级

## Report

**What was built** — Next.js `16.0.10` → `16.4.6`，`eslint-config-next` 同步到同版本，`@types/node` `^20` → `^26`；新增 `.nvmrc` 固定 `26.13.1`，`package.json` 声明 `engines.node: ">=20.9.0"`；本机系统级 Node 由 `24.21.0` 升到 `26.13.1`。因新版 React Hooks 规则暴露了 7 处既有反模式（`react-hooks/set-state-in-effect` 6 处、`react-hooks/preserve-manual-memoization` 1 处），一并做了等价重构，涉及 `app/lottery/page.tsx`、`components/AdminPanel.tsx`、`components/TicketLookup.tsx`：数据加载移回事件边界、派生状态改为渲染期计算、localStorage 读取改用 `useSyncExternalStore`、删除无收益的 `useCallback`。服务端逻辑、API 契约与数据库 schema 均未改动。

**Verification** — 全部在 Node `v26.13.1` / npm `11.20.0` 上执行：

- `npm ci`：PASS（474 packages，无 ERESOLVE）
- `npx tsc --noEmit`：PASS（exit 0）
- `npx eslint`：1 error + 4 warnings，与升级前基线逐条一致、无新增；唯一 error 为 `app/lottery/page.tsx` 的 `no-explicit-any`（`PRE-EXISTING`，按约定不修）
- `npm run build`：PASS（exit 0，构建输出路由表与升级前一致）
- 生产产物冒烟：`next start` 后 `/` 与 `/claim` 均返回 200 并渲染出预期中文内容。登录态与数据库相关页面未冒烟（需真实 `DATABASE_URL`），其正确性由类型检查、构建与代码审查覆盖。

## [S1] Problem

项目自 2025 年元旦活动后休眠，现由新人接手重启。接手基座为 Next.js `16.0.10` + Node `v24.21.0`，而当前上游版本为 Next.js `16.4.6`、Node `26.13.1`（Lithium LTS）。在开始任何业务改造前，需要先把框架与运行时拉到最新，否则后续所有改动都要在一个已落后的基线上推进，且安全补丁与框架 bug 修复都拿不到。

难点不在升级本身，而在这个项目**没有任何自动化测试**：没有测试框架、没有测试文件、`package.json` 无 `test` 脚本。因此升级是否引入回归，只能依靠类型检查、lint、生产构建和手工冒烟来保证。这决定了本方案的验收标准必须落在可复现的命令输出上。

## [S2] Design

### S2.1 版本目标

| 组件 | 当前 | 目标 | 说明 |
| --- | --- | --- | --- |
| Next.js | 16.0.10 | 16.4.6 | 同大版本内演进，无 breaking change |
| eslint-config-next | 16.0.10 | 16.4.6 | 必须与 next 同版本，否则规则集错配 |
| @types/node | ^20 | ^26 | 与 Node 26 运行时对齐 |
| Node.js | 24.21.0 | 26.13.1 | 写入 `.nvmrc`，作为开发与部署目标 |

Next.js 16.4.6 的约束已核实：`engines.node` 为 `>=20.9.0`，`peerDependencies.react` 为 `^19.0.0`；`eslint-config-next@16.4.6` 的 `peerDependencies` 为 `eslint >=9.0.0`、`typescript >=3.3.1`。即在当前 React 19.2.3、ESLint 9.39.2、TypeScript 5.9.3 下升级无需连带改动。

### S2.2 依赖改动边界

本次**只**改动 S2.1 表格中的四项。明确不升级的项及理由：

- `react` / `react-dom`（安装 19.2.3，最新 19.3.1）：Next 的 peer 范围已满足，升级只会额外扩大回归面。
- `typescript`（5.9.3，最新 7.0.2）：TypeScript 7 是编译器重构版，迁移风险和收益都不属于本次目标。
- `eslint`（9.39.2，最新 10.15.0）：大版本升级需迁移 flat config，`eslint-config-next` 也仅要求 `>=9`。
- `tailwindcss`、`pg`、`zod`、`exceljs` 及二维码相关包：与运行时升级无关，保持现状。

原则是：一旦构建或类型检查失败，能确定归因于 Next 本身，而不是混在一堆依赖升级里。

### S2.3 Node 版本声明方式

采用两层表达，语义不同且都必要：

- `.nvmrc` 固定 `26.13.1` —— 声明「我们在哪个版本上开发和部署」。这是具体版本号，`nvm use` / `fnm use` 与 Vercel 等平台会直接读取。
- `package.json` 的 `engines.node` 写 `>=20.9.0` —— 声明「框架的硬性下限」，与 Next 16.4.6 自身的 `engines` 保持一致。不写 `>=26` 是为了不让下限表达撒谎：代码实际并未使用 Node 26 独有特性。

### S2.4 验证方式与基线

在 Node `26.13.1` 上依次执行，逐条记录输出：

1. `npm ci` —— 依据 lockfile 全新安装，验证依赖树在目标 Node 上可解析。
2. `npx tsc --noEmit` —— 类型检查。
3. `npm run lint` —— 静态检查。
4. `npm run build` —— 生产构建，这是升级最关键的一道门：它会真实跑通 App Router 的编译、路由收集与静态生成。

已确定的既有基线（升级前在 Node 24.21.0 上于主工作区实测）：`tsc` 通过；`npm run lint` **失败**，1 error 位于 `app/lottery/page.tsx:433`（`@typescript-eslint/no-explicit-any`），另有 5 条 warning。其中 1 条来自 `scripts/lookup-load-test.js`，而 `/scripts` 被 `.gitignore` 忽略、不存在于 worktree，故受版本控制文件的基线实为 **1 error + 4 warning**；判定时以这 4 条为准。该 error 与本次升级无关，按约定**不修**，验证中标记为 `PRE-EXISTING`，判定标准是「升级后 lint 结果与基线逐条一致，无新增」而非「lint 通过」。

Node 26.13.1 直接升级本机系统级 Node（原为 `D:\Program Files\nodejs` 下的 24.21.0）。安装方式为官方签名 MSI（`node-v26.13.1-x64.msi`，签发者 OpenJS Foundation，签名状态 Valid）。该目录 ACL 对当前用户只有 `ReadAndExecute`，无法免提权写入，因此安装需管理员权限，属于用户侧操作，已由用户完成。最终验证全部在 `v26.13.1` / npm `11.20.0` 上执行。

### S2.5 lint 回归的处置

升级 `eslint-config-next` 到 16.4.6 后，新版启用了 React Compiler 相关的 `react-hooks` 规则，代码未改而 lint 结果从「1 error + 4 warning」变为「8 error + 4 warning」。新增的 7 个 error 分别是 `react-hooks/set-state-in-effect` 6 处与 `react-hooks/preserve-manual-memoization` 1 处。

经用户确认，这 7 处**在本次一并修复**，而不是降级规则或记录搁置。修复必须保持行为等价，不使用延迟 setState 等方式绕过规则：

- `react-hooks/set-state-in-effect` 的成因是「在 effect 主体中同步调用会 setState 的操作」。修复方向是把数据加载与状态写入移回真正的事件边界（登录成功、会话探测完成），把派生状态改为渲染期计算，把外部存储读取改为 `useSyncExternalStore`。
- `react-hooks/preserve-manual-memoization` 的成因是 `lookup` 这个 `useCallback` 只被表单提交事件调用，手动 memo 无收益且编译器无法保留。修复方向是去掉多余的 `useCallback`，改为普通函数。

## [S3] Out of Scope

- 不修改服务端业务逻辑、API 契约与数据库 schema。前端只做 S2.5 描述的等价重构，不新增或移除任何 UI 功能。
- 不修复既有缺陷（检票 500、抽奖可重复中奖、`.env.example` 缺变量等）。`app/lottery/page.tsx` 那个既有的 `no-explicit-any` error 同样保留，继续标记为 `PRE-EXISTING`。
- 不接触生产数据库。本应用完整启动依赖 `DATABASE_URL`，而验证阶段不连接任何数据库，因此本次只做到「构建级验证」，不做页面级手工冒烟。运行时冒烟留到用户明确同意后进行。
- 不推送到远端、不合并、不删除依赖缓存。这些属于 Finish 阶段，需单独确认。

## Tasks

- [x] T1: 更新 `.nvmrc` 与 `package.json`（next、eslint-config-next、@types/node、engines）— acceptance: 三个依赖版本声明与 S2.1 一致，`.nvmrc` 内容为 `26.13.1`（covers: S2.1, S2.3）
- [x] T2: 重新生成 `package-lock.json` 并在 Node 26.13.1 上 `npm ci` 成功 — acceptance: `npm ls next` 显示 16.4.6，安装无 ERESOLVE 报错（covers: S2.2, S2.4）
- [x] T3: 在 Node 26.13.1 上执行 `tsc --noEmit` — acceptance: 退出码 0，无类型错误（covers: S2.4）
- [x] T4: 在 Node 26.13.1 上执行 `npm run lint` — acceptance: 输出与既有基线逐条一致（受版本控制文件的基线为 1 error + 4 warning，见 S2.4），无新增（covers: S2.4）
- [x] T5: 在 Node 26.13.1 上执行 `npm run build` — acceptance: 构建成功，所有路由完成编译与静态生成（covers: S2.4）
- [x] T6: 修复新版规则暴露的 7 个 lint error — acceptance: `npm run lint` 结果与既有基线一致，仅剩 `app/lottery/page.tsx` 的 1 个 `no-explicit-any`，且行为等价（covers: S2.5）

## Journey log

- 依赖升级本身顺利（无 ERESOLVE、无 peer 冲突），但 `eslint-config-next` 16.4.6 引入的 React Compiler 规则把既有代码里 7 处反模式从「不报」变成「error」。原定验收标准是「lint 与基线逐条一致」，因此这成为一个方案未预见的取舍点，已按用户决定当场修复。可迁移的教训：升级 lint 相关包时，规则集本身会移动质量基线，方案里必须把「基线」定义成具体条目而不是「lint 通过」这种常量假设。
- `TicketLookup` 的 localStorage 恢复原本用 effect 写入 state。若简单改为 `useState` 惰性初始化，会与静态预渲染的 HTML 不一致，在学生端首页产生 hydration 报错。最终采用 `useSyncExternalStore` 读取外部存储并在渲染期派生，既不触发级联渲染也不破坏 hydration。
- 独立审查抓到一个由这次重构引入的真实回归：最初用「存在 `error` 就抑制缓存票」的写法，导致仅靠缓存恢复的票在「刷新二维码失败」时整张消失（旧实现中票在 state 里，出错仍保留）。修法是给 state 增加 `invalidated` 字段，只在 `lookup` 判定无票时置位，`refreshQr` 失败只写 `error`。教训：用错误状态去抑制派生值时，必须枚举所有写 `error` 的路径，否则会连坐清掉本该保留的兜底数据。同理，`selectedIds` 最初改为 `useMemo` 派生虽消除了 effect，却让跨页勾选产生「复活」语义偏差，最终回到普通 state 并在列表加载处 prune，才与旧行为真正等价。
