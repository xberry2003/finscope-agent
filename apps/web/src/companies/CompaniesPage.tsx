import { lazy, Suspense, useEffect } from "react";
import CompanySearch from "./CompanySearch";
import { companiesHash, companyHash, readCompanyRoute } from "./route";
import "./workbench.css";

const Workbench = lazy(() => import("./Workbench"));

export default function CompaniesPage({ hash }: { hash: string }) {
  const route = readCompanyRoute(hash);
  useEffect(() => {
    const canonical = route.kind === "workbench" ? companyHash(route.state) : route.kind === "search" ? companiesHash : hash;
    if (canonical !== hash && location.hash === hash) history.replaceState(history.state, "", canonical);
  }, [hash, route]);

  if (route.kind === "search") return <CompanySearch />;
  if (route.kind === "missing") return <main className="fs-search"><div className="fs-search-form fs-invalid">
    <p>未找到样本企业</p><a href={companiesHash}>返回企业选择</a>
  </div></main>;
  return <Suspense fallback={<main className="fs-workbench" role="status">正在载入企业工作台…</main>}>
    <Workbench key={route.company.id} company={route.company} state={route.state} />
  </Suspense>;
}
