import { Fragment, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { decisionBoardPath } from "../lib/records";
import { REFRESH_INTERVAL_MS } from "../lib/refresh";
import { useTopic } from "../state/TopicContext";

export type DecisionOption = {
  id: string;
  name: string;
  probability: number;
  status: string;
  summary?: string;
  pros?: string[];
  cons?: string[];
  flip_triggers?: string[];
  evidence_refs?: string[];
};

export type DecisionClaim = {
  id: string;
  option_ids?: string[];
  text: string;
  verdict: string;
  confidence: number;
  conflict?: boolean;
  supporting_refs?: string[];
  refuting_refs?: string[];
  reason?: string;
};

export type NextProbe = {
  claim_id: string;
  priority: string;
  reason: string;
  probe: string;
};

export type DecisionBoardData = {
  schema?: string;
  slug?: string;
  archetype?: string;
  engine_mode?: string;
  updated_at?: string;
  question: string;
  overall_status: string;
  pass_floor?: number;
  jev_telemetry?: {
    model?: string;
    route_drop_below?: number;
    candidates_screened: number;
    candidates_kept: number;
    candidates_dropped: number;
    ambiguous_preserved: number;
    estimated_llm_tokens_saved: number;
  };
  options: DecisionOption[];
  claims: DecisionClaim[];
  next_probes?: NextProbe[];
};

type Tone = "emerald" | "cyan" | "amber" | "crimson" | "champagne" | "neutral";

type FunnelStageData = {
  key: string;
  tone: "champagne" | "amber" | "cyan" | "emerald";
  kicker: string;
  title: string;
  metric: string;
  unit: string;
  detail: string;
  barPct: number;
  barColor: string;
};

function normalizeArrows(value: string): string {
  return value.replace(/<->/g, "↔").replace(/<=>/g, "⇔").replace(/(?<!-)->/g, "→").replace(/=>/g, "⇒");
}

function formatWorkRef(ref: string): string {
  return ref.replace(/^work:/, "");
}

function formatTimestamp(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().replace("T", " ").slice(0, 16)} UTC`;
}

function clampPct(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value * 100))) : 0;
}

function statusTone(status: string): Tone {
  const s = status.toLowerCase();
  if (s === "leading" || s === "supported" || s === "ready_to_decide") return "emerald";
  if (s === "viable" || s === "active") return "cyan";
  if (s === "contested" || s === "unknown" || s === "exploration_needed") return "amber";
  if (s === "weak" || s === "refuted" || s === "rejected") return "crimson";
  return "neutral";
}

function toneColor(tone: Tone): string {
  if (tone === "emerald") return "var(--accent-emerald, #34d399)";
  if (tone === "cyan") return "var(--accent-cyan, #38bdf8)";
  if (tone === "amber") return "var(--accent-amber, #f59e0b)";
  if (tone === "champagne") return "var(--accent-champagne, #c9b896)";
  return "var(--accent-crimson, #f87171)";
}

const BOARD_STYLES = [
  `.db-shell { max-width: 1180px; margin: 0 auto; padding: 28px 28px 72px; color: var(--text-primary, #f1f5f9); font-family: var(--font-sans, "Inter", "Instrument Sans", "Noto Sans SC", -apple-system, BlinkMacSystemFont, sans-serif); } .db-shell *, .db-shell *::before, .db-shell *::after { box-sizing: border-box; }`,
  `.db-state-card { background: var(--bg-surface, #0d1117); border: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); border-radius: 10px; padding: 28px 32px; color: var(--text-secondary, #cbd5e1); } .db-state-card h2 { margin: 0 0 10px; font-size: 18px; font-weight: 600; color: var(--text-primary, #f1f5f9); } .db-state-card p { margin: 0; font-size: 14px; line-height: 1.65; color: var(--text-muted, #94a3b8); } .db-state-card code { font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 0.88em; background: rgba(201, 184, 150, 0.08); border: 1px solid rgba(201, 184, 150, 0.18); color: #e2d6c1; padding: 0.08em 0.36em; border-radius: 4px; }`,
  `.db-masthead { padding-bottom: 22px; margin-bottom: 24px; border-bottom: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); } .db-meta-row, .db-conflict-top { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; } .db-meta-row { margin-bottom: 14px; }`,
  `.db-badges, .db-chip-row, .db-probe-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; } .db-chip-row { gap: 6px; } .db-timestamp, .db-stage-unit { font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 11px; color: var(--text-muted, #94a3b8); font-variant-numeric: tabular-nums; }`,
  `.db-pill { display: inline-flex; align-items: center; gap: 5px; font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 10.5px; font-weight: 600; letter-spacing: 0.04em; padding: 3px 9px; border-radius: 999px; border: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); background: var(--bg-elevated, #131922); color: var(--text-secondary, #cbd5e1); font-variant-numeric: tabular-nums; white-space: nowrap; }`,
  `.db-pill.is-champagne { color: var(--accent-champagne, #c9b896); background: rgba(201, 184, 150, 0.10); border-color: rgba(201, 184, 150, 0.28); } .db-pill.is-cyan { color: var(--accent-cyan, #38bdf8); background: rgba(56, 189, 248, 0.10); border-color: rgba(56, 189, 248, 0.28); } .db-pill.is-emerald { color: var(--accent-emerald, #34d399); background: rgba(52, 211, 153, 0.10); border-color: rgba(52, 211, 153, 0.28); }`,
  `.db-pill.is-amber { color: var(--accent-amber, #f59e0b); background: rgba(245, 158, 11, 0.10); border-color: rgba(245, 158, 11, 0.30); } .db-pill.is-crimson { color: var(--accent-crimson, #f87171); background: rgba(248, 113, 113, 0.10); border-color: rgba(248, 113, 113, 0.32); }`,
  `.db-question { margin: 0; font-size: clamp(21px, 2.3vw, 27px); font-weight: 600; letter-spacing: -0.025em; line-height: 1.28; color: var(--text-primary, #f1f5f9); } .db-section { margin-bottom: 32px; } .db-section-head { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }`,
  `.db-section-title { margin: 0; font-size: 13px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--accent-champagne, #c9b896); font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); } .db-section-sub { font-size: 12px; color: var(--text-muted, #94a3b8); }`,
  `.db-funnel-panel { background: var(--bg-surface, #0d1117); border: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); border-radius: 10px; padding: 18px; } .db-funnel-grid { display: grid; grid-template-columns: minmax(0, 1fr) 22px minmax(0, 1fr) 22px minmax(0, 1fr) 22px minmax(0, 1fr); align-items: stretch; gap: 8px; }`,
  `.db-funnel-arrow { display: flex; align-items: center; justify-content: center; color: var(--text-muted, #94a3b8); font-size: 16px; font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); user-select: none; }`,
  `.db-stage { background: var(--bg-elevated, #131922); border: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); border-radius: 8px; padding: 14px 15px; display: flex; flex-direction: column; gap: 8px; min-width: 0; } .db-stage.is-amber { border-top: 2px solid var(--accent-amber, #f59e0b); } .db-stage.is-cyan { border-top: 2px solid var(--accent-cyan, #38bdf8); } .db-stage.is-emerald { border-top: 2px solid var(--accent-emerald, #34d399); } .db-stage.is-champagne { border-top: 2px solid var(--accent-champagne, #c9b896); }`,
  `.db-stage-kicker { font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 10px; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; color: var(--text-muted, #94a3b8); } .db-stage-title { margin: 0; font-size: 13px; font-weight: 600; line-height: 1.3; color: var(--text-primary, #f1f5f9); }`,
  `.db-stage-metric { display: flex; align-items: baseline; gap: 7px; font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-variant-numeric: tabular-nums; } .db-stage-metric strong { font-size: 22px; font-weight: 600; letter-spacing: -0.02em; color: var(--text-primary, #f1f5f9); } .db-stage.is-amber .db-stage-metric strong { color: var(--accent-amber, #f59e0b); } .db-stage.is-cyan .db-stage-metric strong { color: var(--accent-cyan, #38bdf8); } .db-stage.is-emerald .db-stage-metric strong { color: var(--accent-emerald, #34d399); }`,
  `.db-stage-detail { margin: 0; font-size: 12px; line-height: 1.48; color: var(--text-secondary, #cbd5e1); } .db-stage-bar { height: 4px; border-radius: 999px; background: rgba(148, 163, 184, 0.14); overflow: hidden; margin-top: auto; } .db-stage-bar-fill, .db-prob-fill { height: 100%; border-radius: 999px; transition: width 180ms ease; }`,
  `.db-radar-grid, .db-options-grid, .db-claims-ledger { display: grid; gap: 12px; } .db-options-grid { gap: 14px; } .db-radar-empty { background: var(--bg-surface, #0d1117); border: 1px solid rgba(52, 211, 153, 0.24); border-radius: 10px; padding: 16px 20px; display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 13.5px; color: var(--text-secondary, #cbd5e1); }`,
  `.db-conflict-card { background: var(--bg-surface, #0d1117); border: 1px solid rgba(248, 113, 113, 0.28); border-radius: 10px; padding: 18px 20px; display: flex; flex-direction: column; gap: 12px; } .db-conflict-id { font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 11.5px; font-weight: 600; color: var(--accent-champagne, #c9b896); background: rgba(201, 184, 150, 0.08); border: 1px solid rgba(201, 184, 150, 0.20); padding: 2px 8px; border-radius: 4px; }`,
  `.db-conflict-text { margin: 0; font-size: 14.5px; font-weight: 500; line-height: 1.5; color: var(--text-primary, #f1f5f9); } .db-conflict-reason, .db-dossier-summary { margin: 0; font-size: 13.5px; line-height: 1.58; color: var(--text-secondary, #cbd5e1); } .db-evidence-split, .db-tradeoffs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }`,
  `.db-evidence-box, .db-tradeoff-col { background: var(--bg-elevated, #131922); border: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); border-radius: 8px; padding: 11px 13px; } .db-evidence-box { display: flex; flex-direction: column; gap: 7px; } .db-evidence-head { display: flex; align-items: center; justify-content: space-between; font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; }`,
  `.db-evidence-head.is-support, .db-tradeoff-label.is-pro { color: var(--accent-emerald, #34d399); } .db-evidence-head.is-refute, .db-tradeoff-label.is-con { color: var(--accent-crimson, #f87171); } .db-work-chip { display: inline-flex; align-items: center; font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 11px; color: var(--text-secondary, #cbd5e1); background: rgba(56, 189, 248, 0.08); border: 1px solid rgba(56, 189, 248, 0.22); padding: 2px 8px; border-radius: 4px; text-decoration: none; transition: border-color 160ms ease, color 160ms ease, background 160ms ease; }`,
  `.db-work-chip:hover { color: var(--text-primary, #f1f5f9); border-color: var(--accent-cyan, #38bdf8); background: rgba(56, 189, 248, 0.15); } .db-work-chip.is-refute { background: rgba(248, 113, 113, 0.08); border-color: rgba(248, 113, 113, 0.24); }`,
  `.db-probe-box { background: rgba(245, 158, 11, 0.06); border: 1px solid rgba(245, 158, 11, 0.26); border-radius: 8px; padding: 12px 14px; display: flex; flex-direction: column; gap: 6px; } .db-probe-prompt { margin: 0; font-size: 13.5px; font-weight: 500; line-height: 1.48; color: var(--text-primary, #f1f5f9); } .db-probe-why { margin: 0; font-size: 12.5px; line-height: 1.48; color: var(--text-muted, #94a3b8); }`,
  `.db-dossier { background: var(--bg-surface, #0d1117); border: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); border-radius: 10px; padding: 20px 22px; display: flex; flex-direction: column; gap: 14px; transition: border-color 160ms ease; } .db-dossier:hover { border-color: var(--border-strong, rgba(201, 184, 150, 0.34)); } .db-dossier.is-leading { border-top: 2px solid var(--accent-emerald, #34d399); }`,
  `.db-dossier-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; } .db-dossier-title-wrap { display: flex; align-items: baseline; gap: 10px; min-width: 0; flex: 1; } .db-rank { font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 12px; font-weight: 600; color: var(--accent-champagne, #c9b896); font-variant-numeric: tabular-nums; flex-shrink: 0; }`,
  `.db-dossier-title { margin: 0; font-size: 16.5px; font-weight: 600; letter-spacing: -0.015em; line-height: 1.32; color: var(--text-primary, #f1f5f9); } .db-prob-wrap { display: flex; align-items: center; gap: 10px; flex-shrink: 0; } .db-prob-num { font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--text-primary, #f1f5f9); }`,
  `.db-prob-track { height: 6px; border-radius: 999px; background: var(--bg-elevated, #131922); border: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); overflow: hidden; } .db-tradeoff-label { display: block; font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 10.5px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; margin-bottom: 7px; } .db-tradeoff-col ul { margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; line-height: 1.5; color: var(--text-secondary, #cbd5e1); }`,
  `.db-flip-box { background: rgba(201, 184, 150, 0.06); border: 1px solid rgba(201, 184, 150, 0.28); border-radius: 8px; padding: 13px 15px; } .db-flip-header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding-bottom: 8px; margin-bottom: 8px; border-bottom: 1px solid rgba(201, 184, 150, 0.16); }`,
  `.db-flip-kicker { font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace); font-size: 10.5px; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; color: var(--accent-champagne, #c9b896); } .db-flip-question { font-size: 12px; font-style: italic; color: var(--accent-amber, #f59e0b); } .db-flip-list { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; font-size: 13px; line-height: 1.55; color: var(--text-primary, #f1f5f9); }`,
  `.db-claim-item { background: var(--bg-surface, #0d1117); border: 1px solid var(--border-hairline, rgba(148, 163, 184, 0.12)); border-radius: 8px; padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; }`,
  `@media (max-width: 1060px) { .db-funnel-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .db-funnel-arrow { display: none; } } @media (max-width: 720px) { .db-shell { padding: 20px 16px 56px; } .db-funnel-grid, .db-evidence-split, .db-tradeoffs { grid-template-columns: 1fr; } }`,
].join("\n");

function WorkChips({ refs, slug, refute, prefix }: { refs: string[]; slug: string; refute?: boolean; prefix?: string }) {
  if (refs.length === 0) return <span className="db-stage-unit">—</span>;
  return (
    <>
      {refs.map((ref) => (
        <Link key={`${prefix ?? ""}${ref}`} to={`/t/${slug}`} className={`db-work-chip ${refute ? "is-refute" : ""}`}>
          {prefix ? `${prefix} ` : ""}{formatWorkRef(ref)}
        </Link>
      ))}
    </>
  );
}

export function DecisionBoard() {
  const { slug } = useTopic();
  const [board, setBoard] = useState<DecisionBoardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function fetchOnce(isInitial: boolean) {
      try {
        const res = await fetch(decisionBoardPath(slug));
        if (res.status === 404) {
          if (!cancelled) { setBoard(null); setError(""); }
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = (await res.json()) as DecisionBoardData;
        if (!cancelled) { setBoard(payload); setError(""); }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "unknown error");
      } finally {
        if (!cancelled && isInitial) setLoading(false);
      }
    }
    setLoading(true);
    fetchOnce(true);
    const id = window.setInterval(() => fetchOnce(false), REFRESH_INTERVAL_MS);
    return () => { cancelled = true; window.clearInterval(id); };
  }, [slug]);

  const derived = useMemo(() => {
    if (!board) return null;
    const options = [...(board.options ?? [])].sort((a, b) => (b.probability ?? 0) - (a.probability ?? 0));
    const claims = board.claims ?? [];
    const probes = board.next_probes ?? [];
    const probeByClaim = new Map<string, NextProbe>(probes.map((p) => [p.claim_id, p]));
    const contestedClaims = claims.filter(
      (c) => c.conflict || c.verdict.toLowerCase() === "contested" || (c.refuting_refs?.length ?? 0) > 0,
    );
    const contestedIds = new Set(contestedClaims.map((c) => c.id));
    const verifiedClaims = claims.filter((c) => !contestedIds.has(c.id));
    const unmatchedProbes = probes.filter((p) => !contestedIds.has(p.claim_id));
    const supportedCount = claims.filter((c) => c.verdict.toLowerCase() === "supported").length;
    const otherCount = claims.filter((c) => ["refuted", "unknown"].includes(c.verdict.toLowerCase())).length;

    const allRefs = new Set<string>();
    options.forEach((o) => (o.evidence_refs ?? []).forEach((r) => allRefs.add(r)));
    claims.forEach((c) => {
      (c.supporting_refs ?? []).forEach((r) => allRefs.add(r));
      (c.refuting_refs ?? []).forEach((r) => allRefs.add(r));
    });

    const t = board.jev_telemetry;
    const screened = t?.candidates_screened ?? claims.length;
    const dropped = t?.candidates_dropped ?? 0;
    const kept = t?.candidates_kept ?? Math.max(0, screened - dropped);
    const ambiguous = t?.ambiguous_preserved ?? contestedClaims.length;
    const savedTokens = t?.estimated_llm_tokens_saved ?? 0;
    const dropFloor = t?.route_drop_below ?? 0.35;
    const passFloor = board.pass_floor ?? 0.7;
    const keptPct = screened > 0 ? Math.round((kept / screened) * 100) : 0;
    const ambiguousPct = kept > 0 ? Math.min(100, Math.round((ambiguous / kept) * 100)) : 0;
    const reductionPct = screened > 0 ? Math.round((dropped / screened) * 100) : 0;
    const supportedPct = claims.length > 0 ? Math.round((supportedCount / claims.length) * 100) : 0;

    const stages: FunnelStageData[] = [
      { key: "l1", tone: "champagne", kicker: "Layer 1 · Fast Relevance Routing", title: "noul · 0 output tokens", metric: screened.toLocaleString(), unit: "screened", detail: `${dropped.toLocaleString()} noise dropped (< ${dropFloor.toFixed(2)}) · ${kept.toLocaleString()} routed forward`, barPct: Math.max(6, keptPct), barColor: toneColor("champagne") },
      { key: "weak", tone: "amber", kicker: "Weak-Signal Preservation Band", title: `${dropFloor.toFixed(2)}–${passFloor.toFixed(2)} Ambiguity Corridor`, metric: ambiguous.toLocaleString(), unit: "preserved", detail: "Ambiguous primary hits & minority dissent explicitly protected from premature pruning", barPct: Math.max(8, ambiguousPct), barColor: toneColor("amber") },
      { key: "l2", tone: "cyan", kicker: "Layer 2 · Calibrated Adjudication", title: `choice · ≥ ${passFloor.toFixed(2)}`, metric: String(claims.length), unit: "claims", detail: `${supportedCount} supported · ${contestedClaims.length} contested · ${otherCount} refuted / open`, barPct: Math.max(6, supportedPct), barColor: toneColor("cyan") },
      { key: "eff", tone: "emerald", kicker: "Compute & Attention Efficiency", title: "Heavy-LLM Budget Saved", metric: `${reductionPct}%`, unit: "pruned", detail: `${savedTokens.toLocaleString()} est. tokens saved · ${allRefs.size} provenance works`, barPct: Math.max(8, reductionPct), barColor: toneColor("emerald") },
    ];

    return { options, claims, contestedClaims, verifiedClaims, probeByClaim, unmatchedProbes, passFloor, stages, modelLabel: t?.model ? normalizeArrows(t.model) : "JEV Two-Layer Router" };
  }, [board]);

  if (loading || error || !board || !derived) {
    return (
      <div className="db-shell">
        <style>{BOARD_STYLES}</style>
        <div className="db-state-card">
          {loading && <p>Loading decision intelligence board…</p>}
          {!loading && error && (
            <>
              <h2>Could not load decision_board.json</h2>
              <p>{normalizeArrows(error)}</p>
            </>
          )}
          {!loading && !error && (
            <>
              <h2>No Decision Board Configured</h2>
              <p>
                This topic runs in knowledge-tree mode. Add <code>topics/{slug}/decisions/decision_board.json</code> or
                initialize with <code>archetype: decision</code> and <code>engine_mode: jev-hybrid</code> to activate
                Multi-Layer JEV routing telemetry, Conflict Radar, and Flip Triggers.
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="db-shell" data-testid="decision-board">
      <style>{BOARD_STYLES}</style>

      <section className="db-masthead" aria-label="Decision framing">
        <div className="db-meta-row">
          <div className="db-badges">
            <span className="db-pill is-cyan">{(board.archetype ?? "decision").toUpperCase()}</span>
            <span className="db-pill is-champagne">ENGINE · {(board.engine_mode ?? "jev-hybrid").toUpperCase()}</span>
            <span className={`db-pill is-${statusTone(board.overall_status)}`}>
              {normalizeArrows(board.overall_status.replace(/_/g, " ").toUpperCase())}
            </span>
            <span className="db-pill">PASS FLOOR ≥ {Math.round(derived.passFloor * 100)}%</span>
          </div>
          {board.updated_at && <span className="db-timestamp">Updated {formatTimestamp(board.updated_at)}</span>}
        </div>
        <h1 className="db-question">{normalizeArrows(board.question)}</h1>
      </section>

      <section className="db-section" aria-label="Multi-Layer JEV Intelligent Retrieval Funnel" data-testid="jev-funnel">
        <div className="db-section-head">
          <h2 className="db-section-title">Multi-Layer JEV Intelligent Retrieval Funnel</h2>
          <span className="db-section-sub">{derived.modelLabel}</span>
        </div>
        <div className="db-funnel-panel">
          <div className="db-funnel-grid">
            {derived.stages.map((st, idx) => (
              <Fragment key={st.key}>
                {idx > 0 && <div className="db-funnel-arrow" aria-hidden="true">→</div>}
                <div className={`db-stage is-${st.tone}`}>
                  <span className="db-stage-kicker">{st.kicker}</span>
                  <h3 className="db-stage-title">{st.title}</h3>
                  <div className="db-stage-metric"><strong>{st.metric}</strong><span className="db-stage-unit">{st.unit}</span></div>
                  <p className="db-stage-detail">{st.detail}</p>
                  <div className="db-stage-bar" aria-hidden="true">
                    <div className="db-stage-bar-fill" style={{ width: `${st.barPct}%`, background: st.barColor }} />
                  </div>
                </div>
              </Fragment>
            ))}
          </div>
        </div>
      </section>

      <section className="db-section" aria-label="Conflict Radar" data-testid="conflict-radar">
        <div className="db-section-head">
          <h2 className="db-section-title">Conflict Radar &amp; Disambiguation Probes</h2>
          <span className="db-section-sub">
            {derived.contestedClaims.length} active contested {derived.contestedClaims.length === 1 ? "signal" : "signals"}
          </span>
        </div>
        {derived.contestedClaims.length === 0 ? (
          <div className="db-radar-empty">
            <span>No active contested conflicts detected across adjudicated claims.</span>
            <span className="db-pill is-emerald">CONFLICT FREE</span>
          </div>
        ) : (
          <div className="db-radar-grid">
            {derived.contestedClaims.map((cl) => {
              const probe = derived.probeByClaim.get(cl.id);
              const supportRefs = cl.supporting_refs ?? [];
              const refuteRefs = cl.refuting_refs ?? [];
              return (
                <article key={cl.id} className="db-conflict-card">
                  <div className="db-conflict-top">
                    <div className="db-badges">
                      <span className="db-conflict-id">{cl.id}</span>
                      <span className="db-pill is-crimson">CONTESTED · {clampPct(cl.confidence)}%</span>
                      <span className="db-pill is-emerald">{supportRefs.length} SUPPORT</span>
                      <span className="db-pill is-crimson">{refuteRefs.length} REFUTE</span>
                    </div>
                    {probe && <span className="db-pill is-amber">PROBE · {probe.priority.toUpperCase()}</span>}
                  </div>
                  <p className="db-conflict-text">{normalizeArrows(cl.text)}</p>
                  {cl.reason && <p className="db-conflict-reason">{normalizeArrows(cl.reason)}</p>}
                  <div className="db-evidence-split">
                    <div className="db-evidence-box">
                      <div className="db-evidence-head is-support"><span>Supporting Evidence</span><span>{supportRefs.length}</span></div>
                      <div className="db-chip-row"><WorkChips refs={supportRefs} slug={slug} /></div>
                    </div>
                    <div className="db-evidence-box">
                      <div className="db-evidence-head is-refute"><span>Refuting Evidence</span><span>{refuteRefs.length}</span></div>
                      <div className="db-chip-row"><WorkChips refs={refuteRefs} slug={slug} refute /></div>
                    </div>
                  </div>
                  {probe && (
                    <div className="db-probe-box">
                      <div className="db-probe-head">
                        <span className="db-pill is-amber">NEXT-CYCLE DISAMBIGUATION PROBE</span>
                        <span className="db-stage-unit">Target {probe.claim_id}</span>
                      </div>
                      <p className="db-probe-prompt">{normalizeArrows(probe.probe)}</p>
                      <p className="db-probe-why">{normalizeArrows(probe.reason)}</p>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
        {derived.unmatchedProbes.length > 0 && (
          <div className="db-radar-grid" style={{ marginTop: 12 }}>
            {derived.unmatchedProbes.map((p) => (
              <div key={p.claim_id} className="db-probe-box">
                <div className="db-probe-head">
                  <span className="db-pill is-amber">DISAMBIGUATION PROBE · {p.priority.toUpperCase()} · {p.claim_id}</span>
                </div>
                <p className="db-probe-prompt">{normalizeArrows(p.probe)}</p>
                <p className="db-probe-why">{normalizeArrows(p.reason)}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="db-section" aria-label="Ranked Decision Options">
        <div className="db-section-head">
          <h2 className="db-section-title">Ranked Decision Options &amp; Flip Triggers</h2>
          <span className="db-section-sub">{derived.options.length} calibrated {derived.options.length === 1 ? "option" : "options"}</span>
        </div>
        <div className="db-options-grid">
          {derived.options.map((opt, idx) => {
            const pct = clampPct(opt.probability);
            const tone = statusTone(opt.status);
            const linkedClaims = derived.claims.filter((c) => (c.option_ids ?? []).includes(opt.id));
            const refutingWorks = [...new Set(linkedClaims.flatMap((c) => c.refuting_refs ?? []))];
            const supportingWorks = [...new Set([...(opt.evidence_refs ?? []), ...linkedClaims.flatMap((c) => c.supporting_refs ?? [])])].filter((r) => !refutingWorks.includes(r));
            return (
              <article key={opt.id} className={`db-dossier ${opt.status.toLowerCase() === "leading" ? "is-leading" : ""}`}>
                <div className="db-dossier-head">
                  <div className="db-dossier-title-wrap">
                    <span className="db-rank">#{String(idx + 1).padStart(2, "0")}</span>
                    <h3 className="db-dossier-title">{normalizeArrows(opt.name)}</h3>
                  </div>
                  <div className="db-prob-wrap">
                    <span className="db-prob-num">{pct}%</span>
                    <span className={`db-pill is-${tone}`}>{normalizeArrows(opt.status.toUpperCase())}</span>
                  </div>
                </div>
                <div className="db-prob-track" aria-label={`${normalizeArrows(opt.name)} probability ${pct}%`}>
                  <div className="db-prob-fill" style={{ width: `${Math.max(4, pct)}%`, background: toneColor(tone) }} />
                </div>
                {opt.summary && <p className="db-dossier-summary">{normalizeArrows(opt.summary)}</p>}
                {((opt.pros?.length ?? 0) > 0 || (opt.cons?.length ?? 0) > 0) && (
                  <div className="db-tradeoffs">
                    <div className="db-tradeoff-col">
                      <span className="db-tradeoff-label is-pro">Supporting Strengths</span>
                      <ul>{(opt.pros ?? []).map((item) => <li key={item}>{normalizeArrows(item)}</li>)}</ul>
                    </div>
                    <div className="db-tradeoff-col">
                      <span className="db-tradeoff-label is-con">Trade-offs &amp; Risks</span>
                      <ul>{(opt.cons ?? []).map((item) => <li key={item}>{normalizeArrows(item)}</li>)}</ul>
                    </div>
                  </div>
                )}
                {(supportingWorks.length > 0 || refutingWorks.length > 0) && (
                  <div className="db-chip-row">
                    {supportingWorks.length > 0 && <WorkChips refs={supportingWorks} slug={slug} prefix="+" />}
                    {refutingWorks.length > 0 && <WorkChips refs={refutingWorks} slug={slug} refute prefix="−" />}
                  </div>
                )}
                {opt.flip_triggers && opt.flip_triggers.length > 0 && (
                  <div className="db-flip-box" data-testid="flip-triggers">
                    <div className="db-flip-header">
                      <span className="db-flip-kicker">Flip Triggers</span>
                      <span className="db-flip-question">What new evidence would flip this verdict?</span>
                    </div>
                    <ul className="db-flip-list">{opt.flip_triggers.map((tr) => <li key={tr}>{normalizeArrows(tr)}</li>)}</ul>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {derived.verifiedClaims.length > 0 && (
        <section className="db-section" aria-label="Adjudicated Claims Ledger">
          <div className="db-section-head">
            <h2 className="db-section-title">Adjudicated Claims Ledger</h2>
            <span className="db-section-sub">{derived.verifiedClaims.length} verified / resolved</span>
          </div>
          <div className="db-claims-ledger">
            {derived.verifiedClaims.map((cl) => (
              <article key={cl.id} className="db-claim-item">
                <div className="db-conflict-top">
                  <div className="db-badges">
                    <span className="db-conflict-id">{cl.id}</span>
                    <span className={`db-pill is-${statusTone(cl.verdict)}`}>
                      {normalizeArrows(cl.verdict.toUpperCase())} · {clampPct(cl.confidence)}%
                    </span>
                  </div>
                  <div className="db-chip-row"><WorkChips refs={cl.supporting_refs ?? []} slug={slug} /></div>
                </div>
                <p className="db-conflict-text">{normalizeArrows(cl.text)}</p>
                {cl.reason && <p className="db-conflict-reason">{normalizeArrows(cl.reason)}</p>}
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
