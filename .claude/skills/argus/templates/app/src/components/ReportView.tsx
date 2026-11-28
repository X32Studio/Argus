import { useEffect, useMemo, useRef, useState } from "react";
import { marked } from "marked";
import { useSearchParams } from "react-router-dom";

import { reportPath, type ReportDoc } from "../lib/records";
import { REFRESH_INTERVAL_MS } from "../lib/refresh";
import { useTopic } from "../state/TopicContext";

type ReportFile = {
  id: ReportDoc;
  label: string;
};

const REPORTS: ReportFile[] = [
  { id: "main", label: "Synthesis Report" },
  { id: "reference_index", label: "Reference Index" },
  { id: "iteration_log", label: "Iteration Log" },
];

marked.setOptions({ gfm: true, breaks: false });

type TocEntry = {
  id: string;
  level: number;
  text: string;
};

const REPORT_STYLES = `
.rv-shell { flex: 1; min-height: 0; display: grid; grid-template-columns: 252px minmax(0, 1fr); background: var(--bg-canvas, #07090d); color: var(--text-primary, #f1f5f9); font-family: var(--font-sans, "Inter", "Instrument Sans", "Noto Sans SC", -apple-system, BlinkMacSystemFont, sans-serif); overflow: hidden; }
.rv-shell *, .rv-shell *::before, .rv-shell *::after { box-sizing: border-box; }
.rv-toc { position: sticky; top: 0; height: 100%; min-height: 0; overflow-y: auto; overflow-x: hidden; border-right: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); background: var(--bg-surface, #0d1117); padding: 20px 16px 36px; display: flex; flex-direction: column; gap: 18px; }
.rv-meta-card { padding: 12px 13px; border-radius: 8px; background: var(--bg-elevated, #131922); border: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); display: flex; flex-direction: column; gap: 6px; }
.rv-meta-kicker { font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 10px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--accent-champagne, #c9b896); }
.rv-meta-slug { font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 11.5px; color: var(--text-primary, #f1f5f9); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rv-meta-stats { font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 10.5px; color: var(--text-muted, #94a3b8); font-variant-numeric: tabular-nums; }
.rv-rail-label { margin: 0 0 8px; font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 10px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-muted, #94a3b8); }
.rv-doc-list { display: flex; flex-direction: column; gap: 4px; }
.rv-doc-btn { width: 100%; text-align: left; padding: 7px 10px; border-radius: 6px; font-size: 12.5px; font-weight: 500; color: var(--text-muted, #94a3b8); border: 1px solid transparent; background: transparent; transition: color 150ms ease, background 150ms ease, border-color 150ms ease; }
.rv-doc-btn:hover { color: var(--text-primary, #f1f5f9); background: rgba(148, 163, 184, 0.06); }
.rv-doc-btn.is-active { color: var(--accent-champagne, #c9b896); background: rgba(201, 184, 150, 0.10); border-color: rgba(201, 184, 150, 0.28); font-weight: 600; }
.rv-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.rv-action-btn { padding: 6px 8px; border-radius: 6px; border: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); background: var(--bg-elevated, #131922); color: var(--text-secondary, #cbd5e1); font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 11px; text-align: center; transition: border-color 150ms ease, color 150ms ease; }
.rv-action-btn:hover { border-color: var(--border-strong, rgba(201, 184, 150, 0.34)); color: var(--accent-champagne, #c9b896); }
.rv-toc-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 2px; }
.rv-toc-link { display: block; width: 100%; text-align: left; padding: 5px 8px; font-size: 12px; line-height: 1.42; color: var(--text-muted, #94a3b8); text-decoration: none; border-left: 2px solid transparent; border-radius: 0 5px 5px 0; overflow-wrap: break-word; transition: color 150ms ease, border-color 150ms ease, background 150ms ease; }
.rv-toc-link:hover { color: var(--text-primary, #f1f5f9); background: rgba(148, 163, 184, 0.06); }
.rv-toc-link.is-active { color: var(--accent-champagne, #c9b896); border-left-color: var(--accent-champagne, #c9b896); background: rgba(201, 184, 150, 0.08); }
.rv-toc-item.lvl-1 .rv-toc-link { color: var(--text-primary, #f1f5f9); font-weight: 600; }
.rv-toc-item.lvl-2 .rv-toc-link { padding-left: 12px; }
.rv-toc-item.lvl-3 .rv-toc-link { padding-left: 22px; font-size: 11.5px; }
.rv-main { min-width: 0; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 40px clamp(24px, 5vw, 64px) 88px; background: var(--bg-canvas, #07090d); }
.rv-shell .rv-article { max-width: 72ch; margin: 0 auto; color: var(--text-secondary, #cbd5e1); font-size: 15.5px; line-height: 1.78; letter-spacing: -0.004em; overflow-wrap: break-word; }
.rv-shell .rv-article h1, .rv-shell .rv-article h2, .rv-shell .rv-article h3, .rv-shell .rv-article h4 { font-family: var(--font-sans, "Inter", "Instrument Sans", "Noto Sans SC", -apple-system, BlinkMacSystemFont, sans-serif); font-weight: 600; letter-spacing: -0.025em; color: var(--text-primary, #f1f5f9); scroll-margin-top: 24px; }
.rv-shell .rv-article h1 { font-size: clamp(24px, 2.5vw, 30px); line-height: 1.22; margin: 0 0 20px; }
.rv-shell .rv-article h2 { font-size: 20px; line-height: 1.3; margin: 42px 0 14px; padding-top: 24px; border-top: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); }
.rv-shell .rv-article h3 { font-size: 16.5px; line-height: 1.35; margin: 28px 0 10px; color: var(--accent-champagne, #c9b896); }
.rv-shell .rv-article p { margin: 0 0 1.15em; }
.rv-shell .rv-article strong { color: var(--text-primary, #f1f5f9); font-weight: 600; }
.rv-shell .rv-article a { color: var(--accent-cyan, #38bdf8); text-decoration: underline; text-decoration-color: rgba(56, 189, 248, 0.35); text-underline-offset: 3px; }
.rv-shell .rv-article a:hover { color: var(--accent-champagne, #c9b896); text-decoration-color: var(--accent-champagne, #c9b896); }
.rv-shell .rv-article p code, .rv-shell .rv-article li code, .rv-shell .rv-article blockquote code, .rv-shell .rv-article td code, .rv-shell .rv-article :not(pre) > code { font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 0.88em; font-weight: 450; line-height: 1.35; background: rgba(201, 184, 150, 0.07); border: 1px solid rgba(201, 184, 150, 0.16); color: #e2d6c1; padding: 0.08em 0.36em; border-radius: 4px; overflow-wrap: anywhere; box-decoration-break: clone; }
.rv-shell .rv-article pre { background: #090c10; border: 1px solid rgba(148, 163, 184, 0.14); border-radius: 8px; padding: 16px 18px; overflow-x: auto; margin: 1.35em 0; max-width: 100%; }
.rv-shell .rv-article pre code { background: transparent; border: 0; padding: 0; font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 13px; line-height: 1.6; color: var(--text-secondary, #cbd5e1); }
.rv-shell .rv-article blockquote { margin: 1.25em 0; padding: 13px 18px; border-left: 2px solid var(--accent-champagne, #c9b896); background: var(--bg-surface, #0d1117); border-radius: 0 8px 8px 0; color: var(--text-secondary, #cbd5e1); }
.rv-shell .rv-article blockquote p:last-child { margin-bottom: 0; }
.rv-shell .rv-article hr { border: 0; border-top: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); margin: 2em 0; }
.rv-shell .rv-article ul, .rv-shell .rv-article ol { margin: 0.7em 0 1.2em; padding-left: 22px; }
.rv-shell .rv-article li { margin-bottom: 0.45em; }
.rv-shell .rv-article li::marker { color: var(--accent-champagne, #c9b896); }
.rv-shell .rv-article table { display: block; width: 100%; max-width: 100%; overflow-x: auto; border-collapse: collapse; margin: 1.4em 0; font-size: 13.5px; line-height: 1.55; }
.rv-shell .rv-article th, .rv-shell .rv-article td { padding: 9px 12px; border: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); text-align: left; vertical-align: top; }
.rv-shell .rv-article th { background: var(--bg-surface, #0d1117); font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 11px; font-weight: 600; color: var(--accent-champagne, #c9b896); }
.rv-shell .rv-article .rv-ref-badge { display: inline; font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 0.78em; line-height: 1.2; color: var(--accent-cyan, #38bdf8); background: rgba(56, 189, 248, 0.08); border: 1px solid rgba(56, 189, 248, 0.22); padding: 0.06em 0.38em; border-radius: 4px; text-decoration: none; margin: 0 2px; vertical-align: baseline; transition: border-color 150ms ease, color 150ms ease, background 150ms ease; }
.rv-shell .rv-article .rv-ref-badge:hover { color: var(--accent-champagne, #c9b896); background: rgba(201, 184, 150, 0.12); border-color: rgba(201, 184, 150, 0.34); }
.rv-status-box { max-width: 60ch; margin: 48px auto; padding: 24px 28px; border-radius: 10px; background: var(--bg-surface, #0d1117); border: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); display: flex; flex-direction: column; gap: 8px; color: var(--text-muted, #94a3b8); }
.rv-status-box strong { color: var(--text-primary, #f1f5f9); }
.rv-status-box code { font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 0.88em; background: rgba(201, 184, 150, 0.07); border: 1px solid rgba(201, 184, 150, 0.16); color: #e2d6c1; padding: 0.08em 0.36em; border-radius: 4px; }
@media (max-width: 1024px) { .rv-shell { grid-template-columns: 1fr; } .rv-toc { display: none; } }
`;

