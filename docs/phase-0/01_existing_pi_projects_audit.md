# 现有 Pi Agent 项目审计

审计日期：2026-12-03。主查范围为 FinScope 当前目录、报销助手的应用与来源快照、企业预警的主后端、Pi harness、前端及启动配置。检查了对应 README、npm 清单、锁文件和已安装包。相关主路径使用 `package-lock.json`，未在这些包目录中发现 pnpm 或 Yarn 锁文件。两个旧项目均可读取，因此无需补充目录权限。未读取凭证文件、私人业务数据、备份和浏览器用户目录。引用行号对应本次本地文件。

## 项目与依赖

| 简称及本地根目录 | 声明、锁定及安装版本 | 实际接入 |
|---|---|---|
| 报销助手 `D:\桌面\my_proj\reimbursement-system` | `apps/agent/package.json:21–22` 直接声明 `@earendil-works/pi-agent-core@1.3.0`、`@earendil-works/pi-ai@1.3.0`。与锁文件 391、404 行和已安装包一致。 | Node ESM JavaScript 直接创建 Pi Agent，并以 `pi-ai` 驱动模型。 |
| 企业预警 `D:\桌面\enterprise-warning-rpa` | `scripts/pi-agent/package.json:8–9` 直接声明 `@earendil-works/pi-coding-agent@1.5.2`、`typebox@1.3.27`。SDK 传递引入同版本 core 和 ai。锁文件 415、428、464、1466 行与已安装包一致。 | Node ESM JavaScript 从 Python 任务进程启动，通过 Pi SDK 间接创建 Pi Agent。 |
| 报销旧桥快照 | `source-snapshot/wecom-bridge/package.json` 及相邻锁文件无 Pi 依赖。 | 快照的自研循环与主应用中的 Pi 运行路径分别存在。 |

本次查到的实际包名使用 `@earendil-works`。两个选定入口均调用运行时代码，仅引用类型的情况未出现在已追踪链路中。

## 报销助手调用链

| 阶段 | 源码证据 |
|---|---|
| 浏览器到 Agent API | `apps/expense-web/server.js:1319–1322` 挂载 Express 工具与聊天路由。`apps/expense-web/agent-chat.cjs:31–68,123–144` 的 `createChatRouter` 校验浏览器来源及员工身份，代理 `POST /messages` 给内部 Node HTTP 服务。`apps/agent/src/server.js:12,30–31,54–56,67–82,100–109` 的 `createServer` 接单、提供健康、任务、取消和历史接口。 |
| Agent 生命周期与模型 | `apps/agent/src/runtime.js:116,142,189–196,300–320,349–355` 的 `submit → schedule → execute` 按用户排队，每任务创建 `new Agent`，注入历史、提示、工具和 `streamFn`，调用 `agent.prompt`。`apps/agent/src/providers.js:5–30,33–51` 的 `demoAdapter` 和 `createAdapterFactory` 都调用 `models.streamSimple`。 |
| Tool Call 与执行 | `apps/agent/node_modules/@earendil-works/pi-agent-core/dist/agent.js:243,289` 的 `Agent.prompt` 进入 `runAgentLoop`。`dist/agent-loop.js:79,157–180,366–372,492,574` 中 Pi 执行循环、分派调用、验证参数并调用 execute。`apps/agent/src/runtime.js:273–289` 封装注册、信号及结果上限。`apps/agent/src/expense-tools.js:23,64–118,119–146` 提供静态工具定义和 HTTP 执行，目标为 `apps/expense-web/agent-api.cjs:485–542` 所在的 Express 工具 API。 |
| Tool Result 到下一轮模型 | Pi 的 `dist/agent-loop.js:157–180,398–408,658` 将工具结果作为 `toolResult` 回填上下文。`hasMoreToolCalls` 与 `finishTurn` 控制继续调用模型。实际工具同时返回模型可读的 `content` 和结构化 `details`，运行层限制序列化结果约 32 KB。 |
| 最终输出 | `apps/agent/src/runtime.js:329–347,356–382` 投影公开文本、记录事件和最终状态，报销模式还做业务回复后处理。`apps/expense-web/agent-chat.cjs:70–72,135–159` 投影任务快照并输出 SSE。`apps/expense-web/public/agent-chat.js:265–290` 解析 SSE 并更新界面。 |

### 运行、模型与工具边界

