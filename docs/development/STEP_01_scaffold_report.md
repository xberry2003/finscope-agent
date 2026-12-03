# STEP 01 工程骨架开发报告

验收日期 2026-12-03，Asia/Shanghai。工程为 FinScope Agent（经纬智鉴）。

## 开发前检查

- 工作目录为 `D:\桌面\my_proj\finscope-agent`。初始仅有 `docs/`，没有本地 Git 元数据、旧工程文件或可供比较的未提交 Git 修改。默认三个端口均经实际绑定验证可用。
- 初始和提交前的 `git ls-remote origin` 均成功返回空引用。本地采用 `main`，origin 为 [xberry2003/finscope-agent](https://github.com/xberry2003/finscope-agent)。
- 查阅了 [Demo 架构定稿](../architecture/FinScope_Demo_V1.0.md) 和 [Phase 0 四份报告](../phase-0/)。未找到独立的制裁金融 Agent PRD，也没有初始 README.md 或 AGENTS.md。
- 只读查阅报销助手的清单、锁文件和运行层相关源码。FinScope 独立实现适配层，未复制旧源码、数据或凭证，未修改旧目录。

## 实现与取舍

- React 状态页通过 Vite 同源代理读取 Node 汇总响应。页面展示前端渲染、Node、Pi 依赖、FastAPI、SQLite、最近检查时间和 STEP 01 阶段。
- Node 使用标准库 HTTP、fetch、超时和响应校验，支持 HTTP 服务关闭信号。Pi 探针真实导入 core 的 `Agent` 与 ai 的 `createModels`，读取两份已安装包清单。版本偏差、依赖加载失败、网络不可达和 SQLite 失败分别表示。
- FastAPI 使用 Pydantic 响应和按次 SQLite 连接，执行 `SELECT 1;`。SQLite 失败返回 HTTP 503，Node 根据其独立的 SQLite 字段展示故障。
- 根目录 `.env` 由服务端读取，相对 SQLite 路径按项目根解析。PowerShell 脚本通过 PID、启动时间和进程名称记录管理本项目进程，Windows 停止脚本针对匹配的进程树执行终止。
- npm 锁文件按应用分开；Python 使用本机兼容的 3.14.4 和项目独立虚拟环境。STEP 01 仅建立运行边界，正式金融 schema、模型请求、工具循环和 SSE 留待所对应阶段。

## 实际版本

| 组件 | 版本 |
| --- | --- |
| Node.js / npm / Git | 24.14.1 / 11.11.0 / 2.54.0.windows.1 |
| Python / FastAPI / Uvicorn | 3.14.4 / 0.165.0 / 0.55.0 |
| Pydantic / pytest / httpx | 2.14.4 / 9.2.0 / 0.29.0 |
| React / React DOM | 19.3.1 |
| Vite / TypeScript | 8.4.1 / 5.9.3 |
| Pi core / Pi ai | 1.3.0 / 1.3.0 |
| Edge（浏览器验收） | 158.0.4370.45 |

## 实际执行结果

| 检查 | 命令或动作 | 最终结果 |
| --- | --- | --- |
| 安装与复用配置 | `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/setup.ps1` | 通过。两个 npm 安装与锁文件一致，独立 venv 的 requirements 可解析，重复安装前后 .env 哈希一致 |
| Node 类型检查 | `npm.cmd --prefix apps/agent-server run typecheck` | 通过 |
| Node 健康及下游处理 | `npm.cmd --prefix apps/agent-server test` | 10/10。覆盖真实 Pi 安装版本与加载、下游正常、SQLite 降级、FastAPI 停机、响应体超时、非 JSON、无效 JSON、无效结构、重定向及超过 8 KiB |
| FastAPI / SQLite | 在 `services/financial-data` 执行 `& ./.venv/Scripts/python.exe -m pytest -q` | 2/2。临时测试库隔离、健康请求、SELECT 1、无业务表及连接失败标记通过 |
| Python 依赖一致性 | 在 `services/financial-data` 执行 `& ./.venv/Scripts/python.exe -m pip check` | 通过 |
| React 类型 / 生产构建 | `npm.cmd --prefix apps/web run typecheck` 和 `npm.cmd --prefix apps/web run build` | 均通过 |
| 一键启动和健康脚本 | `start-dev.ps1`、`check-health.ps1` | 通过。直接健康检查、Node 汇总及 Vite 同源汇总均成功。Swagger HTTP 200 |
| Edge 浏览器正常态 | 访问 `http://127.0.0.1:5173/`，检查 DOM 和实际网络来源 | 通过。五条状态正常，两个 Pi 版本可见，业务状态请求来自 Vite 同源 |
| FastAPI 单独停止和恢复 | `stop-dev.ps1 -Service finance`，在同一页点击重新检查，然后 `start-dev.ps1 -Service finance` 并再次检查 | 通过。停机时 FastAPI 异常、SQLite 未确认，Node / Pi 仍正常；恢复后均正常且检查时间更新 |
| 一键停止及重复启动 | `stop-dev.ps1`；检查三个端口均可重新绑定；再执行 `start-dev.ps1` | 通过。三个受管服务退出，重新启动和已运行时重复执行均通过 |

首次验证暴露了 ESM 包清单查找、pytest 共用临时目录权限和 Windows PowerShell 引号兼容问题，已修正并通过复测。开发服务占用原生依赖文件时，Windows 无法重装；安装脚本现会在修改依赖前检测已运行的受管服务。浏览器验证使用 Edge 无头实例；测试目标定位和进程输出捕获修正后，完成健康、故障、恢复三态检查。

## Git 与待验证

提交范围包含工程、测试、脚本、配置模板、开发报告和五份既有项目文档。真实 .env、运行数据库、日志、PID、浏览器验收临时文件、构建产物和本地依赖在忽略范围内。本阶段不执行 push。

真实模型兼容性、正式 Tool Calling、正式金融数据库和 SSE 业务链路仍待验证。STEP 02 应先用 Pi faux 和隔离的临时 SQLite 验证两次 HTTP 工具调用、结果回填和 SSE 终态，再验证目标模型的协议兼容性及取消行为。本阶段止于 STEP 01。
