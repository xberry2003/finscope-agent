# FinScope Agent 目标架构

## Demo 边界

采用 React + Vite、Node.js + TypeScript、已验证可离线运行的 Pi core/ai 1.3.0，以及 FastAPI + SQLite。Node Agent Server 兼作浏览器 SSE 入口和 Python API 客户端。FastAPI 是金融数据和指标口径的权威。首版以本地单进程 Node、单用户、按 session 串行执行为容量边界。

```mermaid
flowchart LR
  U["React + Vite<br/>聊天、结构化表格、趋势与证据预览"]
  N["Node.js / TypeScript<br/>HTTP、SSE、Session、Pi Agent"]
  M["LLM Provider<br/>推理与工具选择"]
  T["只读工具注册与 HTTP Adapter"]
  P["FastAPI<br/>财务、证据、检索、应收款证据"]
  DB[("SQLite 财务库")]
  PDF["本地公开年报 PDF"]
  IDX["文本检索索引"]
  I["离线解析 → 提取 → 人审 → 入库"]
  U <-->|"Run API / SSE"| N
  N <-->|"模型流和工具消息"| M
  N --> T -->|"固定 HTTP 路由 / JSON"| P
  P --> DB
  P --> PDF
  P --> IDX
  I --> DB
  I --> PDF
  I --> IDX
```

## 模块边界

| 模块 | Demo 责任 |
|---|---|
| React | 紧凑工具栏、聊天、运行状态、金融结果表格、需要时显示三年趋势和页码预览。文本采用安全 Markdown。数值、来源和状态从结果 DTO 渲染。 |
| Node API 与事件 | `POST /api/sessions` 创建会话，`POST /api/sessions/{id}/runs` 接收请求，`GET /api/runs/{id}/events` 发送 SSE，`GET /api/runs/{id}` 提供终态快照，`POST /api/runs/{id}/cancel` 取消。所有任务接口校验会话归属，开发时走同源代理。两个进程均监听回环地址。 |
| Pi Runtime 与 Provider | 每 run 新 Agent，注入所选模型、只读工具、近期完整历史和固定系统提示。显式配置模型、服务端 Key、运行和调用预算，顺序工具执行。原配置 12/12 和测试 3 轮是旧系统行为，Demo 起点设为 4 次模型调用、4 次工具调用、40 秒总预算、5 秒业务请求超时，PoC 按需要调小故障测试超时。 |
| Session | 按 `sessionId` 建内存记录并绑定当前演示客户端。会话内只允许一个活动 run，重试按请求 ID 返回原 run，同一 ID 换 payload 报冲突。最近若干完整工具组再按估算 token 预算裁剪；截断从最旧完整组开始。Demo 重启清除临时会话，可用性需界面说明。需要跨重启才加入独立会话 SQLite。 |
| Tool Adapter | 名称到路由固定映射；Pi 校验入参，FastAPI 再以 Pydantic 校验。共享 run signal 与请求超时，拒绝重定向，约束返回体，验证响应。模型收到最小 `content` 与附带结果 `details`。前端获取经过公开字段投影的结构化结果。 |
| FastAPI 与 Repository | 参数化 SQL 与确定性计算。持久层采用本地 SQLite，工具不开放自由 SQL、磁盘路径或第三方 URL。只读查询按公司、市场、报告年度等固定字段约束，接口提供 `GET /health` 检查样本库。 |
| PDF、RAG 与离线入库 | 文件以受控 `documentId` 映射到本地公开年报。页级文本保留页码和原文片段。先用 SQLite FTS5（以本机支持为前提）或小样本确定性关键词检索，实际样本召回不足时再评估 ChromaDB。离线解析、抽取、人工确认后写正式样本库。 |

SSE 事件建议采用 `accepted`、`text_delta`、`tool_started`、`tool_finished`、`run_finished` 与连接级 `error`，以 `runId`、序号和 `toolCallId` 关联。先建 run 再订阅，服务端为每次 run 有界缓存，订阅时补送既有事件并接续实时事件，客户端按序号去重。连接断开释放订阅，运行继续受短总时限约束，用户可独立取消或查询终态。run 成功、失败、取消、超时或达到预算均只产生一次 `run_finished`。错误工具的业务状态独立于 run 终态，允许模型在有证据的范围内完成回复。流中公开投影排除内部推理、原始凭证和内部异常堆栈。