- `AgentRuntime` 默认每任务 30 秒、最多 12 次模型调用及 12 次工具调用，可配置。正常停止由 Pi 依据模型结束及剩余 Tool Call 决定。运行层以 `beforeToolCall` 限工具次数、`finishTurn` 限模型次数，取消和超时调用 `AbortController` 及 `agent.abort()`，异常或空回复进入失败终态。顺序执行是应用配置。Pi 本身也有并行分支，首版推荐维持顺序。取消对等候和协作式 I/O 有效，远端 Python 的实际计算结束仍需单独验收。源码见 `runtime.js:78–88,177–196,300–320,349–394`、`stream.js:11–47`。
- 真实模型适配限定官方 DeepSeek Flash 及两个本地支持的模型别名。需要显式网络开关、模型名和环境变量 Key，内存模型集合关闭默认凭证发现，有流式输出，输出上限 4096，供应商重试为 0。本任务仅做离线验证。需为 FinScope 选定的 OpenAI-compatible endpoint 实测 Tool Call 参数分片、result ID 回填、usage 和取消。旧任务指标记录模型次数、工具次数和耗时，未见在应用层累计 token。源码见 `providers.js:33–51`、`config.js:19–30`、`runtime.js:132,378–380`。
- 工具使用固定名称和 JSON Schema，Pi 负责调用前校验，报销后端另做权限、操作白名单和身份绑定。未见独立通用 Registry 服务。HTTP 客户端使用固定回环来源、禁止重定向、合并任务取消与请求超时、JSON 转换及错误映射。旧 `invoke` 在完整读取响应后检查体积，FinScope 应借鉴 `receiptRequest` 的逐块上限和取消。旧写操作幂等、员工令牌文件、票据处理均属于报销业务。其真实 Tool HTTP 目标是 Node/Express。另一个 Python 员工镜像采用标准库 HTTP Server，未发现它作为此 Pi 工具适配路径。见 `expense-tools.js:64–118,119–146`、`agent-api.cjs:531–542`、`apps/employee-mirror/server.py:3,70–87`。

### 会话、流式通信与工作台

- 同一用户串行、不同用户各自有任务队列。每个任务创建新 Agent，恢复该用户上下文。历史写入 Node SQLite，以用户键区分，启动时识别中断任务并修复不完整工具结果。完整工具调用组、近十轮业务提示和默认 80 条消息上限有参考价值，消息条数与实际模型 token 预算需分别处理。旧 Store 耦合报销历史、Web 同步及旧数据导入。见 `runtime.js:43–77,91–105,116–153,292–306`、`apps/agent/src/store.js:1–16,56–96,144–190`。
- Pi 订阅接收助手更新、回合和工具开始/结束。浏览器 SSE 由代理约每 120 ms 轮询任务快照，呈现文本快照、工具完成名称与错误标记、终态 `done` 和连接异常 `error`，没有浏览器可消费的结构化 Tool Result 或逐工具开始事件。连接断开只停推送，独立取消接口停止任务。代理有约 310 秒的观察窗口和心跳，达到窗口末尾可直接结束连接。现成的浏览器测试见 `apps/agent/test/browser-chat.test.js:15`，本次未执行。源码见 `agent-chat.cjs:70–79,116–159`、`public/agent-chat.js:252–290`。
- 对话窗口、历史分页、取消、PDF 凭证预览都存在。Markdown 经 markdown-it 与 DOMPurify 处理并做表格滚动与链接处理。该实现直接操作 DOM，PDF 路由绑定员工凭证，适合参考交互。未在已追踪对话界面发现可直接迁移的金融图表与结构化金融表格。见 `public/agent-chat.js:60–84,152–168,190–244`、`public/chat-markdown.js:6,26–60`、`agent-chat.cjs:82–95`。旧 Agent 启动见 `scripts/start-agent.ps1` 与 `apps/agent/package.json:7–16`。

### 旧自研 Function Calling 分支

`source-snapshot/wecom-bridge/server.mjs:2175,2223` 的 `callLLMProvider/callLLM` 直接请求模型。`callDirectReimbursementAgent` 与 `legacyCallOpenClawAgent` 分别在 2365、2513 行开始，2385–2392、2527–2532 行有手写 12 轮循环，2475、2585 行涉及命令工具执行，2607 行 `processMessage` 是消息处理入口。快照还存在原生 OpenClaw 分支（2322、2504 行）。这些分支不作为 FinScope 的运行底座。主项目报销工具可绕过模型执行个别业务预处理和回复整理，已追踪对话核心循环仍由 Pi 实现。

## 企业预警调用链

| 阶段 | 源码证据 |
|---|---|
| 用户请求与队列 | `frontend/src/api/dueDiligenceApi.ts:58–66,81–105` 提交及查询任务。`backend/app/real_codex_main.py:41–46,73–83` 的 `create_job/get_job/cancel_job` 接收请求，`backend/app/real_codex_service.py:448–470,908–939` 排队并执行。 |
| FastAPI 到 Node | `backend/app/agent_runtime.py:12–29` 的 `harness_name/pi_command` 选择进程并构造参数，应用代码默认 `codex`，部署单元 `deploy/due-diligence-real-api.service:16` 显式选 `pi`。`real_codex_service.py:750–811` 的 `run_process` 启动 Node、读取 JSONL 和退出码。 |
| 模型与 Agent 初始化 | `scripts/pi-agent/run.mjs:23–37,54–61` 使用 `ModelRuntime.create/getModel` 和 `createAgentSession/session.prompt`，进程内临时 session。`scripts/pi-agent/node_modules/@earendil-works/pi-coding-agent/dist/core/sdk.js:252–271` 实例化 `Agent` 并接 `modelRuntime.streamSimple`，`dist/core/agent-session.js:1513` 转发到 `agent.prompt`。同树 `pi-agent-core/dist/agent.js:292` 进入 Pi `runAgentLoop`。 |
| Tool Call、执行及结果 | `run.mjs:43–57` 注册唯一工具 `run_due_diligence`，空对象 TypeBox Schema、拒绝附加字段、目标从后端 payload 绑定。`scripts/pi-agent/core.mjs:38–91` 的 `createPipeline/run` 只允许一次调用，以 Node 子进程启动固定 Python 脚本，解析阶段消息。Node 返回 `content/details` 和 `terminate: true`。Pi 仍负责工具结果消息，但成功流程到此结束，第二次模型决策被应用有意省略。 |
| 最终状态 | `run.mjs:61–78` 检查模型错误、调用次数、退出码和结果 JSON，发出阶段、错误或完成记录并 dispose。FastAPI 再以 `validate_pi_artifacts` 校验文件并发布最终任务状态（`real_codex_service.py:937–950`、`agent_runtime.py:48+`）。浏览器约 1.6 秒轮询（`dueDiligenceApi.ts:15,99–105`），展示任务进度并下载报告。 |

