import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { companyDirectory, type Company } from "./data";
import IntroGlobe from "./IntroGlobe";
import { companyHash } from "./route";
import "./company-home.css";

const introKey = "finscope.home-intro.seen";
const introDuration = 4000;

function hasSeenIntro() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
  try { return sessionStorage.getItem(introKey) === "1"; }
  catch { return false; }
}

type Material = { key: string; name: string };

export default function CompanySearch() {
  const [showForm, setShowForm] = useState(hasSeenIntro);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const [chosen, setChosen] = useState<Company>();
  const [expanded, setExpanded] = useState(false);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const name = query.trim();
  const matches = companyDirectory.search(query);
  const selected = chosen ?? (name && matches.length === 1 ? matches[0] : undefined);
  const showCandidates = !chosen && matches.length > 0 && (expanded || !name);

  const reveal = useCallback(() => {
    setShowForm(true);
    try { sessionStorage.setItem(introKey, "1"); } catch { /* Storage may be unavailable. */ }
  }, []);

  useEffect(() => {
    if (showForm) return;
    const timer = window.setTimeout(reveal, introDuration);
    return () => window.clearTimeout(timer);
  }, [showForm, reveal]);

  function enter(company?: Company) {
    if (!name) return;
    if (company) {
      location.hash = companyHash({ companyId: company.id, year: company.years.at(-1)!.year, view: "3d" });
      return;
    }
    setExpanded(true);
    input.current?.focus();
  }

  function choose(company: Company) {
    setChosen(company);
    setQuery(company.name);
    setActive(-1);
    setExpanded(false);
    input.current?.focus();
  }

  function addMaterials(files: FileList | null) {
    if (!files?.length) return;
    const incoming = Array.from(files, file => ({
      key: JSON.stringify([file.name, file.size, file.lastModified]),
      name: file.name,
    }));
    setMaterials(previous => [...new Map([...previous, ...incoming].map(file => [file.key, file])).values()]);
  }

  return <main className="fs-search fs-home">
    <div className="fs-home-stage">
      <IntroGlobe />
      <div className="fs-home-heading"><h1>FinScope</h1></div>
      {!showForm
        ? <button type="button" className="fs-home-skip" onClick={() => {
          reveal();
          requestAnimationFrame(() => input.current?.focus());
        }}>跳过动画</button>
        : <div className="fs-home-controls">
          <div className="fs-home-intro">
            <p>查看企业全球市场分布与收入依赖度</p>
            <p>搜索企业名称或证券代码，按地区与财年浏览披露数据。</p>
          </div>
          <form className="fs-search-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            enter(selected);
          }}>
            <div className="fs-search-head">
              <label htmlFor="fs-company-input">企业名称或证券代码</label>
            </div>
            <div className="fs-search-row">
              <input id="fs-company-input" ref={input} role="combobox" autoComplete="off" spellCheck={false}
                aria-autocomplete="list" aria-expanded={showCandidates}
                aria-controls={showCandidates ? "fs-company-options" : undefined}
                aria-activedescendant={showCandidates && matches[active] ? `fs-option-${matches[active].id}` : undefined}
                placeholder="输入企业名称或代码" value={query}
                onFocus={() => { if (!chosen) setExpanded(true); }}
                onChange={event => { setQuery(event.currentTarget.value); setChosen(undefined); setActive(-1); setExpanded(true); }}
                onKeyDown={event => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                  if (event.key === "Enter" && active >= 0 && showCandidates && matches[active]) {
                    event.preventDefault();
                    if (name) enter(matches[active]);
                    else choose(matches[active]);
                    return;
                  }
                  if (event.key === "Escape") { setExpanded(false); setActive(-1); }
                  if ((event.key === "ArrowDown" || event.key === "ArrowUp") && matches.length && !chosen) {
                    event.preventDefault();
                    setExpanded(true);
                    const down = event.key === "ArrowDown";
                    setActive(index => index < 0 ? (down ? 0 : matches.length - 1) : (index + (down ? 1 : matches.length - 1)) % matches.length);
                  }
                }} />
              <button type="submit" className="fs-primary" disabled={!name}>查看企业 <span aria-hidden="true">↗</span></button>
            </div>
            {(!matches.length || showCandidates) && <div className="fs-search-results">
              {!matches.length ? <p role="status">未找到样本企业</p> : <>
                <p>{name ? "匹配企业" : "样本企业"}</p>
                <ul id="fs-company-options" role="listbox" aria-label="匹配企业">
                  {matches.map((company, index) => <li key={company.id} role="presentation">
                    <button type="button" role="option" id={`fs-option-${company.id}`}
                      aria-selected={active === index} onClick={() => choose(company)}>
                      <strong>{company.name}</strong><span>{company.ticker}</span>
                    </button>
                  </li>)}
                </ul>
              </>}
            </div>}
            {name && <section className="fs-home-materials" aria-label="补充材料">
              <div className={`fs-material-drop${dragging ? " dragging" : ""}`}
                onDragOver={event => { event.preventDefault(); setDragging(true); }}
                onDragLeave={event => {
                  if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
                }}
                onDrop={event => { event.preventDefault(); setDragging(false); addMaterials(event.dataTransfer.files); }}>
                <div><h2>补充材料 <small>选填</small></h2><p>拖入文件，或从本机选择。文件仅在本页列出。</p></div>
                <div className="fs-file-picker">
                  <input id="fs-material-files" type="file" multiple onChange={event => {
                    addMaterials(event.currentTarget.files);
                    event.currentTarget.value = "";
                  }} />
                  <label htmlFor="fs-material-files">选择文件</label>
                </div>
              </div>
              {materials.length > 0 && <ul className="fs-material-list">
                {materials.map(file => <li key={file.key}><span title={file.name}>{file.name}</span>
                  <button type="button" aria-label={`移除 ${file.name}`}
                    onClick={() => setMaterials(previous => previous.filter(item => item.key !== file.key))}>移除</button>
                </li>)}
              </ul>}
            </section>}
          </form>
        </div>}
    </div>
  </main>;
}
