# FinScope Agent · 经纬智鉴

面向金融机构与出口信用保险机构的全球市场敞口与金融风险分析智能体。Demo 目标日期为 2026 年 12 月 15 日前。当前为 **STEP 02 Pi Agent 最小技术闭环**，提供独立的服务状态页和 Agent PoC 标签页。PoC 的企业、金额和证据均为虚构测试数据。

## 架构

```mermaid
flowchart LR
    Web["React · Vite · TypeScript"] -->|同源 /api 代理| Node["Node.js HTTP · TypeScript"]
    Node -->|SSE| Web
    Node --> Pi["Pi core / ai 1.3.0"]
    Pi <-->|Chat Completions| MiMo["MiMo"]
    Pi -->|固定 HTTP Tool| Python["FastAPI · Uvicorn · Pydantic"]
    Python -->|只读查询| Mock[("Mock SQLite")]
    Node -->|HTTP /health| Python
    Python -->|SELECT 1| DB[("空的正式库")]
```

React 使用原生 CSS。Node 使用内置 HTTP、fetch 和 TypeScript 类型剥离，承载 Pi 原生模型与工具循环。Python 负责 SQLite 连接、确定性排名和证据占位数据。状态页继续展示 STEP 01 的健康检查。

## Windows 本地运行

需要 Node.js 24 或更新版本、npm、Python 3.12 或更新版本、Git。已验证 Node.js 24.14.1、npm 11.11.0 和 Python 3.14.4。安装使用两个 npm 锁文件和独立 Python 虚拟环境。

```powershell
Set-Location -LiteralPath 'D:\桌面\my_proj\finscope-agent'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1
& .\services\financial-data\.venv\Scripts\python.exe .\scripts\init-poc-data.py
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-dev.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\check-health.ps1
```

若需选用已安装的另一版 Python，给安装脚本传入 `-PythonCommand 'C:\path\to\python.exe'`。已有虚拟环境会被复用。执行策略参数只影响当前 PowerShell 进程。重复安装前先停服务，安装会保留已有根目录 `.env`。

停止本项目服务：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\stop-dev.ps1
```

脚本也支持 `-Service finance`、`-Service agent` 或 `-Service web`。后台服务以 PID、启动时间和进程名称验证身份，Windows 停止脚本结束对应进程树。标准输出和错误日志保存在 `.run/`。

### 独立服务启动

完成安装后，可在三个 PowerShell 窗口中分别运行下列命令。前台启动的服务用各自窗口的 Ctrl+C 停止。

| 服务 | 从项目根目录执行 |
| --- | --- |
| FastAPI | `Set-Location .\services\financial-data`，然后 `& .\.venv\Scripts\python.exe -m app` |
| Agent Server | `npm.cmd --prefix apps/agent-server run dev` |
| React | `npm.cmd --prefix apps/web run dev` |

### 默认地址

| 用途 | 地址 |
| --- | --- |
| React 状态页 | [127.0.0.1:5173](http://127.0.0.1:5173/) |
| Agent PoC 工作台 | [127.0.0.1:5173/#poc](http://127.0.0.1:5173/#poc) |
| Node / Pi 健康 | [127.0.0.1:3001/api/health](http://127.0.0.1:3001/api/health) |
| Node 汇总状态 | [127.0.0.1:3001/api/system/status](http://127.0.0.1:3001/api/system/status) |
| Vite 同源状态代理 | [127.0.0.1:5173/api/system/status](http://127.0.0.1:5173/api/system/status) |
| FastAPI Swagger | [127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) |
| FastAPI / SQLite 健康 | [127.0.0.1:8000/health](http://127.0.0.1:8000/health) |

## 配置

参考 [环境变量模板](.env.example)。Node、Vite 和 Python 按脚本位置读取根目录 `.env`，进程环境变量优先。

| 变量 | 用途 |
| --- | --- |
| `APP_ENV` | 汇总接口显示的环境类别，默认 development |
| `WEB_HOST` / `WEB_PORT` | Vite 服务地址，默认 127.0.0.1:5173 |
| `AGENT_HOST` / `AGENT_PORT` | Node 服务地址，默认 127.0.0.1:3001 |
| `FINANCE_HOST` / `FINANCE_PORT` | FastAPI 服务地址，默认 127.0.0.1:8000 |
| `FINANCE_API_BASE_URL` | Node 到 FastAPI 的回环 HTTP 来源。若调整 FastAPI 端口，同步更新模板中显式写入的地址 |
| `FINANCE_API_TIMEOUT_MS` | 下游请求超时，默认 5000 毫秒，允许 1–60000 |
| `SQLITE_DB_PATH` | SQLite 文件路径。相对路径以项目根目录为基准 |
| `LLM_PROVIDER` / `LLM_BASE_URL` / `LLM_MODEL` / `LLM_API_KEY` | STEP 02.1 的服务端模型配置。STEP 01 健康链路可在这些变量为空时运行 |
| `MAX_MODEL_CALLS` / `MAX_TOOL_CALLS` | 单次执行的调用预算，默认 8 次模型、6 次工具 |
| `RUN_TIMEOUT_SECONDS` / `MAX_ACTIVE_RUNS` | 总限时与全局活动任务数，默认 90 秒和 1 个 |
| `POC_DB_PATH` | 可选的独立 Mock 库路径。默认 `data/mock/poc.db` |

### STEP 02.1 MiMo 连通性

按量付费接口使用 `LLM_PROVIDER=xiaomi-mimo`、`LLM_BASE_URL=https://api.xiaomimimo.com/v1` 和 `LLM_MODEL=mimo-v2.6-pro`。将密钥填入本地根目录 `.env` 的 `LLM_API_KEY`。

