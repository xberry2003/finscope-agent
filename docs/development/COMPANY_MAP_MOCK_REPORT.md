# 企业地图工作台第一阶段验收

验收日期 2026-12-06。工作台以独立前端 Mock 运行。两家企业各有三个样本财年，合计覆盖七个市场。样本企业、代码、金额、披露状态及年报页码均为虚构演示记录。

## 运行和入口

在仓库根目录运行 `npm.cmd --prefix apps/web run dev`，使用终端输出的本地地址。工作台只需前端服务。服务状态和 PoC 的后端功能仍使用原有服务。

| Hash | 页面 |
|---|---|
| `#/companies` | 默认入口，按企业名称或样本证券代码检索 |
| `#/companies/chenghai?year=2024&view=2d` | 澄海精工企业总览 |
| `#/companies/chenghai?year=2024&view=3d&region=MX` | 澄海精工墨西哥详情 |
| `#/companies/chenghai-drive?year=2021&view=2d&region=MX` | 澄海传动的非连续财年样本 |
| `#status` | 服务状态 |
| `#poc` | Agent PoC |

复制链接反映已确认的财年。拖动时预览会即时更新地图、数据及已打开的抽屉，松手才写入浏览器历史。无效财年会用最新可选财年替换当前地址。3D 回退时保留链接请求的视图，界面提示当前显示 2D，可再次点击 3D 重试。

## 文件和资产

