使用此文件记录当前工作区的协作约定。

- [x] Verify that the copilot-instructions.md file in the .github directory is created.

- [x] Clarify Project Requirements — Next.js + Node.js + PostgreSQL full-stack e-ticketing system confirmed with user.
  - Ask for project type, language, and frameworks if not specified. Skip if already provided.

- [x] Scaffold the Project — Ran `npx create-next-app@latest .` with recommended defaults.
  - Ensure that the previous step has been marked as completed.
  - Call project setup tool with projectType parameter.
  - Run scaffolding command to create project files and folders，使用 `.` 作为工作目录。
  - 如果没有可用的 projectType，查阅文档或手动创建结构。

- [x] Customize the Project — Built admin、学生、检票端及数据库/二维码逻辑。
  - 确认前置步骤全部完成后再开发。
  - 先制定方案再改代码，必要时引用用户提供的资料。

- [x] Install Required Extensions — 无需额外扩展。
  - 仅安装 get_project_setup_info 指定的扩展。

- [x] Compile the Project — 执行 `npm run lint` 确认通过。
  - 缺依赖先安装，确保诊断干净。

- [x] Create and Run Task — 非必须，直接使用 npm scripts。
  - 若未来需要自定义 task，参照 VS Code 官方文档。

- [x] Launch the Project — 已按需运行 `npm run dev` 启动开发服务器。
  - 启动前先确认是否需要调试模式。

- [x] Ensure Documentation is Complete
  - README.md 与本文件需反映当前项目内容。
  - 本文件不得再包含 HTML 注释。

## Execution Guidelines

**Progress Tracking**
- 若可使用 todo 工具，需同步更新。
- 完成步骤后及时标记与简要总结。
- 开始新环节前先阅读现有进度。

**Communication Rules**
- 避免冗长输出或整段命令结果。
- 如跳过步骤，简要说明原因。
- 非需求重点不介绍项目结构。

**Development Rules**
- 默认在仓库根目录作业。
- 未经请求避免加入外链或媒体。
- 功能需有明确业务价值，假设不确定时应先求证。
- 仅在 VS Code 扩展开发场景下查询 VS Code API。

**Folder Creation Rules**
- 不新增无关目录，除非用户要求或需创建 `.vscode` 下的 `tasks.json`。
- 命令行操作尽量使用 `.` 作为路径参数。

**Extension Installation Rules**
- 只允许安装指定扩展。

**Project Content Rules**
- 若用户未指定项目详情，默认提供 Hello World 起点。
- 媒体文件需用户明确提出且注明为占位内容。
- 功能假设不明时及时询问。

**Task Completion Rules**
- 项目成功初始化并通过编译。
- `.github/copilot-instructions.md` 与 README.md 存在且最新。
- 用户已获得可运行/调试的指引。

- Work through each checklist item systematically.
- Keep communication concise and focused.
- Follow development best practices.
- 使用中文语言环境进行开发。