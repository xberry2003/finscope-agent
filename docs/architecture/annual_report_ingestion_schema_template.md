# FinScope 年报入库 Schema 范本

版本 0.1 · STEP 03 评审稿 · 2026-12-05

适用于正式金融服务的 SQLite 库 `data/database/finance.db`。年报 PDF 保留原件，SQLite 保存报告版本、已披露的事实和证据定位。本范本沿用 Demo 定稿的实体名称，通过地理归属、报告范围、披露状态和证据字段支持 PRD v0.6 的四类任务。样例均为虚构。

依据 [Word PRD v0.6](<../金融制裁与出口业务分析_Agent_PRD_v0.6(1).docx>) 和 [Demo V1.0 架构定稿](FinScope_Demo_V1.0.md)。

## 1. 四类场景如何使用年报数据

| PRD 场景 | 年报可入库的事实 | 完成进一步判断需要的资料 |
| --- | --- | --- |
| 出口公司 | 按披露地区或业务分部列示的收入、同口径总营收、报告期末应收及坏账准备、经营与回款附注 | 订单及收入确认明细、买方与付款方、合同账期、应收及回款台账、适用政策原文 |
| 出口公司的上下游企业 | 对手披露的主要客户或供应商集中度、现金流、应收或预付、供应中断及采购依赖说明 | 本企业销售与采购台账、对手身份、到期与逾期余额、预付款、待交订单、可用资金 |
| 高校与研究所 | 公司—市场—财年面板、附注披露的会计处理、合并范围及重述、可追溯的定量和定性证据 | 研究样本规则和对照组、政策时点、可比口径及其他解释所需数据。保险费率研究另需承保暴露、赔付和追偿 |
| 保险公司 | 公开披露的海外经营暴露、集中度、信用减值、结算和资金限制线索，供核保形成补件清单 | 投保单、买方和限额、币种账期、损失记录、保险责任与计费基数、机构评级和定价规则及版本 |

以上四类任务共用公司、报告、财务和证据表。上传台账、政策原文、承保材料各用独立来源契约，后续通过经过核对的主体与时点关联。

## 2. STEP 03 核心表与字段

下表的 `TEXT`、`INTEGER` 指 SQLite 类型。除注明可空的字段外，建议设为必填。主键采用稳定 ID，外键由导入脚本与 SQLite 共同检查。

| 表 | 一行的含义 | 建议字段与约束 |
| --- | --- | --- |
| `companies` | 发行人主体 | `company_id TEXT PK`、`legal_name TEXT`、`exchange TEXT`、`ticker TEXT`、`industry TEXT?`。证券代码保留前导零，`(exchange,ticker)` 在 Demo 样本内唯一 |
| `regions` | 一个标准市场或披露汇总范围 | `region_id TEXT PK`、`display_name TEXT`、`granularity TEXT`（`country`、`region`、`overseas`）、`iso_country_code TEXT?`（仅国家级使用）。同名汇总区域按定义建档 |
| `annual_reports` | 一份年报的一个公开文件版本 | `report_id TEXT PK`、`company_id FK`、`report_fiscal_year INTEGER`、`title TEXT`、`version TEXT`、`disclosed_on TEXT`、`source_url TEXT`、`file_key TEXT`、`sha256 TEXT`、`supersedes_report_id FK?`。建议 `(company_id,report_fiscal_year,version)` 唯一；`file_key` 是本地文件逻辑键 |
| `evidence_records` | 文件版本内的一个表格单元格或一段原文 | `evidence_id TEXT PK`、`report_id FK`、`pdf_page INTEGER`（从 1 起）、`printed_page TEXT?`、`section_title TEXT?`、`table_name TEXT?`、`row_label TEXT?`、`column_label TEXT?`、`excerpt TEXT`、`review_status TEXT`、`reviewed_at TEXT?`。表格事实应填写行列标题 |
| `financial_metrics` | 一个发行人在指定报表范围与期间披露的一项未按国家分配的财务数值 | 下表共用字段，加 `metric_code TEXT` 与 `dimension_key TEXT`，默认整组为 `all`。例如合并营业收入、应收账款余额、坏账准备、应收净额、经营现金流 |
| `regional_revenues` | 一个发行人在指定口径和期间披露的一个地区收入数值 | 共用字段，加 `region_id FK`、`original_region TEXT`、`geography_role TEXT`、`metric_code TEXT`、`denominator_fact_id FK?`。分母指向 `financial_metrics` 中经核验的合并营业收入 |
| `disclosure_coverage` | 对某公司、财年、指标和目标市场的披露查验结果 | `coverage_id TEXT PK`、`report_id FK`、`fiscal_year INTEGER`、`metric_code TEXT`、`target_region_id FK`、`coverage_status TEXT`、`scope_key TEXT`、`basis_code TEXT`、`evidence_id FK?`、`review_note TEXT?`。若确认只披露上级范围，关联该汇总披露的证据，可加 `parent_fact_id FK?` |

