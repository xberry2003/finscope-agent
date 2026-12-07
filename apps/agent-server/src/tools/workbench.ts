import { readFileSync } from "node:fs";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { Type } from "@earendil-works/pi-ai";
import { basis, companyDirectory, disclosureLabel, getYearView, measure, percent, regions } from "../../../../packages/demo-data/companies.ts";

export function resolveWorkbenchContext(value: unknown) {
  if (!value || typeof value !== "object" || !("companyId" in value) || typeof value.companyId !== "string" ||
      !("year" in value) || typeof value.year !== "number") return;
  const company = companyDirectory.get(value.companyId);
  const year = value.year;
  if (!company?.years.some(item => item.year === year)) return;
  const region = "region" in value ? regions.find(item => item.id === value.region) : undefined;
  if ("region" in value && !region) return;
  return { company, year, region, key: JSON.stringify([company.id, year, region?.id]) };
}

type WorkbenchContext = NonNullable<ReturnType<typeof resolveWorkbenchContext>>;
const toolName = "get_workbench_panel";
const skill = readFileSync(new URL("../../skills/workbench/SKILL.md", import.meta.url), "utf8");

export function workbenchPrompt({ company, year, region }: WorkbenchContext) {
  return `你是 FinScope 工作台的金融数据助手。
当前面板：${company.name}（${company.ticker}），${year} 财年，${region ? `${region.name}（${region.id}）` : "企业总览"}。

${skill}`;
}

export function createWorkbenchTool(context: WorkbenchContext): AgentTool {
  const { company, year, region } = context;
  return {
    name: toolName,
    label: "查询工作台面板",
    description: "Read the current company's workbench financial panel and source pages. Omit fiscal_year for the visible panel year. For trends, call once per requested available year. This is separate from the SQLite test-company dataset.",
    parameters: Type.Object({ fiscal_year: Type.Optional(Type.Integer({ minimum: 1900, maximum: 2100 })) }, { additionalProperties: false }),
    async execute(_id, args, signal) {
      signal?.throwIfAborted();
      const fiscalYear = args && typeof args === "object" && "fiscal_year" in args ? args.fiscal_year : year;
      const availableYears = company.years.map(item => item.year);
      if (typeof fiscalYear !== "number" || !availableYears.includes(fiscalYear)) {
        return { content: [{ type: "text", text: JSON.stringify({ status: "no_data", availableYears }) }], details: { status: "no_data" } };
      }
      const data = getYearView(company, fiscalYear);
      const source = (page: number) => ({ report: `虚构年报 ${fiscalYear}`, page });
      const result = {
        status: "ok", dataset: "工作台演示数据", company: company.name, fiscalYear, availableYears,
        selectedRegion: region?.id ?? null, currency: "CNY", unit: measure, basis,
        total: data.fiscal.total, totalSource: source(data.fiscal.totalPage),
        covered: data.covered, comparableCount: data.comparableCount, subtotal: data.subtotal,
        markets: data.markets.map(({ id, name, record }) => ({
          id, name, disclosure: disclosureLabel(record),
          revenue: record?.status === "disclosed" ? record.amount : null,
          dependence: record?.status === "disclosed" && data.fiscal.total > 0
            ? percent.format(record.amount / data.fiscal.total) : null,
          source: record && "page" in record ? source(record.page) : null,
        })),
      };
      return { content: [{ type: "text", text: JSON.stringify(result) }], details: { status: "ok" } };
    },
  };
}
