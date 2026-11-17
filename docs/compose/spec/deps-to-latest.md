---
feature: deps-to-latest
status: designed
updated: 2026-11-17
source: chore/deps-to-latest
---

# 剩余依赖全量升级至最新

## Report

## [S1] Problem

上一轮只升级了框架与运行时（`next`、`eslint-config-next`、`@types/node`），并明确把其余依赖排除在范围外。实测 17 个直接依赖中有 13 个不是最新版：11 个属于小版本落后，2 个跨大版本（`eslint` 9.39.2 → 10.15.0、`typescript` 5.9.3 → 7.0.2）。用户要求把这 13 个全部升到最新。

风险点集中在两个大版本：ESLint 10 需要 flat config 迁移，TypeScript 7 是编译器重构版（原生实现），而 `next build` 会调用项目的 TypeScript 做类型校验，因此 TS 7 是否被 Next 16.4.6 正常驱动是本轮最大未知数。项目仍然没有任何自动化测试，回归只能靠 `tsc` / `lint` / `build` 三道命令加审查来兜。

## [S2] Design

### S2.1 版本目标

| 依赖 | 当前 | 目标 | 阶段 |
| --- | --- | --- | --- |
| `react` / `react-dom` | 19.2.3 | 19.3.1 | 一 |
| `tailwindcss` / `@tailwindcss/postcss` | 4.1.18 | 4.3.5 | 一 |
| `pg` | 8.16.3 | 8.23.1 | 一 |
| `zod` | 4.2.1 | 4.6.7 | 一 |
| `@yudiel/react-qr-scanner` | 2.5.0 | 2.6.0 | 一 |
| `react-qr-code` | 2.0.18 | 2.2.0 | 一 |
| `@types/pg` / `@types/react` / `@types/react-dom` | 8.16.0 / 19.2.7 / 19.2.3 | 8.23.1 / 19.3.0 / 19.3.0 | 一 |
| `eslint` | 9.39.2 | 10.15.0 | 二 |
| `typescript` | 5.9.3 | 6.0.3（原定 7.0.2，见 S2.5） | 三 |

### S2.2 分三阶段推进的理由

三个阶段的划分目的是隔离变量：一旦某个阶段验证失败，能确定归因，而不是在一堆升级里排查。每阶段独立安装、独立跑 `tsc` / `lint` / `build`，通过后才进入下一阶段。

阶段一（11 个小版本）预期风险最低，能拿到绝大多数 bug 修复。阶段二（ESLint 10）主要成本在配置迁移，`eslint-config-next@16.4.6` 的 peer 要求是 `eslint >=9.0.0`，因此 10 在允许范围内。阶段三（TypeScript 7）单独放最后，因为它是唯一可能阻塞 `next build` 的项。实际结果与预判不同：Next 16.4.6 完全能驱动 TS 7（`tsc` 与 `build` 均通过），真正拒绝它的是 lint 链路，详见 S2.5。

### S2.3 验收标准

每阶段：`npm install` 无 ERESOLVE → `npx tsc --noEmit` 退出码 0 → `npx eslint` 结果与当前基线逐条一致（1 error `app/lottery/page.tsx` 的 `no-explicit-any` + 4 条 warning，均已认定为 `PRE-EXISTING`）→ `npm run build` 退出码 0。

若某阶段出现新增 lint 告警或类型错误，必须修复到基线一致，不得用 `eslint-disable` 或 `@ts-ignore` 压掉；确属新版本规则变化导致的既有代码问题，按上一轮的做法做等价重构。

### S2.4 环境说明

本轮 worktree 建在仓库外（`E:\代码\dzmp-worktrees\deps-latest`），因为上一轮建在仓库内的 `.worktrees/` 会被 ESLint 与 tsc 扫到构建产物，污染结果。`.env` 用占位值仅供构建，不含真实密钥。

### S2.5 TypeScript 停在 6.0.3 的原因

