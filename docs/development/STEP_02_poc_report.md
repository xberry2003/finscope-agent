# STEP 02 Pi Agent 最小技术闭环

验收日期 2026-12-04（Asia/Shanghai）。所有企业、金额、比例和证据均为虚构测试数据。

## A. 完成情况

React PoC 工作台通过同源代理调用 Node。Pi 原生循环使用 MiMo 完成匿名本地会话中的文本和工具调用，经固定 HTTP 路由从 FastAPI 查询隔离的 Mock SQLite，再流式展示回复、工具轨迹及服务返回的结构化数字。STEP 01 状态页和健康接口保留。

现有 PRD、Demo 定稿和 Phase 0 审计资料已查阅。报销助手运行层及企业预警协议测试仅作参考，适配层独立实现。STEP 02 范围涵盖 Mock 技术链路。正式金融数据、正式工具、真实证据和产品 UI 留待后续阶段。

## B. MiMo 配置与兼容性

沿用现有根目录 `.env` 的小米 MiMo 按量端点及 `mimo-v2.6-pro`。模型协议为 OpenAI-compatible Chat Completions，服务端用当前安装的 `pi-ai@1.3.0` 处理流、JSON 参数和 Tool Call ID。使用兼容的 `thinking.type` 字段进行非推理文本与工具验证，关闭自动重试，模型请求 30 秒超时，默认整次运行 90 秒、最多 8 次模型和 6 次工具。凭证只由 Node 读取。

实际 MiMo 验证了普通文本、流式正文、单次工具调用、两次依次调用及结果回填、动态企业选择、无数据、会话追问、正常终止及供应商 usage。本地协议测试单独验证分片参数、两次 ID 配对、异常流、认证错误和请求超时。

## C. Pi 原生调用链

1. `apps/agent-server/src/poc-api.ts` 的 `createPocApi` 校验浏览器归属、请求 ID、活动任务数，创建 run 并调度。
2. `apps/agent-server/src/agent-run.ts` 的 `executeRun` 创建独立 `Agent`、注册工具和回合上限，订阅生命周期并调用 `agent.prompt`。
3. 安装包 `pi-agent-core/dist/agent.js` 的 `runPromptMessages` 调用 `runAgentLoop`。Pi 负责 tool call 分派、参数验证、结果消息和下一轮模型请求。
4. `apps/agent-server/src/model.ts` 的 `createMimoAdapter` 调用当前版 Pi Chat Completions 流。工具调用 `tools/poc-tools.ts` 的固定路径与有界客户端。
5. `services/financial-data/app/poc/routes.py` 使用 Pydantic，`repository.py` 通过只读、参数化 SQLite 查询计算排名。React 直接渲染经过 Node 校验和投影的 DTO。
6. `sessions.ts` 保存有界事件和快照。React `api/poc.ts` 按序号合并 SSE，断开时查询快照并恢复。

## D. 真实闭环演示

输入是「在2024年德国市场，查询收入依赖度最高的测试企业，再查询这家企业的企业详情及证据。」

| 顺序 | 实际调用 | 结果 |
| --- | --- | --- |
| 1 | `query_test_companies`，call ID `call_03619e36c861488ab9b82eaf`，`DE / 2024 / revenue_ratio / 1` | `MOCK-001`，当地收入 2,000,000 元，总营收 8,000,000 元，25.00%，`MOCK-E-1-DE-2024` |
| 2 | `get_test_company_details`，call ID `call_a2d6f0af63bd4f50b8943707`，`MOCK-001 / DE / 2024` | 同一企业、金额、比例及证据 ID，证据为虚构占位 |

首次用户可见回答列出「2024年德国市场收入依赖度最高的测试企业」，报告测试企业A、`MOCK-001`、2,000,000 元、8,000,000 元、25.00% 和 `MOCK-E-1-DE-2024`，并标注「以上均为虚构测试数据，不代表任何真实企业或财务情况。」后续同类浏览器请求还返回占位来源及第 11 页，页面结构化数字一致。

用完全相同的输入换独立 fixture 后，真实 MiMo 从排名结果选中 `MOCK-003`，详情工具请求也变为 `MOCK-003`（`call_84cb39b4ea3b441d878332aa`）。其当地收入 2,000,000 元、总营收 5,000,000 元、收入依赖度 40.00%，证据 ID 为 `MOCK-E-3-DE-2024`。验收后恢复默认库，再查首位为 `MOCK-001`、25.00%。

## E. 测试结果

| 层次 | 命令或实际操作 | 结果 |
| --- | --- | --- |
| STEP 01 回归 | `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/check-health.ps1` | React、Node/Pi、FastAPI、SQLite 和同源代理均通过 |
| Node 类型和自动测试 | `npm.cmd --prefix apps/agent-server run typecheck`、`npm.cmd --prefix apps/agent-server test` | 类型通过，23/23，最终版本连续三次通过。含 STEP 01 既有 10 项 |
| FastAPI 与临时 SQLite | 在 `services/financial-data` 中运行 `& ./.venv/Scripts/python.exe -m pytest -q` | 11/11，覆盖两个排序、隔离、证据、无数据、非法参数、库异常和独占锁超时 |
| React 类型和生产构建 | `npm.cmd --prefix apps/web run typecheck`、`npm.cmd --prefix apps/web run build` | 均通过 |
| 真实 MiMo A、B、C、E、F | `node scripts/check-poc-live.mjs` | 5/5，普通文本、金额排名、排名后详情、无数据、同会话追问 |
| 真实 MiMo D | FastAPI 临时切换至独立 alternate fixture，然后 `node scripts/check-poc-live.mjs --alternate` | 1/1，同一问题使第二次工具参数从 `MOCK-001` 改为 `MOCK-003` |
| Edge 浏览器 | PoC 标签页点击「排名及详情」再点击「发送」 | 观察到终态前工具事件和正文增量，终态完成；详情和排名表与 SQLite 数字一致。同源 HTTP 和 390px 布局已检查 |
| Mock 隔离 | 对比 `data/database/finance.db` 前后 SHA-256 | 一致。默认和替代 Mock 库均为独立文件 |

