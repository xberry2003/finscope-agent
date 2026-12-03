# 经纬智鉴 FinScope Agent — Demo V1.0

定稿日期：2026-12-03；目标：12 月 15 日前本地单用户演示。依据 Phase 0 四份审计报告和原 PRD。架构定稿不代表已完成联调或商用验收。

## 1. 范围

P0：一个国家、3–5 家 A 股样本、近三个已披露年度；金额榜、依赖度榜、企业趋势、数字原文溯源、回款证据缺口、真实模型自主调用工具。至少两家可比国别披露、一家仅大区或境外披露。不得混用国别收入、出口额、未结应收款。未披露不等于零。榜单明确样本及排除原因。暂不开发风险评分、制裁归因、费率、多人并发、自动全市场采集、复杂工作流和报告导出。

## 2. 冻结架构

```mermaid
flowchart TD
 U[React + Vite + TypeScript] --> N[Node API / SSE]
 N --> A[Pi Runtime core/ai 1.3.0]
 A <-->|模型调用与工具结果| M[真实 LLM API]
 A --> T[固定只读 Tool Adapters]
 T --> P[FastAPI / Pydantic]
 N -->|普通业务代理，不调用模型| P
 P --> S[Finance / Evidence / Retrieval / Receivable Services]
 S --> R[Repository / Validation / Decimal]
 R --> D[(SQLite)]
 S --> F[本地年报 PDF]
 S --> K[页级文本关键词索引]
 I[离线 Python 解析、提取、人审、入库] --> D
 I --> F
 I --> K
```

Pi 固定 `@earendil-works/pi-agent-core@1.3.0` 与 `@earendil-works/pi-ai@1.3.0`，使用报销助手薄运行层设计；企业预警仅借鉴兼容协议测试。禁止重写核心 Loop、复制旧业务或未经授权复制私有源码。Node 单进程，FastAPI 单进程，React 同源代理。开发服务绑定 127.0.0.1，建议端口 5173/3001/8000（有冲突再改）。Node 24.14.1 为审计基准；Python 先验依赖兼容，可用独立 3.12 环境，锁定实际通过验证的版本。LLM 以真实调用测试选定，不默认已通过。ChromaDB 仅在检索评测不足时引入。

## 3. 接口与安全

Node：POST /api/sessions；POST /api/sessions/{id}/runs；GET /api/runs/{id}/events；GET /api/runs/{id}；POST /api/runs/{id}/cancel。普通业务通过固定白名单代理 /api/finance、/api/evidence、/api/documents，不调用模型。PDF 仅按 documentId 映射，校验页码，禁止任意路径和 URL。两个后端独立 health。会话绑定客户端随机标识或同源 HttpOnly cookie；runId 非权限凭证。同一 session 一个活动 run，全局一个活动 run；请求 ID 幂等，重复不同 payload 冲突。内存记录有界，重启清空并提示。

SSE：accepted、text_delta、tool_started、tool_finished、run_finished；连接 error 与业务终态分开。事件带 runId、seq、toolCallId，支持有界回放和去重，缓存缺口用快照恢复。只一次终态；取消/超时后禁止后续模型与工具调用，底层请求消费取消信号，Python 查询自身有界。关闭网页不等于取消。输出不含内部推理、密钥或堆栈。

建议起点：8 次模型调用、6 次工具调用、90 秒总时限、5 秒普通金融 API 超时，顺序执行，模型自动重试关闭；均为待压测配置，不是保证。最终总结保留模型调用预算。Key 仅服务端环境变量。工具响应校验、大小上限、固定路径、拒绝重定向。React 金融数字直接从 DTO 渲染，LLM 文本若无法核实数字则不作为权威数据。

| Tool | FastAPI POST 路径 | 输入 |
|---|---|---|
| rank_companies | /internal/finance/rank-companies | regionId, year, sortBy, topK |
| get_company_trend | /internal/finance/company-trend | companyId, regionId, endYear（默认最近三已披露年度，可指定范围） |
| get_source_evidence | /internal/evidence/source | evidenceIds |
| search_company_evidence | /internal/evidence/search | companyId, years, query, topK |
| check_receivable_evidence | /internal/evidence/receivables | companyId, regionId, year |

统一 DTO：status (ok/no_data/insufficient_evidence/error)、data、evidence、warnings、可选 code。金额与比例用十进制字符串；单位、币种、年度、口径及证据引用随值返回。榜单带 datasetVersion、sampleCount、eligibleCount、excludedReasons、排序字段。证据含 evidenceId、documentId、报告年度/版本、pdfPage（1-based）、printedPage（可空）、表名、excerpt。前端展示证据卡与 PDF 页；无直接证据不生成国别应收金额。

## 4. 数据模型

| 表 | 字段要点 |
|---|---|
| companies | company_id, exchange, ticker, name |
| regions | region_id, name, granularity(country/region/overseas) |
| annual_reports | report_id/document_id, company_id, fiscal_year, version, disclosure_date, source_url, file_key, checksum |
| evidence_records | evidence_id, report_id, pdf_page, printed_page, table_name, excerpt, review_status |
| regional_revenues | company_id, report_id, region_id, original_region, metric_name, basis, amount, currency, unit, disclosure_status, evidence_id |
| financial_metrics | report_id, metric_code, amount, currency, unit, basis, evidence_id |
| document_pages | report_id, pdf_page, text, section, review_status |