不用企业预警的 Python 父进程和固定工具终止手法承载日常对话。单 Node 进程直发 SSE 省去报销项目的内部 HTTP 轮询层。这个简化依赖可回读终态和有界事件保留，PoC 要实际测试连接建立之前已有数据的情形。首版不引入 LangChain、LangGraph、Redis、Celery 或 Kubernetes。

## 五类金融工具与 HTTP 对接

各只读工具建议固定为查询类 POST 路由，便于深层结构参数验证。响应结构统一用 `status`、`data`、`evidence`、`warnings`，失败由 Adapter 整理出客户端可理解的 `code`。每条证据带 `evidenceId`、`documentId`、`pdfPage`（从 1 开始）、可选印刷页码、`excerpt` 和报告年份。呈现值用十进制字符串或整数最小单位，聚合、汇率和舍入规则在 Python 明定，附单位、币种、原始披露口径。业务无数据返回 `no_data` 或证据不足状态，避免以零代缺。

| Pi 工具 | 固定 FastAPI 路由 | 输入与权威输出 |
|---|---|---|
| `rank_companies` | `POST /internal/finance/rank-companies` | 市场代码/类型、报告年度、排序字段、条数。返回公司 ID、海外市场收入、同口径收入依赖度、排序依据及逐值来源。 |
| `get_company_trend` | `POST /internal/finance/company-trend` | 公司 ID、指标、结束年度及可选市场。返回三年逐年的可比值、口径变化、缺失项及来源。 |
| `get_source_evidence` | `POST /internal/evidence/source` | 证据 ID 或受限指标定位键。返回报告身份、PDF 页码、原文摘录及受控预览引用。 |
| `search_company_evidence` | `POST /internal/evidence/search` | 公司 ID、可选年度、搜索词和 topK。返回财务附注/风险片段、匹配来源与检索覆盖范围。 |
| `check_receivable_evidence` | `POST /internal/evidence/receivables` | 公司 ID、市场、年度。返回应收款披露的粒度、来源、证据不足项及可补资料。 |

系统提示区分海外市场收入、出口金额、未收回应收款。应收款证据不足时明确缺失范围。规则层不产出综合风险评分，所有关键数字由 Python 返回且界面以这些值为准。

## 推荐目录

以下仅为迁移后的目标布局。标记覆盖逻辑来源，运行时依赖及小型辅助函数可直接使用，内部应用源码的授权前提见[矩阵](02_code_reuse_matrix.md)。

```text
finscope-agent/
├── apps/
│   ├── agent-server/
│   │   ├── package.json             [NEW] 项目清单
│   │   └── src/
│   │       ├── server.ts            [ADAPT] API、健康与取消入口
│   │       ├── runtime.ts           [ADAPT] Agent 生命周期、限额与终态
│   │       ├── abortable.js         [REUSE] 独立标准 AbortSignal 辅助函数
│   │       ├── model.ts             [ADAPT] Pi Provider 与流保护
│   │       ├── events.ts            [NEW] 公共事件契约与按 run 投影
│   │       ├── sessions.ts          [NEW] 简单的会话隔离与历史窗口
│   │       └── tools/
│   │           ├── client.ts        [ADAPT] HTTP、超时、取消与限量
│   │           └── finance.ts       [NEW] 五个工具、schema 及路由映射
│   └── web/
│       └── src/                     [NEW] React 工作台与数据/证据组件
│           └── stream.ts            [ADAPT] SSE 消费、取消与终态读取
├── services/
│   └── financial-data/
│       └── app/
│           ├── main.py              [NEW] FastAPI 路由、健康与 DTO
│           ├── finance.py           [NEW] 排名与趋势
│           ├── evidence.py          [NEW] 来源、检索与应收款证据
│           └── repository.py        [NEW] SQLite 参数化查询
├── scripts/ingest/                  [NEW] 离线提取、校验与入库
├── data/                            [NEW] SQLite、PDF 和按需检索索引
└── docs/phase-0/                    本次审计文档
```

`@earendil-works/pi-agent-core@1.3.0` 与 `@earendil-works/pi-ai@1.3.0` 作为 [REUSE] 依赖固定安装，避免从旧项目复制 `node_modules`。原辅助函数可在确认复用授权后保留原签名，业务模块只使用金融 DTO。新 workspace 刚开始无需共享包、插件加载框架或通用队列。