浏览器首轮暴露代理转发 Host 与浏览器 Origin 不同的问题，修正后浏览器 POST 返回 201，并完成实际 UI 流程。自动测试按服务端点注入故障，不主动给真实 MiMo 制造认证失败或大量超时。浏览器真实模型取消未单独消耗额度验证；离线测试已证明取消中断 HTTP 等待并禁止后续模型调用，且只产生一个终态。

## F. 运行指标

首流耗时从创建 run 到第一个工具事件或正文增量。供应商 Token 列只列实时响应的 `total_tokens`。缺失 usage 在快照为 `null`，部分可用时以 `reportedCalls` 标注覆盖范围。替代样本中还核对了原始 prompt 和 completion 计数。

| 场景 | 模型调用 | 工具调用 | 首流 ms | 总耗时 ms | 供应商 Token |
| --- | ---: | ---: | ---: | ---: | ---: |
| A 普通文本 | 1 | 0 | 668 | 736 | 526 |
| B 金额排名 | 2 | 1 | 6,359 | 18,707 | 1,572 |
| C 排名后详情 | 3 | 2 | 6,122 | 19,110 | 2,352 |
| D 替代 fixture | 3 | 2 | 5,890 | 20,311 | 2,496 |
| E 无数据 | 2 | 1 | 6,958 | 14,191 | 1,280 |
| F 同会话追问 | 1 | 0 | 9,855 | 10,390 | 1,104 |
| 浏览器重复闭环 | 3 | 2 | 1,021 | 5,131 | 2,444 |

D 的供应商原始计数为 prompt 2,110、completion 386，共 2,496，3/3 次请求提供 usage。两个工具耗时为 24/17 ms。C 的两个工具耗时为 10/11 ms。最后一次浏览器复测取得 prompt 2,104、completion 340，两个工具耗时 6/5 ms。

## G. 文件变化

- Node 新增 `agent-run.ts`、`model.ts`、`poc-api.ts`、`sessions.ts`、`tools/poc-tools.ts` 及自动化测试。复用并整合已有 MiMo 探针。
- React 保留 `App.tsx` 状态页，新增 `pages/AgentPoc.tsx` 和 `api/poc.ts`。
- FastAPI 新增独立 `app/poc/` 与测试，正式库健康检查保持原有路径。
- 新增 Mock 初始化和真实验收脚本，更新 README、环境模板和忽略规则。原 PRD 未修改。运行库、父项目凭证、本地配置和运行日志均在提交范围外。

## H. Windows 启动、验证及停止

```powershell
Set-Location -LiteralPath 'D:\桌面\my_proj\finscope-agent'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1
& .\services\financial-data\.venv\Scripts\python.exe .\scripts\init-poc-data.py
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-dev.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\check-health.ps1
```

打开 [本地 PoC](http://127.0.0.1:5173/#poc)。有运行进程时，先停再重装依赖。仅需重启可省略 setup 和已初始化的 Mock 库步骤。

```powershell
npm.cmd --prefix apps/agent-server test
npm.cmd --prefix apps/web run build
# 下面的命令会使用真实 MiMo 额度。
node scripts/check-poc-live.mjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\stop-dev.ps1
```

重现替代样本时，先用 `scripts/init-poc-data.py --db .run/alternate.db --fixture alternate` 初始化独立文件。停止 FastAPI，在当前 PowerShell 设置 `$env:POC_DB_PATH = (Resolve-Path .run/alternate.db).Path`，使用 `start-dev.ps1 -Service finance` 启动并运行 `node scripts/check-poc-live.mjs --alternate`。完成后停止 FastAPI，恢复原变量并重启 FastAPI。

## I. 局限

MiMo 的非推理流文本与这两项只读工具通过验证。推理模式下的历史推理回传、正式工具及供应商异常线上复现仍待后续验证。取消会终止 Node 的等待并阻止新调用，SQLite 通过只读、索引、行数和查询时限限制工作量；浏览器断开 SSE 后 run 会继续直到终态或预算耗尽。会话只保存在内存中，最多保留最近四个完整轮次与 64 KiB 上下文，单个 run 回放最多 256 个事件、最多保留 30 分钟，超出窗口用快照恢复。

## J. 下一阶段与结论

STEP 02 技术验收通过，具备进入 STEP 03 的技术条件，当前没有阻塞项。STEP 03 可继续使用 Pi 运行调度、MiMo 适配、会话 SSE 和有界 HTTP 调用设计。正式数据阶段应以独立、可追溯的 Repository、明确的指标口径和正式查询契约替换 Mock 业务模块。本阶段止于 STEP 02。
