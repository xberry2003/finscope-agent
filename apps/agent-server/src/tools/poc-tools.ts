import type { AgentTool } from "@earendil-works/pi-agent-core";
import { Type, type TSchema } from "@earendil-works/pi-ai";

const market = { market_code: Type.String({ pattern: "^[A-Z]{2}$" }), fiscal_year: Type.Integer({ minimum: 1900, maximum: 2100 }) };
const definitions = {
  query_test_companies: {
    path: "/internal/poc/rank-companies", label: "测试企业排名",
    description: "Rank fictional companies for a two-letter country code and year. revenue_ratio sorts by local revenue as a percentage of total revenue. revenue_amount sorts by local revenue. Returns company IDs.",
    schema: Type.Object({ ...market, sort_by: Type.Union([Type.Literal("revenue_ratio"), Type.Literal("revenue_amount")]), top_k: Type.Integer({ minimum: 1, maximum: 10 }) }, { additionalProperties: false }),
  },
  get_test_company_details: {
    path: "/internal/poc/company-details", label: "测试企业详情",
    description: "Look up fictional company details, financial figures and placeholder evidence, using a known MOCK company ID, two-letter market and year.",
    schema: Type.Object({ ...market, company_id: Type.String({ pattern: "^MOCK-[0-9]{3}$" }) }, { additionalProperties: false }),
  },
} satisfies Record<string, { path: string; label: string; description: string; schema: TSchema }>;

const warning = "当前为虚构测试数据，不代表真实上市公司信息";
const knownErrors = new Set(["INVALID_PARAMETERS", "QUERY_TIMEOUT", "QUERY_LIMIT", "DATABASE_ERROR", "INTERNAL_ERROR"]);
const localError = (code: string) => ({ status: "error" as const, data_mode: "mock" as const, data: [], evidence: [], warnings: [warning], code });

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function match(value: unknown, pattern: RegExp): value is string {
  return typeof value === "string" && pattern.test(value);
}

function integer(value: unknown, minimum: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;
}

export function publicToolArgs(tool: string, args: unknown) {
  if (!record(args) || !match(args.market_code, /^[A-Z]{2}$/) ||
      !integer(args.fiscal_year, 1900) || args.fiscal_year > 2100) return {};
  const selection = { market_code: args.market_code, fiscal_year: args.fiscal_year };
  if (tool === "get_test_company_details" && match(args.company_id, /^MOCK-\d{3}$/)) return { ...selection, company_id: args.company_id };
  if (tool === "query_test_companies" && (args.sort_by === "revenue_ratio" || args.sort_by === "revenue_amount") &&
      integer(args.top_k, 1) && args.top_k <= 10) return { ...selection, sort_by: args.sort_by, top_k: args.top_k };
  return {};
}

function projectRow(value: unknown) {
  if (!record(value)) return;
  const { company_id, company_name, market_code, fiscal_year, regional_revenue, total_revenue, revenue_ratio, currency, unit, evidence_id } = value;
  if (!match(company_id, /^MOCK-\d{3}$/) || !match(company_name, /^测试企业.{1,30}$/u) ||
      !match(market_code, /^[A-Z]{2}$/) || !integer(fiscal_year, 1900) || fiscal_year > 2100 ||
      !integer(regional_revenue, 0) || !integer(total_revenue, 0) ||
      !(revenue_ratio === null || match(revenue_ratio, /^\d{1,20}\.\d{2}$/)) ||
      currency !== "CNY" || unit !== "元" || !match(evidence_id, /^MOCK-E-[\w-]{1,60}$/)) return;
  return { company_id, company_name, market_code, fiscal_year, regional_revenue, total_revenue, revenue_ratio, currency, unit, evidence_id };
}

function projectEvidence(value: unknown) {
  if (!record(value)) return;
  const { evidence_id, source_document, pdf_page, placeholder } = value;
  if (!match(evidence_id, /^MOCK-E-[\w-]{1,60}$/) || !match(source_document, /^虚构证据占位 \d{4}$/) ||
      !integer(pdf_page, 1) || placeholder !== true) return;
  return { evidence_id, source_document, pdf_page, placeholder };
}

async function callTool(origin: string, path: string, timeoutMs: number, args: unknown, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetch(new URL(path, origin), {
      method: "POST", redirect: "error",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(args),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" || !response.body) {
      await response.body?.cancel();
      return localError("INVALID_RESPONSE");
    }
    let size = 0;
    let json = "";
    const decoder = new TextDecoder();
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > 16_384) return localError("RESPONSE_TOO_LARGE");
      json += decoder.decode(chunk, { stream: true });
    }
    const value: unknown = JSON.parse(json + decoder.decode());
    if (!record(value) || value.data_mode !== "mock") return localError("INVALID_RESPONSE");
    if (value.status === "error" && !response.ok && typeof value.code === "string" && knownErrors.has(value.code)) {
      return localError(value.code);
    }
    if (!response.ok || (value.status !== "ok" && value.status !== "no_data") ||
        !Array.isArray(value.data) || !Array.isArray(value.evidence) ||
        value.data.length > (path.endsWith("company-details") ? 1 : 10) ||
        value.evidence.length !== value.data.length || (value.status === "ok") !== (value.data.length > 0)) return localError("INVALID_RESPONSE");
    const data = value.data.map(projectRow);
    const evidence = value.evidence.map(projectEvidence);
    if (!record(args) || data.some((row, i) => !row || row.market_code !== args.market_code || row.fiscal_year !== args.fiscal_year ||
        (args.company_id !== undefined && row.company_id !== args.company_id) || row.evidence_id !== evidence[i]?.evidence_id)) {
      return localError("INVALID_RESPONSE");
    }
    return { status: value.status, data_mode: "mock" as const, data, evidence, warnings: [warning] };
  } catch (error) {
    return localError(signal?.aborted ? "CANCELLED" : timeout.aborted ? "UPSTREAM_TIMEOUT" :
      error instanceof SyntaxError ? "INVALID_RESPONSE" : "UPSTREAM_UNAVAILABLE");
  }
}

export function createPocTools(origin: string, timeoutMs: number): AgentTool[] {
  return Object.entries(definitions).map(([name, definition]) => ({
    name, label: definition.label, description: definition.description, parameters: definition.schema,
    async execute(_id, args, signal) {
      const result = await callTool(origin, definition.path, timeoutMs, args, signal);
      const summary = result.status === "ok" && name === "query_test_companies"
        ? { status: result.status, data_mode: result.data_mode, data: result.data } : result;
      return { content: [{ type: "text", text: JSON.stringify(summary) }], details: result, isError: result.status === "error" };
    },
  }));
}