- 模型默认配置为自定义 DeepSeek provider 与 Pro 模型。使用专用目录的 auth/models 配置，只读检查了加载方式和示例测试配置。SDK 设置关闭会话级重试、禁用自动压缩，供应商设置为最多 1 次重试及 90 秒超时。外层默认超时 3600 秒，可取消，并有进程终止与升级清理路径（`run.mjs:7–37`、`agent_runtime.py:31–45`、`real_codex_service.py:804–860`）。应用事件未转发 token usage，业务用量上报为任务事件。首版财务问答不能直接沿用这些长任务参数。
- 工具和技能受固定白名单约束，业务参数由 Python 任务绑定。项目未展示多工具自主编排、会话历史持久化、跨任务对话、上下文预算或浏览器 SSE。阶段 JSONL 不是模型文本流。每任务新进程与 in-memory session 降低串扰风险，但引入进程启动成本及平台相关的进程树清理。
- `scripts/start_backend_real.sh:27` 使用 Uvicorn。`real_codex_main.py:132–134` 提供健康路由，`deploy/pi-harness.md` 记录部署和检查方式。前端是 React 工作台，有任务进度、历史报告和文件下载（`DueDiligenceWorkspace.tsx:78,138–159,284–318,368`、`JobStatusPanel.tsx:58`、`dueDiligenceApi.ts:117–154`），未在主任务链路发现聊天 SSE、金融图表或 PDF 页证据预览。

## 离线验证结果

| 对象 | 执行环境与验证 | 仍待验收 |
|---|---|---|
| 报销助手 | Node 24.14.1。在内联脚本导入原 `AgentRuntime`，使用系统临时 SQLite、Pi faux 模型和合成工具。四项检查通过：两次工具调用后模型第三次决策并回复；非法参数返回工具错误且未执行；模型轮次上限；活动工具取消和任务归属隔离。未运行原测试文件，因其默认在旧项目 `local-data` 写入测试库（`runtime.test.js:28–33`）。 | 真实供应商、浏览器 SSE、既有报销 API 与真实持久化恢复为源码或现成测试证据。 |
| 企业预警 | Node 24.14.1、Python 3.14.4。执行 `node --test scripts/pi-agent/core.test.mjs scripts/pi-agent/run.test.mjs`，6/6 通过。测试用临时目录、随机回环端口上的 OpenAI-compatible SSE 模型及合成 Python 脚本。覆盖一次触发、路径和错误处理、无工具拒绝成功、模拟 402 阻止工具、成功后仅 1 次模型请求。 | FastAPI 服务、线上部署、真实 RPA 和真实模型未经本轮验证。Python 假进程及 HTTP 模拟端均由测试运行并退出。 |

Windows 下 Node SQLite 产生实验特性警告。Phase 0 以原安装版本为准，无安装、升级、旧项目改动或付费模型调用。README 对生产的描述是文档证据，健康接口及真实服务可用性仍未实测。

## 许可证与审计参考

两套 Pi core、ai、SDK 与企业预警 TypeBox 的本地包元数据为 MIT。报销另有 `@napi-rs/canvas@1.0.13`（MIT）、`pdfjs-dist@6.4.299`（Apache-2.0），只为票据链存在。前端 vendor 自带 markdown-it 15.0.3 的 MIT 声明与 DOMPurify 3.4.17 的 Apache-2.0 / MPL-2.0 文件。报销旧桥快照清单为 ISC。主项目应用清单为 private，审计范围未发现主应用源码的开放授权声明。任何应用源码拷贝前确认内部复用/分发授权，第三方按实际选入版本保留声明，传递依赖在新锁文件生成后复查。

审计使用了 pi-agent 技能的 SDK 参考来定位模型、会话和事件接口。版本结论来自本地安装包。技能出处为 Kassis、Agarwal、He、Patel、Brueckner（2026）。 [Scientific Agent Skills v2](https://arxiv.org/abs/2609.00065)