### 两类数字事实共用字段

| 字段 | 类型 | 填写规则 |
| --- | --- | --- |
| `fact_id`、`report_id`、`evidence_id` | TEXT / FK | 每条数字指向实际取数的报告版本和原文位置。导入时校验证据与报告版本一致 |
| `fiscal_year`、`period_kind` | INTEGER / TEXT | 实际数值所属年度与期间类型。收入、现金流属于 `flow`，应收、预付余额属于 `balance`。比较列的财年可以早于年报所属财年 |
| `period_start`、`period_end` | TEXT? / TEXT | ISO 日期。期间流量填起止日，期末余额只填截止日。与报告的 `disclosed_on` 分别记录 |
| `scope_key`、`basis_code` | TEXT / TEXT | 报表主体范围与指标具体定义，如 `consolidated`、`parent_only`、`export_sales_by_destination`。需要识别范围变更时建立有版本的范围键 |
| `value_variant`、`review_status` | TEXT | 例如 `as_reported`、`restated`，以及 `pending`、`approved`、`rejected`。正式查询使用复核通过的版本 |
| `raw_value`、`source_unit` | TEXT | 原表值与原单位，如 `6,380.37` 和 `万元`，保留精度及原始符号供复核 |
| `amount_decimal`、`currency` | TEXT / TEXT | 转成基础货币单位后的十进制字符串和 ISO 币种，例如 `63803700`、`CNY`。金额用 Python `Decimal` 比较和聚合。PRD 扩展的天数、人数和百分比可另设数量值及单位 |

建议在报告版本内以期间、口径、主体范围、指标和对应维度组成业务唯一键。保留来源提供的 `report_id`，并按查询的 `as_of`、披露日期和明确的版本选择规则选取同一事实的单个版本。跨报告使用分母只在同主体、同范围、同起止期间、同币种且数值版本兼容、人工确认后建立明确关联。

### 指标与地理口径

| 类别 | 建议编码 | 查询含义 |
| --- | --- | --- |
| 地区收入 | `regional_operating_revenue`、`export_sales_revenue`、`overseas_subsidiary_local_revenue` | 保留不同收入口径及归属方式。金额榜按同币种、可比口径输出 |
| 总量与财务附注 | `total_operating_revenue`、`accounts_receivable_gross`、`receivable_loss_allowance`、`accounts_receivable_net`、`advance_to_suppliers`、`operating_cash_flow` | 总营收是收入依赖度候选分母。应收总额和坏账准备以报表披露范围为准 |
| 地理归属 | `customer_location`、`sales_destination`、`issuer_reported_region`、`subsidiary_location`、`unknown` | 原文标签与标准市场一起保留。后续报关目的地可单独编码，并与披露收入区分 |

`disclosure_coverage.coverage_status` 建议使用 `disclosed`、`not_separately_disclosed`、`not_collected`、`not_comparable`、`unverified`。年报欧洲汇总有数值时，欧洲录入事实行，德国可有一条 `not_separately_disclosed` 查验行。已披露为零通过事实行的 `amount_decimal=0` 表达。观察日回放只选用该日已公开的报告和重述版本。

## 3. 可复制的 CSV 导入样例

示例使用 UTF-8。下面提供事实、覆盖和证据表的最小跨表样本，业务 ID 和金额仅用于演示。导入时先建立公司、地区和报告三个主表，再导入证据和事实，最后导入查验记录。源文件路径、披露链接及 PDF 校验和由原件登记环节补齐。

**`financial_metrics.csv`**

```csv
fact_id,report_id,evidence_id,fiscal_year,period_kind,period_start,period_end,scope_key,basis_code,value_variant,review_status,raw_value,source_unit,amount_decimal,currency,metric_code,dimension_key
F-DEMO-001,R-DEMO-2024,E-DEMO-TOTAL,2024,flow,2024-01-01,2024-12-31,consolidated,group_operating_revenue,as_reported,approved,8000,万元,80000000,CNY,total_operating_revenue,all
```