实测 TypeScript `7.0.2` 的结论：`npx tsc --noEmit` 退出码 0，`npm run build` 退出码 0，即编译与构建链路完全正常。但 `npx eslint` 启动即崩溃（退出码 2），报错 `typescript-eslint does not support TS 7.0.`。

成因是 `typescript-eslint@8.73.0`（`eslint-config-next@16.4.6` 的依赖）在自己的入口代码里硬性校验 TypeScript 版本，其 `peerDependencies` 声明为 `typescript: ">=4.8.4 <6.1.0"`，明确排除 7.x。因此这不是本项目配置错误，而是上游生态尚未跟进：任何使用 `eslint-config-next@16.4.6` 搭配 TS 7 的项目都会同样失败。

在该约束下，`6.0.3` 是既能保住 lint 又不牺牲大版本前进的最优解：相比原 `5.9.3` 跨一个大版本，且 `tsc` / `lint` / `build` 三道门全部正常。若改用 TS 7，则 `npm run lint` 不可用，在一个没有任何自动化测试的项目上等于放弃唯一的静态门禁。

需要说明的一点：ESLint 10 与 TypeScript 7 的失败无关。ESLint 10 本身工作正常（阶段二的 `tsc` / `lint` / `build` 全部通过且 lint 输出与基线逐条一致）；安装时出现的 `ERESOLVE overriding peer dependency` 警告来自 `eslint-config-next` 内嵌的 `eslint-plugin-import@2.32.0`、`eslint-plugin-jsx-a11y@6.10.2`、`eslint-plugin-react@7.37.5`，它们的 peer 上限写死为 `^9`，属声明滞后而非功能不兼容。而 `typescript-eslint` 的 eslint peer 范围已包含 `^10.0.0`。

## [S3] Out of Scope

- 不主动升级 `next`、`eslint-config-next`、`@types/node`、`exceljs`（已是最新）。
- 不修改任何业务逻辑与 API 契约。若某依赖的 API 变更强制要求改代码，只做最小适配并在文档中记录。
- 不修复既有缺陷（检票 500、抽奖可重复中奖、`.env.example` 缺变量等）。
- 不推送远端、不在未确认的情况下合并。

## Tasks

- [ ] T1: 创建仓库外 worktree（基于本地 `main`）— acceptance: `git worktree list` 显示新路径，且不在仓库内（covers: S2.4）
- [ ] T2: 阶段一升 11 个小版本依赖 — acceptance: 安装无 ERESOLVE，三项验证与基线一致（covers: S2.1, S2.3）
- [ ] T3: 阶段二升 `eslint` 至 10.15.0 — acceptance: 配置可加载，三项验证与基线一致（covers: S2.1, S2.3）
- [ ] T4: 阶段三升 `typescript` — acceptance: `tsc`、`lint`、`build` 三者均通过；实测 TS 7.0.2 会令 lint 崩溃，故落地版本为 6.0.3（covers: S2.1, S2.3, S2.5）
- [ ] T5: 独立审查并定稿 — acceptance: 审查确认依赖变更无越界、构建链路无回归，文档 `status: delivered`（covers: S2.3）

## Journey log

- 分三阶段推进的价值在本轮得到验证：因为阶段二（ESLint 10）与阶段三（TypeScript 7）分开做，才能在 TS 7 令 lint 崩溃时干净地判定「与 ESLint 10 无关」。若混在一次升级里，`ERESOLVE` 警告与运行时崩溃会纠缠在一起，很难区分是哪个包的问题。
- 预判与事实相反：原本担心 TS 7 会阻塞 `next build`（因为 Next 会调用项目 TypeScript 做类型校验），实际编译与构建全过，反而是 lint 链路崩了。教训是「谁是真正的调用方」要靠实测确认——这里的实际调用方是 `typescript-eslint` 而非 Next。
- 用户提出的疑问「是不是本项目依赖有问题导致装不上」值得记录：两处都不是安装失败。ESLint 10 装得上且工作正常；TS 7 也装得上、能编译能构建，是 `typescript-eslint` 在运行时主动拒绝。区分「装不上」「装上不能用」「能用但不受支持」三种状态，是这次沟通的关键。