export function ReportView() {
  const { slug } = useTopic();
  const [params, setParams] = useSearchParams();
  const activeFromUrl = (params.get("doc") ?? "main") as ReportDoc;
  const file = REPORTS.find((r) => r.id === activeFromUrl) ?? REPORTS[0];
  const active = file.id;

  const [markdown, setMarkdown] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function fetchOnce(isInitial: boolean) {
      try {
        const res = await fetch(reportPath(slug, active));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        if (cancelled) return;
        setMarkdown(text);
        setError("");
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "unknown error");
        if (isInitial) setMarkdown("");
      } finally {
        if (!cancelled && isInitial) setLoading(false);
      }
    }
    setLoading(true);
    fetchOnce(true);
    const id = window.setInterval(() => fetchOnce(false), REFRESH_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [active, slug]);

  const { html, toc, readMinutes } = useMemo(() => renderMarkdown(markdown, slug), [markdown, slug]);

  useEffect(() => {
    setActiveId(toc[0]?.id ?? "");
  }, [toc]);

  useEffect(() => {
    const container = mainRef.current;
    if (!container || toc.length === 0) return;

    function handleScroll() {
      const root = mainRef.current;
      if (!root) return;
      const rootTop = root.getBoundingClientRect().top;
      let current = toc[0]?.id ?? "";
      for (const item of toc) {
        const el = root.querySelector<HTMLElement>(`#${CSS.escape(item.id)}`);
        if (!el) continue;
        if (el.getBoundingClientRect().top - rootTop <= 88) current = item.id;
      }
      setActiveId(current);
    }

    container.addEventListener("scroll", handleScroll, { passive: true });
    return () => container.removeEventListener("scroll", handleScroll);
  }, [toc]);

  function switchDoc(id: ReportDoc) {
    setParams({ doc: id });
  }

  function jumpToSection(id: string) {
    setActiveId(id);
    const root = mainRef.current;
    const el = root?.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function handleCopy() {
    if (!markdown) return;
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  function handleExport() {
    if (!markdown) return;
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}-${active}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="rv-shell" data-testid="report-view">
      <style>{REPORT_STYLES}</style>

      <aside className="rv-toc" aria-label="Report navigation and contents">
        <div className="rv-meta-card">
          <span className="rv-meta-kicker">Synthesis Dossier</span>
          <span className="rv-meta-slug" title={slug}>{slug}</span>
          <span className="rv-meta-stats">{toc.length} sections · ~{readMinutes} min read</span>
        </div>

        <div>
          <p className="rv-rail-label">Documents</p>
          <div className="rv-doc-list" role="tablist" aria-label="Report documents">
            {REPORTS.map((r) => (
              <button
                key={r.id}
                type="button"
                role="tab"
                aria-selected={r.id === active}
                className={`rv-doc-btn ${r.id === active ? "is-active" : ""}`}
                onClick={() => switchDoc(r.id)}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rv-actions">
          <button type="button" className="rv-action-btn" onClick={handleCopy} disabled={!markdown}>
            {copied ? "Copied" : "Copy MD"}
          </button>
          <button type="button" className="rv-action-btn" onClick={handleExport} disabled={!markdown}>
            Export .md
          </button>
        </div>

        <nav aria-label="Table of contents">
          <p className="rv-rail-label">Contents</p>
          <ol className="rv-toc-list">
            {toc.map((entry) => (
              <li key={entry.id} className={`rv-toc-item lvl-${entry.level}`}>
                <a
                  href={`#${entry.id}`}
                  className={`rv-toc-link ${activeId === entry.id ? "is-active" : ""}`}
                  onClick={(e) => {
                    e.preventDefault();
                    jumpToSection(entry.id);
                  }}
                >
                  {entry.text}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </aside>

      <main className="rv-main" ref={mainRef}>
        {loading && (
          <div className="rv-status-box">
            <strong>Loading synthesis brief…</strong>
            <span>Fetching {reportPath(slug, active)}</span>
          </div>
        )}
        {error && (
          <div className="rv-status-box">
            <strong>Could not load {reportPath(slug, active)}</strong>
            <span>{error}</span>
            <span>Run <code>npm run sync-data</code> in the app directory, then refresh.</span>
          </div>
        )}
        {!loading && !error && (
          <article className="rv-article report-article" dangerouslySetInnerHTML={{ __html: html }} />
        )}
      </main>
    </div>
  );
}

function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9一-龥\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 80) || "section";
}

function normalizeArrowsOutsideFences(raw: string): string {
  const lines = raw.split("\n");
  let inFence = false;
  let fenceChar = "";
  return lines
    .map((line) => {
      const trimmed = line.trimStart();
      if (/^(```|~~~)/.test(trimmed)) {
        const marker = trimmed[0];
        if (!inFence) {
          inFence = true;
          fenceChar = marker;
        } else if (marker === fenceChar) {
          inFence = false;
          fenceChar = "";
        }
        return line;
      }
      if (inFence) return line;
      return line.replace(/<->/g, "↔").replace(/<=>/g, "⇔").replace(/(?<!-)->/g, "→").replace(/=>/g, "⇒");
    })
    .join("\n");
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function decorateCitations(html: string, topicSlug: string): string {
  const parts = html.split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>|<[^>]+>)/g);
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part;
      return part.replace(/\[Ref:\s*([^\]]+)\]/g, (_match, rawPath: string) => {
        const clean = rawPath.trim();
        const fileName = clean.split("/").pop() ?? clean;
        const label = fileName.replace(/\.(json|md)$/i, "");
        const href = `/t/${encodeURIComponent(topicSlug)}`;
        return `<a class="rv-ref-badge" href="${href}" title="${escapeAttr(clean)}">${escapeAttr(label)}</a>`;
      });
    })
    .join("");
}

function renderMarkdown(raw: string, topicSlug: string): { html: string; toc: TocEntry[]; readMinutes: number } {
  if (!raw) return { html: "", toc: [], readMinutes: 1 };

  const normalized = normalizeArrowsOutsideFences(raw);
  const words = normalized.trim().split(/\s+/).filter(Boolean).length;
  const readMinutes = Math.max(1, Math.round(words / 220));

  const toc: TocEntry[] = [];
  const seen = new Map<string, number>();
  const renderer = new marked.Renderer();
  const baseHeading = renderer.heading.bind(renderer);

  renderer.heading = (token) => {
    const text = typeof token === "object" && token !== null && "text" in token ? String((token as { text: string }).text) : String(token);
    const depth = typeof token === "object" && token !== null && "depth" in token ? Number((token as { depth: number }).depth) : 1;
    let id = slugify(text);
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    if (n > 1) id = `${id}-${n}`;
    if (depth <= 3) toc.push({ id, level: depth, text });
    const defaultHtml = baseHeading(token as Parameters<typeof baseHeading>[0]);
    return defaultHtml.replace(/<h(\d)/, `<h$1 id="${id}"`);
  };

  const rawHtml = marked.parse(normalized, { renderer }) as string;
  const html = decorateCitations(rawHtml, topicSlug);
  return { html, toc, readMinutes };
}