显式区分未披露、未核验、不可比、已披露（含零）。启用外键和唯一约束，修订版本不重复统计；选定报告版本与合并口径一致。金额存整数最小单位或十进制文本，避免 SQLite REAL；若用文本金额，Python Decimal 排序，不按字符串排序。占比由同年可比分子/分母算出，分母为零或缺失则空。按相同币种排名，不擅自换算。百分比变化按百分点。正式样本与 Mock 库物理分离，记录版本和审核状态。

## 5. 目录

```text
finscope-agent/
  apps/agent-server/src/{server,runtime,model,events,sessions}.ts
  apps/agent-server/src/tools/{client,finance}.ts
  apps/web/src/{api,components,pages,stream.ts}
  services/financial-data/app/{main,schemas,finance,evidence,retrieval,repository}.py
  scripts/ingest/
  scripts/start-demo.ps1
  data/{raw,processed,finance.db}
  tests/{fixtures,contracts}
  docs/{phase-0,architecture,acceptance}
  .env.example
  .gitignore
  README.md
```

目录为逻辑划分，不要求创建无用空文件。原项目源码复制须先确认授权；新项目保留第三方许可。数据和密钥不提交 Git。

## 6. 实施顺序与阶段验收

| 阶段 | 建议日期 | 开发动作 | 阶段可见效果 / 闸门 |
|---|---|---|---|
| 1 骨架 | 12/3–4 | 建 React、Node、FastAPI，独立环境和锁文件，health、最小启动脚本 | 浏览器显示三个模块连通状态；无业务假装完成 |
| 2 PoC | 12/4–5 | Pi faux → 两次 HTTP Tool → FastAPI → 临时 SQLite → SSE；兼容协议 stub；真实模型测试 | 测试数据标识清晰，真实模型能自主选择工具，连续两次调用回填后总结；十项离线用例通过 |
| 3 数据底座（与 1–2 并行采集） | 12/5–7 | 定义 CSV/Schema、选样本、下载年报、人审国别收入及总营收、导入及证据绑定 | 至少两家可比企业，一家未单独披露；逐值可复算、可定位；Mock 与真实隔离 |
| 4 Finance Service | 12/7–9 | 排名、趋势、来源三个工具及普通业务 API；pytest | 不用模型也能查询双榜、趋势和原文；真实数字正确传至 Pi |
| 5 RAG / 回款 | 12/9–10 | 页级解析、公司年度过滤、关键词检索、证据缺口规则 | 可检索原文并解释，查无资料则明确未知；集团应收不推算国别应收 |
| 6 Agent 联调 | 12/10–11 | 注册五工具、Prompt、会话及预算、真实模型连续调用 | 自由提问→排名→选公司→趋势→证据→回答，真实调用轨迹可见；追问保留公司和市场 |
| 7 React 工作台 | 12/11–12 | 聊天、运行状态、双榜、趋势、证据面板、取消、错误和无数据态 | 普通查询与 AI 两入口共享数据，点击数值查看原文；模型离线仍可浏览数据 |
| 8 验收冻结 | 12/13–14 | 真模型回归、金额与证据复核、演示彩排、统一启动、样本冻结 | 可从干净环境启动，关键场景连续三次通过，保留明确的降级查询模式 |

日期为建议而非保证。真实数据获取是最大外部依赖，12/5 前若国别披露不足改选国家并缩小样本，不虚构。

## 7. 测试与交付

PoC 十项：正常调用、多轮结果配对、参数错误、Python 超时、500/非 JSON/非法 DTO、无数据、工具失败、SSE 分片/断连/回放、取消/上限/隔离、金额单位与页证据逐字段一致。关键项连续三次通过。真实模型独立验证协议、终态、取消和实际工具选择，不能用 faux 结果替代。

业务验收：双榜各自覆盖及排除原因；同年占比手工复算；三年口径变化及缺失展示；PDF 页真实定位；回款证据不足不推断金额；模型文本与权威结果无矛盾；直接查询与 Agent 查询一致。

演示脚本：① 查询目标市场样本双榜；② 追问第一家公司三年趋势；③ 点击数字核对原文分子分母；④ 询问当地未收回金额并展示证据缺口；⑤ 选择仅披露大区企业验证排除规则。模型故障时展示明确标注的普通查询模式，不称自主 Agent 验收通过。

交付物：README、锁文件、.env.example、启动脚本、已复核样本及来源清单、SQLite、检索索引、测试结果、演示脚本、已知问题和回退说明。

## 8. 目前未验证

Phase 0 仅报告报销助手四项离线检查与企业预警 6/6 测试通过；真实模型、TS→FastAPI HTTP 完整链路、React SSE、真实金融数据仍待本项目验证。旧应用为 private，内部复用授权未确认。当前架构未做源码运行审计、真实数据采集或生产压测；本文件为开发定稿建议。
