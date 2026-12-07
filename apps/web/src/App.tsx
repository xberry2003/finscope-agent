import { useEffect, useLayoutEffect, useState } from "react";
import CompaniesPage from "./companies/CompaniesPage";
import { companiesHash, readCompanyRoute } from "./companies/route";

type Theme = "light" | "dark";
const themeKey = "finscope.theme";

function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(themeKey);
    if (saved === "light" || saved === "dark") return saved;
  } catch { /* Storage may be unavailable. */ }
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export default function App() {
  const [hash, setHash] = useState(location.hash);
  const [theme, setTheme] = useState(initialTheme);
  useLayoutEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    try { localStorage.setItem(themeKey, next); } catch { /* The current tab still applies the choice. */ }
  }
  const home = readCompanyRoute(hash).kind === "search";
  useEffect(() => {
    const sync = () => setHash(location.hash);
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  const nextTheme = theme === "light" ? "切换到深色模式" : "切换到浅色模式";
  const themeControl = <button type="button" className={`theme-toggle${home ? " theme-toggle-home" : ""}`}
    role="switch" aria-checked={theme === "dark"} aria-label="深色模式" title={nextTheme} onClick={toggleTheme}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19" />
    </svg>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20.9 13.3A9 9 0 0 1 10.7 3.1 9 9 0 1 0 20.9 13.3Z" />
    </svg>
  </button>;

  return <>
    {home && themeControl}
    {!home && <header className="topbar fs-topbar">
      <div className="topbar-inner">
        <a className="fs-brand" href={companiesHash} aria-label="FinScope 经纬智鉴首页">
          <img src={`${import.meta.env.BASE_URL}brand/finscope-nav${theme === "dark" ? "-dark" : ""}.svg`}
            width="211" height="52" alt="" />
        </a>
        <nav className="topnav" aria-label="页面">
          <a href={companiesHash} aria-current="page">企业工作台</a>
        </nav>
        {themeControl}
      </div>
    </header>}
    <CompaniesPage hash={hash} />
  </>;
}
