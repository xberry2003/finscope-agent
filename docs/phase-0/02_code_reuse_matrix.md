# 代码复用评估矩阵

报销助手和企业预警的路径均相对各自原项目根目录，绝对路径、版本和运行范围见[审计报告](01_existing_pi_projects_audit.md)。A 为直接迁移，B 为轻量改造，C 为借鉴设计，D 为不建议迁移，E 为新开发。表内工作量用于比较，低为小时级，中为约半天到一天，高为跨模块工作。A 涉及旧应用源码时，以内部复用授权为前提。未确认授权时，按已观察到的接口行为独立实现。

| 模块 | 来源项目 | 源码路径 | 当前实现方式 | 运行验证情况 | 复用等级 | 改造要求 | 风险 |
|---|---|---|---|---|---|---|---|
| Pi Runtime 依赖 | 报销助手 | `apps/agent/package.json:21–22`、`package-lock.json:391,404`（同目录） | 直接使用 core/ai 1.3.0 | 本机已安装版与锁一致，faux 模型多轮通过 | A | 直接依赖这对同版本 MIT 包，低 | 实际目标模型及 Windows 环境须过 PoC。升级属于独立验证 |
| Promise 等待取消辅助函数 | 报销助手 | `apps/agent/src/stream.js:41–47` `abortable` | 标准 AbortSignal，解除调用方等待 | 在活动工具取消用例间接覆盖 | A | 独立抽取，低 | 底层 I/O 仍须消费 signal |
| Agent 编排核心片段 | 报销助手 | `apps/agent/src/runtime.js:189–196,273–355,370–382` | 每任务创建 Agent，按任务限时、按轮次和工具次数限额 | 两次工具回流、参数错误、取消和上限已测 | B | 提取初始化、终态与限额片段，低。完整类包含报销预处理、提示和链接整理 | 取消与超时竞态，最终文本可能与权威证据不同 |
| 模型流保护 | 报销助手 | `apps/agent/src/stream.js:5–38` `guardedStream` | 规范化 Provider 流异常、终态与中断 | 正常流、取消间接覆盖，挂起或提前 EOF 本次未单测 | B | 保留流包装，补终态、监听器清理及错误分类，低 | 解开等待后仍可能有供应商在途请求 |
| DeepSeek / faux 适配 | 报销助手 | `apps/agent/src/providers.js:5–51` | Pi 内存模型集合、Flash 白名单、显式 Key、无重试 | faux 路径实测，真实供应商未测 | B | 改成预先配置的模型，抽出 faux 合成测试响应，低 | 模型别名、OpenAI-compatible 实现及 usage 字段差异 |
| SDK 模型配置与兼容流测试 | 企业预警 | `scripts/pi-agent/run.mjs:23–37`、`run.test.mjs:13–23,32,44–53` | SDK auth/models，回环 OpenAI-compatible SSE 模拟器 | 6 个测试中的 SDK 集成用例运行通过 | B | 改写回放响应，模拟两次 Tool Call 和一次最终答案，低 | 测试作为协议样本。SDK 1.5.2 的配置接口与直接 core 1.3.0 有差异 |
| 工具注册与结构化结果 | 报销助手 | `apps/agent/src/expense-tools.js:23,119–146`、`runtime.js:273–289`（同目录） | 静态 schema / execute 清单，Pi 校验；content/details 并行投影 | 参数拦截与真实 Pi 工具执行已测 | B | 保留工厂格式和尺寸上限，换五个只读 schema，低 | 参数校验需覆盖类型、枚举、年份范围和上限 |
| Node HTTP Tool Adapter 基础 | 报销助手 | `apps/agent/src/expense-tools.js:64–118` | 固定回环来源、取消与超时合并、JSON 和错误映射 | 静态审计。报销工具集成测试存在，本次未跑 | B | 提取逐块限量读取和信号传递，用固定路由映射到 FastAPI，补响应验证与状态映射，低 | 旧调用协议、身份、写入重试语义不能套用。Node 取消需印证服务端执行状态 |
| API 任务与取消路由 | 报销助手 | `apps/agent/src/server.js:12,30–31,54–56,67–82` | 内部消息、任务状态、取消与健康 | 运行层取消实测，旧 HTTP 静态 | B | 整合到单 Agent Server，移除业务路由，低 | 避免仅凭 task ID 查询或取消，健康状态含下游可用性 |
| Pi 订阅到 SSE | 报销助手 | `apps/agent/src/runtime.js:329–347`、`apps/expense-web/agent-chat.cjs:70–72,123–159` | Pi 累计文本，代理轮询，再推 SSE | 运行层工具完成事件已测，浏览器 SSE 静态 | B | 复用事件投影、心跳和终态处理；改成同进程直发及脱敏结果投影，低至中 | 订阅释放、慢连接、终态重复、断连后状态 |
| Session 隔离及上下文 | 报销助手 | `apps/agent/src/runtime.js:43–77,91–153`、`apps/agent/src/store.js:1–96,144–190` | 按用户存储、单用户排队、消息修复、SQLite 历史及 Web 同步 | 任务隔离已测，旧归档与重启覆盖来自现成测试 | C | 沿用完整工具组和序列化思路，独立做精简会话，中 | 旧 Store 跨应用依赖、历史导入会带入私有业务数据 |
| 浏览器 SSE 解析与状态 | 报销助手 | `apps/expense-web/public/agent-chat.js:203–244,252–290` | Fetch POST 流解析、取消、历史核对和分页 | 静态，有旧浏览器测试 | B | 抽到 React 消费层，校验事件、处理跨 chunk/CRLF 和断开，低 | 解析器与当前单行 JSON 帧约定绑定 |
| Markdown 与通用表格样式 | 报销助手 | `apps/expense-web/public/chat-markdown.js:6–60`、`public/agent-chat.css:26+`（同应用） | markdown-it、DOMPurify、滚动表格与票据链接 | 静态 | B | 复用禁原生 HTML、消毒和滚动策略，移除票据路由，低 | 结构化金融表格独立渲染，跟踪 vendor 许可和安全补丁 |
| 文件预览、历史及工作台布局 | 两项目 | 报销 `apps/expense-web/agent-chat.cjs:82–95`；预警 `frontend/src/components/DueDiligenceWorkspace.tsx:78,284–318,368` | 员工凭证 PDF 转页，与 React 任务/历史/报告下载 | 静态 | C | 借鉴视图状态、错误与下载处理；用受控文档 ID 提供页锚点，中 | 票据预览绑定身份、大小与页数，报告下载缺页级定位 |
| TS/Node 与 Python 子进程通信 | 企业预警 | `scripts/pi-agent/core.mjs:38–91`、`backend/app/real_codex_service.py:750–860` | JSONL、退出码、阶段、超时和终止 | Node→合成 Python 路径已测，FastAPI 父进程静态 | C | 借鉴稳定错误码、终态与清理；HTTP 作为新项目通信，中 | 固定任务、文件与进程生命周期偏重；跨平台终止差异 |
| FastAPI 健康与本地启动 | 企业预警 | `backend/app/real_codex_main.py:132`、`backend/app/mock_main.py:50`、`scripts/start_backend_real.sh:27` | 路由和 Uvicorn 启动脚本 | 静态 | C | 参考健康路由和独立启动，新写各服务的本地启动配置，低 | 旧脚本依赖旧目录和部署环境 |
| 固定尽调、报销业务与旧桥 | 两项目 | 预警 `scripts/pi-agent/run.mjs:43–69`；报销 `apps/agent/src/expense-tools.js`、`source-snapshot/wecom-bridge/server.mjs:2365,2513` | 单次终止、写入工具、企业微信或自研 Function Calling | 固定尽调模拟验证通过，其余静态 | D | 无移植任务 | 业务、身份、数据及执行语义均不同 |
| FastAPI 财务服务、公开数据与证据 | FinScope | 新建 `services/financial-data/`、`data/`、`scripts/ingest/` | 五类只读查询、指标、SQLite、PDF 页证据、RAG 和离线校验 | 待 PoC 与数据验收 | E | 新设计查询与证据契约，按可审计样本逐步开发，高 | 会计口径、缺失值、跨年币种单位、人工复核 |
| 金融工作台与 Agent 事件契约 | FinScope | 新建 `apps/web/`、`apps/agent-server/src/events.ts` | React 组合聊天、金融表格、趋势和原文证据 | 待 PoC | E | 实现公开事件 DTO 与数据组件，中 | 文本生成不能覆盖结构化权威结果 |

## 取舍

Pi 的直接优势在本地测试中可观察。模型第一次给出 Tool Call，Pi 负责参数验证、结果配对、下一轮模型请求和事件。旧自研循环需要自己维持这些语义。仍由应用负责模型供应商契约、回合预算、工具权限、会话与证据正确性。企业预警的固定编排行为证明 SDK 能消费兼容协议流，成功后刻意只用一次请求，因此不能作为自主多轮稳定性的证据。

主方案选择报销助手的薄运行层，保留企业预警的协议测试方法。当前不存在已通过本轮端到端验证的 TypeScript→FastAPI HTTP 工具组件。HTTP 客户端和 Python 子进程分别提供了可参考的两部分证据。