**`regional_revenues.csv`**

```csv
fact_id,report_id,evidence_id,fiscal_year,period_kind,period_start,period_end,scope_key,basis_code,value_variant,review_status,raw_value,source_unit,amount_decimal,currency,region_id,original_region,geography_role,metric_code,denominator_fact_id
F-DEMO-002,R-DEMO-2024,E-DEMO-REGION,2024,flow,2024-01-01,2024-12-31,consolidated,export_sales_by_destination,as_reported,approved,1200.50,万元,12005000,CNY,REG-EUROPE-DEMO,欧洲,sales_destination,export_sales_revenue,F-DEMO-001
```

**`evidence_records.csv`**

```csv
evidence_id,report_id,pdf_page,printed_page,section_title,table_name,row_label,column_label,excerpt,review_status,reviewed_at
E-DEMO-TOTAL,R-DEMO-2024,80,76,财务报表,合并利润表,营业收入,2024年度,虚构合并营业收入 8000 万元,approved,2026-12-05T10:00:00+08:00
E-DEMO-REGION,R-DEMO-2024,32,28,经营情况,地区外销收入,欧洲,2024年度,虚构欧洲外销收入 1200.50 万元且本表仅列大区汇总,approved,2026-12-05T10:00:00+08:00
```

**`disclosure_coverage.csv`**

```csv
coverage_id,report_id,fiscal_year,metric_code,target_region_id,coverage_status,scope_key,basis_code,evidence_id,review_note,parent_fact_id
C-DEMO-DE,R-DEMO-2024,2024,export_sales_revenue,DE,not_separately_disclosed,consolidated,export_sales_by_destination,E-DEMO-REGION,仅有欧洲汇总,F-DEMO-002
```

该样例的欧洲收入占比可以根据两个事实复算为 15.01%。查询德国金额时应返回「未单独披露」及欧洲汇总原文链接。

## 4. 按需入库的年报附注

| 表或文件 | 记录粒度与建议字段 | 输出边界 |
| --- | --- | --- |
| `report_disclosures` | 一条报告中的可定位文字陈述。可设 `disclosure_id`、`evidence_id`、`topic_code`、`subject_company_id`、`region_id?`、`event_on?`、`reported_status`、`review_status`。主题可含结算限制、回款异常、业务中断及会计处理 | 保存发行人陈述及其时间。政策状态引用另行采集的正式政策证据 |
| `counterparty_disclosures` | 一条对客户、供应商或匿名集合的公开披露。可设 `report_id`、`counterparty_role`、`original_label`、`resolved_entity_id?`、`identity_status`、`fact_id?`、`evidence_id` | 报告里的匿名编号保存在本报告语境。跨企业或跨期关联需要身份核对 |
| `document_pages` | 一个报告版本的一页文本。可设 `report_id`、`pdf_page`、`section_title?`、`text`、`extraction_method`、`review_status` | 为后续原文关键词检索准备。关键数值通过复核事实和证据表进入计算 |

## 5. 导入与 Agent 查询验收

1. **原件与证据**。先登记证据使用许可、正式公开日期、版本、哈希和 PDF 页码。每个入榜数字都应能定位到报告原表，比例的分子和分母分别具备证据 ID。
2. **确定性计算**。由 FastAPI 的服务层使用 `Decimal` 计算 `地区收入 ÷ 同期合并营业收入`。分母为零、缺失或不可比时比例为空并注明原因。排序使用未舍入值，展示时再按约定舍入。
3. **口径与样本**。在数据批次清单记录 `dataset_version`、报告版本、目标市场、财年、纳入规则和复核状态。输出样本数、有效家数及排除原因。大区与所属国家数值通过各自披露粒度展示，合计前检查覆盖重叠。
4. **固定工具契约**。Agent 按已声明的公司、市场、期间、指标、排序或证据 ID 查询。服务返回 `status`、`data`、`evidence`、`warnings` 和 `datasetVersion`。任务涉及回款时，工具返回公开数据能支持的结论及待补资料。
5. **首批验收样本**。至少选两家有同口径国别披露的企业和一家只有大区或境外汇总的企业。逐条核对金额榜、依赖度榜、跨年趋势、分母缺失、明示零值和版本时点。用上一节样例做导入前的最小校验。