- `apps/web/src/App.tsx` 接入企业工作台和导航。 `apps/web/src/companies/` 包含公司查询、路由、面板、地图、时间轴、抽屉和样式。
- 2D 使用本地 SVG 矢量地图，满足七个样本市场的国家面、可点击点位、平移和缩放。3D 使用按需加载的 `globe.gl@2.46.2`，锁文件解析到 Three.js 0.187.0。两者均为 MIT。生产构建通过 Vite 输出 `dist/.vite/license.md`。[globe.gl](https://github.com/vasturiano/globe.gl) · [Three.js 许可证](https://github.com/mrdoob/three.js/blob/dev/LICENSE)
- `world.json` 源自 Natural Earth Vector v5.1.2 的 1:110m Admin 0 Countries。保留几何与地区 ID，ISO A2 缺省时取 ISO A2 EH，坐标保留三位小数。两张地图共用此资产，地图界面标注 Natural Earth。[原始 GeoJSON](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_110m_admin_0_countries.geojson) · [公有领域许可](https://www.naturalearthdata.com/about/terms-of-use/)
- 地图靠左、数据靠右、抽屉在最右侧的布局参考了用户提供的 World Monitor 截图。实现和演示数据由 FinScope 独立编写。[World Monitor](https://github.com/koala73/worldmonitor)

## 实测

使用 Playwright 驱动 Windows Chrome 158，对生产构建执行浏览器操作。桌面视口 1440 × 900，窄屏视口 390 × 844，后者启用了触屏模拟。3D 主路径使用 SwiftShader 软件 WebGL。

| 场景 | 结果 |
|---|---|
| 桌面 | 按名称命中多个候选，方向键选择并回车进入。点选墨西哥，拖动至 2022 财年时立即显示「当年无记录」，地图缩放保持，松手后才更新 URL。方向键和刻度均可提交财年。 |
| 地图操作 | 通过 2D 国家面点选、返回总览、滚轮缩放、拖动平移和复位，以及 3D 旋转、缩放、切换美国点位和抽屉开启后的地图尺寸更新。 |
| 桌面跨视图 | 澄海精工 2024 财年墨西哥在 2D、3D 点位和详情面板均为 248 人民币百万元，详情依赖度为 12.4%。抽屉显示相同企业、地区和财年，原数据面板仍可见。 |
| 窄屏 | 按代码选中澄海传动，点选墨西哥，触控拖至 2021 财年并切换至 3D。点位与面板一致显示 24 人民币百万元，抽屉覆盖在右侧且可关闭。 |
| 路由与口径 | 通过复制链接、刷新直达、前进后退、无效企业返回、缺省或无效财年归正。核对澄海精工 2024 财年集团收入 2,000、可比地区收入合计 900、澳大利亚披露为零、巴西不可比。 |
| 回退及离线依赖 | Chrome 禁用 WebGL 后显示降级提示，仍能用 2D、年度和列表查询。桌面与窄屏主流程的请求仅访问本地前端静态资源。 |
| 现有入口 | `#status` 和 `#poc` 页面可渲染。此轮验证前端入口，后端健康和真实模型的验收沿用原 PoC 记录。 |

实际执行 `npm.cmd --prefix apps/web run typecheck` 和 `npm.cmd --prefix apps/web run build`，均通过。Vite 对约 578 kB gzip 的 3D 分块保留体积提示。分块在进入 3D 时加载。真实移动设备和硬件 GPU 性能留待后续验证。

## 正式接口接入

- 正式业务 API 验收后，从 `apps/web/src/companies/data.ts` 的 `companyDirectory` 和年度视图数据处接入。通过 Node 的固定业务代理获取结构化 DTO，沿用公司、财年、地区、币种、单位、口径、披露状态和证据引用。正式关键数字由后端确定性服务提供。
- 在 `apps/web/src/companies/Workbench.tsx` 的 `AgentDrawer` 使用共享上下文接入会话。复用 `apps/web/src/api/poc.ts` 的 `pocRequest`、`followRun` 及现有 SSE 恢复逻辑，待会话上下文契约验收后启用。

## 深色态势工作台改版

企业选择后默认进入 3D。工作台使用左侧地图、中央披露动态与财务数据、右侧市场洞察与依赖度的三列布局。2D 和 3D 共用财年、地区和图层配置。图层可搜索及开关，样本信号点用于定位演示市场。市场依赖度来自同年样本收入与集团收入的比值。

- 页面布局参考 [World Monitor](https://github.com/koala73/worldmonitor) 的工作台。FinScope 组件和样式独立实现，使用自身标识。
- 3D 地球使用 NASA Earth Observatory 的 2016 Black Marble 0.1° 全球彩色图。将 3600 × 1800 JPEG 转换为同分辨率的本地 WebP。图像署名 NASA Goddard Space Flight Center。[NASA 原图](https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144898/BlackMarble_2016_01deg.jpg) · [NASA 署名](https://svs.gsfc.nasa.gov/30876) · [NASA 媒体使用指南](https://www.nasa.gov/nasa-brand-center/images-and-media/)
- 样本信号是用于演示图层交互的示意点，实际财务展示仍使用本地 Mock 年报记录。市场洞察使用确定性摘要，Agent 抽屉保留接入占位。

本轮生产构建通过 `npm.cmd --prefix apps/web run typecheck` 和 `npm.cmd --prefix apps/web run build`。Chrome 实测 1910 × 838 桌面、1440 × 900 桌面和 390 × 844 触屏模拟，验证夜景纹理、信号图层、地区点选、年度拖动、2D/3D、历史和复制链接。禁用 WebGL 后，2D 点位与财务数据仍可操作。工作台主路径只请求本地静态资源，原 `#status` 和 `#poc` 仍可打开。

## 2D 地图与视图切换

2D 主视图改用按需加载的 MapLibre GL JS 6.21.0（BSD 3-Clause）。底图采用 Web Mercator、东西经 180° 边界和纵向相机约束，渲染面随画布调整，支持惯性拖拽、滚轮与双指缩放。局部边界使用 Natural Earth v5.1.2 的 1:50m Admin 0 Countries，保留地区 ID 和三位小数坐标。原 1:110m SVG 留作无 WebGL 回退，并使用裁切和相机约束填充画布。[MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) · [Natural Earth 1:50m 原始边界](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_50m_admin_0_countries.geojson) · [公有领域许可](https://www.naturalearthdata.com/about/terms-of-use/)

World Monitor 的桌面平面地图使用 MapLibre、Deck.gl 与 Protomaps，切换引擎时交接相机中心。FinScope 内置信号和底图资产，继续使用现有少量样本点。2D 转 3D 时旧地图轻微滚动并留屏，等夜景纹理就绪后转入地球，返回 2D 恢复其缩放和平移。减少动态效果模式直接交接画面。[World Monitor 地图引擎](https://github.com/koala73/worldmonitor/blob/main/docs/map-engine.mdx) · [视图切换源码](https://github.com/koala73/worldmonitor/blob/main/src/components/MapContainer.ts)

生产构建通过 `npm.cmd --prefix apps/web run typecheck` 和 `npm.cmd --prefix apps/web run build`。Chrome 1440 × 900 实测全画布渲染、南向拖过南极海岸、缩放、信号筛选、地区点选和往返视角恢复。模拟延迟夜景纹理，验证旧地图与其控件保持可见，地球就绪后完成过渡。390 × 844 触屏验证拖动与减少动态效果，另验证快速反复切换和关闭 WebGL 后的 SVG 回退。2D 底图和纹理均由本地前端服务提供。

### 东西边界和地球清晰度

2D 停止在东西经 180°，单幅底图随画布大小设定最小缩放比例。3D 保持夜景底色，提升球面精度、纹理采样和高分屏渲染比例，增强蓝色大气晕染和国界描边。Chrome 1440 × 900 生产构建实测，放大后分别连续向东、向西拖动，地图在两端稳定停住。复位和 2D/3D 切换通过，德国点位与财务数据联动，国界图层可独立开关。确认纹理实际加载为 3600 × 1800，类型检查和构建均通过。

## 企业入口动效与补充材料

企业选择页参考 Magic UI Globe，使用按需加载的 `cobe@0.6.4` 实现可拖动的点阵地球。每个标签页初次进入等待四秒后揭示中文介绍与玻璃搜索表单，支持跳过和减少动态效果。输入非空时启用「查看企业」并展开选填材料区。企业仍通过本地样本目录匹配。文件选择与拖放仅记录当前页面的文件名称等识别信息，页面可移除列表项，进入工作台不上传或入库。[Magic UI Globe](https://magicui.design/docs/components/globe) · [COBE 源码和许可](https://github.com/shuding/cobe)

`npm.cmd --prefix apps/web run typecheck` 与 `npm.cmd --prefix apps/web run build` 均通过。桌面 Chrome 核对四秒淡入、搜索按钮状态、键盘选企业、选择或拖入再移除文件、返回首页不重复等待，以及流程中无 API 请求。390 × 844 触屏模拟核对跳过后输入聚焦、材料区、证券代码跳转和无横向溢出。禁用 WebGL 和开启减少动态效果时，表单仍可立即使用。

全屏首页复测通过。Chrome 1920 × 880 和 390 × 844 下，首页无顶栏，背景四边贴合视口。桌面点阵地球直径约为窗口宽度的 66%。确认企业搜索可进入工作台，工作台与服务状态页仍显示顶部导航。类型检查和构建通过。

## 面板顺序与主题

中间栏先显示「企业总览」或选中市场的「地区详情」，再显示「披露动态」。亮色和深色适用于首页、工作台、服务状态及 PoC，首次取系统偏好，之后保存用户选择。Chrome 1440 × 900 和 390 × 844 复测面板顺序、两种模式切换、跨路由与刷新保留主题，两种尺寸均无横向溢出。另在 WebGL 验证深色地球、地区详情与 Agent 抽屉。类型检查和构建通过。