```powershell
npm.cmd --prefix apps/agent-server run model:check
```

单模型探针只发送一条短文本。完整链路可打开 Agent PoC 标签页，点击「排名及详情」和「发送」。每次执行会使用当前配置的 MiMo 额度。会话保存在服务内存，重启后清空。

## 测试

从项目根目录运行：

```powershell
npm.cmd --prefix apps/agent-server run typecheck
npm.cmd --prefix apps/agent-server test
npm.cmd --prefix apps/web run typecheck
npm.cmd --prefix apps/web run build
Push-Location .\services\financial-data
& .\.venv\Scripts\python.exe -m pytest -q
Pop-Location
```

浏览器打开状态页，确认 Node、Pi、FastAPI、SQLite 正常。执行 `stop-dev.ps1 -Service finance` 并点击「重新检查」，应看到 Node 和 Pi 仍正常、FastAPI 异常、SQLite 未确认。执行 `start-dev.ps1 -Service finance` 再检查，四项恢复正常。

## 常见问题

- 端口已占用时查看报错中的端口，在 `.env` 修改相应值。改 FastAPI 端口时同步修改 `FINANCE_API_BASE_URL`。已运行的服务须先用原项目脚本停止再启动。
- 若 Node 正常但 FastAPI 异常，查看 `.run/finance.stderr.log` 并检查回环地址与端口。FastAPI HTTP 503 诊断 SQLite 目录权限或文件路径。
- 若 npm 或 Python 启动失败，核对 `node --version`、`npm.cmd --version`、`python --version`。安装只修改本项目依赖目录。

## 设计与验收文档

- [Demo V1.0 架构定稿](docs/architecture/FinScope_Demo_V1.0.md)
- [现有项目审计](docs/phase-0/01_existing_pi_projects_audit.md)
- [代码复用矩阵](docs/phase-0/02_code_reuse_matrix.md)
- [目标架构](docs/phase-0/03_finscope_target_architecture.md)
- [迁移与 PoC](docs/phase-0/04_migration_and_poc_plan.md)
- [STEP 01 开发报告](docs/development/STEP_01_scaffold_report.md)
- [STEP 02 开发报告](docs/development/STEP_02_poc_report.md)
