import { companyDirectory, regions, type RegionId } from "./data";

export type MapView = "2d" | "3d";
export type CompanyLocation = {
  companyId: string;
  year: number;
  view: MapView;
  region?: RegionId;
};

export const companiesHash = "#/companies";

export function companyHash({ companyId, year, view, region }: CompanyLocation) {
  const query = new URLSearchParams({ year: String(year), view });
  if (region) query.set("region", region);
  return `${companiesHash}/${encodeURIComponent(companyId)}?${query}`;
}

export function readCompanyRoute(hash: string) {
  const [path, search] = hash.split("?");
  if (!hash || path === companiesHash || path === `${companiesHash}/` || path === "#status" || path === "#poc") {
    return { kind: "search" } as const;
  }
  const company = companyDirectory.get(path.slice(companiesHash.length + 1));
  if (!company) return { kind: "missing" } as const;
  const query = new URLSearchParams(search);
  const year = company.years.find(fiscal => String(fiscal.year) === query.get("year"))?.year ?? company.years.at(-1)!.year;
  const view: MapView = query.get("view") === "3d" ? "3d" : "2d";
  const region = regions.find(item => item.id === query.get("region"))?.id;
  const state: CompanyLocation = { companyId: company.id, year, view, region };
  return { kind: "workbench", company, state } as const;
}
