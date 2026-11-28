import { marked } from "marked";

import type { GraphData, GraphNode, WorkRecord } from "../lib/types";
import { KIND_COLORS } from "./GraphCanvas";

type RecordTab = "summary" | "markdown" | "json";
type AdjudicationStatus = "VERIFIED" | "PRESERVED" | "CONTESTED";
type AccentKey = "emerald" | "amber" | "crimson" | "cyan";
type KeyClaimItem = { id?: string; kind?: string; text: string };

type InspectorProps = {
  graph: GraphData;
  selectedNode: GraphNode | null;
  activeRoute: GraphNode | null;
  record: WorkRecord | null;
  recordLoading: boolean;
  recordError: string;
  markdown: string | null;
  markdownLoading: boolean;
  markdownError: string;
  recordTab: RecordTab;
  onTabChange: (tab: RecordTab) => void;
  onSelectNode: (node: GraphNode) => void;
};

export function Inspector(props: InspectorProps) {
  const selected = props.selectedNode;
  const isWork = selected?.kind === "work";

  return (
    <section className="pane detail-pane">
      <div className="pane-header">
        <p className="pane-title">Inspector</p>
        <span className="pane-aux" style={{ color: "var(--text-muted, #94a3b8)" }}>
          {selected ? (isWork ? "work record" : selected.kind.replace(/_/g, " ")) : "nothing selected"}
        </span>
      </div>

      {isWork && (
        <div className="detail-tabs" style={{ borderBottom: "1px solid var(--border-hairline, rgba(148, 163, 184, 0.12))" }}>
          {(["summary", "markdown", "json"] as const).map((tabId) => {
            const active = props.recordTab === tabId;
            return (
              <button
                key={tabId}
                type="button"
                className={`tab-button ${active ? "is-active" : ""}`}
                onClick={() => props.onTabChange(tabId)}
                style={{
                  color: active ? "var(--accent-champagne, #c9b896)" : "var(--text-muted, #94a3b8)",
                  borderBottomColor: active ? "var(--accent-champagne, #c9b896)" : "transparent",
                }}
              >
                {tabId === "summary" ? "Summary" : tabId === "markdown" ? "Markdown" : "Raw JSON"}
              </button>
            );
          })}
        </div>
      )}

      <div className="detail-body">
        {!selected ? (
          <p className="detail-placeholder" style={{ color: "var(--text-muted, #94a3b8)" }}>
            Select a node in the graph or the works table to inspect its record and neighbors.
          </p>
        ) : isWork ? (
          <WorkDetail {...props} node={selected} />
        ) : (
          <GenericNodeDetail graph={props.graph} node={selected} onSelectNode={props.onSelectNode} />
        )}
      </div>
    </section>
  );
}

function WorkDetail({
  node, record, recordLoading: loading, recordError: error, markdown, markdownLoading, markdownError, recordTab: tab, graph, onSelectNode,
}: InspectorProps & { node: GraphNode }) {
  const slug = node.id.replace(/^work:/, "");

  if (tab === "json") {
    if (loading) return <p className="detail-placeholder">Loading record…</p>;
    if (error) return <p className="detail-placeholder">Record load failed: {error}</p>;
    if (!record) return <p className="detail-placeholder">No record content was found.</p>;
    return <pre className="json-view" dangerouslySetInnerHTML={{ __html: highlightJson(record) }} />;
  }

  if (tab === "markdown") {
    if (markdownLoading) return <p className="detail-placeholder">Loading markdown…</p>;
    if (markdownError) {
      return <p className="detail-placeholder">No markdown file for <code>{slug}</code> ({markdownError}).</p>;
    }
    if (!markdown) return <p className="detail-placeholder">No markdown content available.</p>;
    return <div className="work-markdown" dangerouslySetInnerHTML={{ __html: marked.parse(markdown, { gfm: true, breaks: false }) as string }} />;
  }

  const title = cleanField(record?.title) ?? node.label;
  const jevScore = extractJevScore(record);
  const status = resolveAdjudicationStatus(record, graph, node.id, jevScore);
  const provenanceSha = extractProvenanceSha(record);
  const links = extractSourceLinks(record);
  const depth = cleanField(record?.analysis_depth);

  const factDefs: Array<[string, unknown, AccentKey | undefined]> = [
    ["Year", record?.year, undefined], ["Depth", depth, depthAccent(depth)],
    ["Type", record?.work_type ?? record?.source_type, undefined], ["Method", record?.method_family, undefined],
    ["Venue", record?.venue, undefined], ["Route", record?.primary_route, "cyan"],
    ["FM Fit", record?.foundation_model_potential, fmFitAccent(cleanField(record?.foundation_model_potential))],
    ["Frequency", record?.frequency_bucket, undefined], ["Asset", record?.asset_class, undefined],
    ["Region", record?.market_region, undefined], ["Confidence", record?.confidence, undefined],
  ];
  const facts = factDefs
    .map(([label, raw, accent]) => ({ label, value: cleanField(raw), accent }))
    .filter((f): f is { label: string; value: string; accent: AccentKey | undefined } => Boolean(f.value));

  const structuredClaims = extractKeyClaims(record);
  const callouts = [
    { label: "Executive Thesis", body: cleanField(record?.one_liner), accent: "var(--accent-champagne, #c9b896)" },
    { label: "Key Empirical Claim", body: cleanField(record?.key_empirical_claim) ?? cleanField(record?.key_results), accent: "var(--accent-champagne, #c9b896)" },
    { label: "Core Mechanism", body: cleanField(record?.core_mechanism) ?? cleanField(record?.tokenization_method), accent: "var(--accent-cyan, #38bdf8)" },
    { label: "Transferable Relevance", body: cleanField(record?.why_it_is_relevant_for_stronger_foundation_model) ?? cleanField(record?.relevance_to_topic) ?? cleanField(record?.transferable_idea), accent: "var(--accent-emerald, #34d399)" },
  ];

  const proseSections = [
    ["Input Representation", cleanField(record?.input_representation)],
    ["Training Objective", cleanField(record?.training_objective) ?? cleanField(record?.pretraining_objective)],
    ["Training Recipe", cleanField(record?.training_recipe)],
    ["Benchmarks & Metrics", cleanField(record?.benchmark_and_metrics)],
    ["Ablation / Evidence Notes", cleanField(record?.ablation_or_evidence_notes)],
    ["Limitations", typeof record?.limitations === "string" ? cleanField(record.limitations) : null],
    ["Pitfalls", typeof record?.pitfalls === "string" ? cleanField(record.pitfalls) : null],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]));

  const listSections: Array<[string, string[], string]> = [
    ["Implementation Takeaways", arrayField(record?.implementation_takeaways), "var(--accent-champagne, #c9b896)"],
    ["Must-Test Hypotheses", arrayField(record?.must_test_hypotheses), "var(--accent-cyan, #38bdf8)"],
    ["Main Limitations", arrayField(record?.main_limitations), "var(--accent-crimson, #f87171)"],
    ["Transfer Risks", arrayField(record?.transfer_risks_to_HF_MF), "var(--accent-amber, #f59e0b)"],
    ["Open Questions", arrayField(record?.open_questions), "var(--accent-cyan, #38bdf8)"],
  ];

  const tags = arrayField(record?.tags);
  const chipList = tags.length > 0 ? tags : arrayField(record?.related_works);

  return (
    <>
      <header className="detail-head">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
          <span className="detail-eyebrow" style={{ color: KIND_COLORS[node.kind] ?? "var(--accent-champagne, #c9b896)" }}>{node.kind}</span>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            {jevScore !== null && <span style={pillStyle("var(--accent-cyan, #38bdf8)", "rgba(56, 189, 248, 0.12)", "rgba(56, 189, 248, 0.30)")}>JEV {jevScore.toFixed(2)}</span>}
            <StatusBadge status={status} />
          </div>
        </div>
        <h2 className="detail-title" style={{ color: "var(--text-primary, #f1f5f9)" }}>{title}</h2>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span className="detail-sub" style={{ color: "var(--text-muted, #94a3b8)" }}>{slug}</span>
          {provenanceSha && (
            <span title={`sha256:${provenanceSha}`} style={{ ...pillStyle("var(--accent-champagne, #c9b896)", "rgba(201, 184, 150, 0.10)", "rgba(201, 184, 150, 0.24)"), borderRadius: 4 }}>
              sha256:{provenanceSha.slice(0, 10)}
            </span>
          )}
        </div>
        {links.length > 0 && (
          <div className="link-row">
            {links.map((item) => (
              <a key={`${item.label}-${item.href}`} href={item.href} target="_blank" rel="noreferrer" className="ext-link" style={{ color: "var(--accent-champagne, #c9b896)", borderBottomColor: "rgba(201, 184, 150, 0.36)" }}>
                {item.label} ↗
              </a>
            ))}
          </div>
        )}
      </header>

      {loading && <p className="detail-placeholder">Loading record…</p>}
      {error && <p className="detail-placeholder">Record load failed: {error}</p>}

      {facts.length > 0 && (
        <div className="detail-fact-grid">
          {facts.map((fact) => <Fact key={fact.label} label={fact.label} value={fact.value} accent={fact.accent} />)}
        </div>
      )}

      {structuredClaims.length > 0 && (
        <section className="relation-section" style={{ marginTop: 8, paddingTop: 10 }}>
          <div className="relation-header">
            <span className="relation-rel" style={{ color: "var(--accent-champagne, #c9b896)" }}>Key Claims</span>
            <span className="relation-count" style={{ fontVariantNumeric: "tabular-nums" }}>{structuredClaims.length}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {structuredClaims.map((item, idx) => (
              <div key={item.id ?? idx} style={CLAIM_CARD_STYLE}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                  {item.id && <span style={{ fontFamily: MONO_FONT, fontSize: 10, fontWeight: 600, color: "var(--accent-champagne, #c9b896)" }}>{item.id}</span>}
                  {item.kind && <span style={{ ...pillStyle(claimKindColor(item.kind), "rgba(148, 163, 184, 0.08)", "transparent"), fontSize: 9.5 }}>{item.kind}</span>}
                </div>
                <div style={{ fontSize: 12.5, lineHeight: 1.5, color: "var(--text-secondary, #cbd5e1)" }}>{item.text}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {callouts.map((c) => c.body && <CalloutBlock key={c.label} label={c.label} body={c.body} accent={c.accent} />)}

      {proseSections.map(([label, body]) => (
        <section key={label} className="prose-section">
          <div className="prose-label" style={{ color: "var(--accent-cyan, #38bdf8)" }}>{label}</div>
          <p className="prose-body" style={{ color: "var(--text-secondary, #cbd5e1)" }}>{body}</p>
        </section>
      ))}

      {listSections.map(([label, items, pipColor]) => items.length > 0 && <ListSection key={label} label={label} items={items} pipColor={pipColor} />)}

      {chipList.length > 0 && (
        <section className="relation-section">
          <div className="relation-header">
            <span className="relation-rel" style={{ color: "var(--text-muted, #94a3b8)" }}>{tags.length > 0 ? "Tags" : "Related Works"}</span>
            <span className="relation-count" style={{ fontVariantNumeric: "tabular-nums" }}>{chipList.length}</span>
          </div>
          <div className="chip-row">
            {chipList.slice(0, 16).map((item, idx) => <span key={idx} className="chip" style={DARK_CHIP_STYLE}>{item}</span>)}
          </div>
        </section>
      )}

      <RelationGroups graph={graph} nodeId={node.id} onSelectNode={onSelectNode} />
    </>
  );
}

function GenericNodeDetail({ graph, node, onSelectNode }: { graph: GraphData; node: GraphNode; onSelectNode: (node: GraphNode) => void }) {
  const status = resolveAdjudicationStatus(null, graph, node.id, null);
  const degree = graph.edges.filter((e) => e.src === node.id || e.dst === node.id).length;
  return (
    <>
      <div className="detail-compact-head">
        <span className="detail-eyebrow" style={{ color: KIND_COLORS[node.kind] ?? "var(--accent-champagne, #c9b896)" }}>
          {node.kind.replace(/_/g, " ")}
        </span>
        <StatusBadge status={status} />
      </div>
      <h2 className="detail-title" style={{ marginBottom: 12, color: "var(--text-primary, #f1f5f9)" }}>{node.label}</h2>
      <div className="detail-fact-grid">
        <Fact label="Kind" value={node.kind.replace(/_/g, " ")} />
        <Fact label="Degree" value={String(degree)} accent="cyan" />
      </div>
      <RelationGroups graph={graph} nodeId={node.id} onSelectNode={onSelectNode} />
    </>
  );
}

function RelationGroups({ graph, nodeId, onSelectNode }: { graph: GraphData; nodeId: string; onSelectNode: (node: GraphNode) => void }) {
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const outbound = new Map<string, GraphNode[]>();
  const inbound = new Map<string, GraphNode[]>();
  graph.edges.forEach((edge) => {
    if (edge.src === nodeId) {
      const target = nodeById.get(edge.dst);
      if (target) outbound.set(edge.rel, [...(outbound.get(edge.rel) ?? []), target]);
    } else if (edge.dst === nodeId) {
      const source = nodeById.get(edge.src);
      if (source) inbound.set(edge.rel, [...(inbound.get(edge.rel) ?? []), source]);
    }
  });
  if (outbound.size === 0 && inbound.size === 0) return null;

  return (
    <>
      {([["outbound", "→", outbound], ["inbound", "←", inbound]] as const).map(([dir, arrow, map]) =>
        [...map.keys()].sort(relationSortKey).map((rel) => {
          const nodes = map.get(rel)!;
          return (
            <section key={`${dir}-${rel}`} className="relation-section">
              <div className="relation-header">
                <span className="relation-rel" style={{ color: edgeAccentColor(rel), display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <span>{arrow}</span>
                  <span>{rel.replace(/_/g, " ")}</span>
                  <span style={{ color: "var(--text-muted, #94a3b8)", fontSize: 9.5 }}>({dir})</span>
                </span>
                <span className="relation-count" style={{ fontVariantNumeric: "tabular-nums" }}>{nodes.length}</span>
              </div>
              <div className="chip-row">
                {nodes.slice(0, 14).map((other) => (
                  <button key={other.id} type="button" className="chip" onClick={() => onSelectNode(other)} style={DARK_CHIP_STYLE}>
                    {other.label}
                  </button>
                ))}
                {nodes.length > 14 && (
                  <span className="chip" style={{ ...DARK_CHIP_STYLE, color: "var(--text-muted, #94a3b8)" }}>+{nodes.length - 14}</span>
                )}
              </div>
            </section>
          );
        }),
      )}
    </>
  );
}

function StatusBadge({ status }: { status: AdjudicationStatus }) {
  const style =
    status === "VERIFIED"
      ? pillStyle("var(--accent-emerald, #34d399)", "rgba(52, 211, 153, 0.12)", "rgba(52, 211, 153, 0.30)")
      : status === "CONTESTED"
        ? pillStyle("var(--accent-crimson, #f87171)", "rgba(248, 113, 113, 0.12)", "rgba(248, 113, 113, 0.34)")
        : pillStyle("var(--accent-amber, #f59e0b)", "rgba(245, 158, 11, 0.12)", "rgba(245, 158, 11, 0.30)");
  return <span className={`adjudication-badge status-${status.toLowerCase()}`} style={{ ...style, letterSpacing: "0.04em" }}>{status}</span>;
}

function CalloutBlock({ label, body, accent }: { label: string; body: string; accent: string }) {
  return (
    <div className="claim-block" style={{ background: "var(--bg-elevated, #131922)", border: "1px solid var(--border-hairline, rgba(148, 163, 184, 0.12))", borderLeft: `2px solid ${accent}` }}>
      <div className="claim-label" style={{ color: accent }}>{label}</div>
      <div className="claim-body" style={{ color: "var(--text-primary, #f1f5f9)" }}>{body}</div>
    </div>
  );
}

function ListSection({ label, items, pipColor }: { label: string; items: string[]; pipColor: string }) {
  return (
    <section className="relation-section">
      <div className="relation-header">
        <span className="relation-rel" style={{ color: pipColor }}>{label}</span>
        <span className="relation-count" style={{ fontVariantNumeric: "tabular-nums" }}>{items.length}</span>
      </div>
      <ul className="takeaway-list" style={{ ["--pip-color" as string]: pipColor }}>
        {items.slice(0, 10).map((t, i) => <li key={i} className="takeaway-item" style={{ color: "var(--text-secondary, #cbd5e1)" }}>{t}</li>)}
        {items.length > 10 && <li className="takeaway-item" style={{ color: "var(--text-muted, #94a3b8)", fontStyle: "italic" }}>… {items.length - 10} more in the record</li>}
      </ul>
    </section>
  );
}

function Fact({ label, value, accent }: { label: string; value: string; accent?: AccentKey }) {
  const accentMap: Record<AccentKey, string> = {
    emerald: "var(--accent-emerald, #34d399)",
    amber: "var(--accent-amber, #f59e0b)",
    crimson: "var(--accent-crimson, #f87171)",
    cyan: "var(--accent-cyan, #38bdf8)",
  };
  return (
    <div className="fact" style={{ background: "var(--bg-elevated, #131922)", border: "1px solid var(--border-hairline, rgba(148, 163, 184, 0.12))", borderLeft: accent ? `2px solid ${accentMap[accent]}` : undefined }}>
      <span className="fact-label" style={{ color: "var(--text-muted, #94a3b8)" }}>{label}</span>
      <span className="fact-value" style={{ color: "var(--text-primary, #f1f5f9)", fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </div>
  );
}

const MONO_FONT = "var(--font-mono, 'JetBrains Mono', monospace)";
const DARK_CHIP_STYLE: React.CSSProperties = { background: "var(--bg-elevated, #131922)", border: "1px solid var(--border-hairline, rgba(148, 163, 184, 0.14))", color: "var(--text-secondary, #cbd5e1)" };
const CLAIM_CARD_STYLE: React.CSSProperties = { padding: "9px 11px", borderRadius: 6, background: "var(--bg-elevated, #131922)", border: "1px solid var(--border-hairline, rgba(148, 163, 184, 0.12))" };

function pillStyle(color: string, background: string, borderColor: string): React.CSSProperties {
  return { padding: "2px 7px", borderRadius: 999, fontFamily: MONO_FONT, fontSize: 10, fontWeight: 600, fontVariantNumeric: "tabular-nums", color, background, border: `1px solid ${borderColor}` };
}

function extractJevScore(record: WorkRecord | null): number | null {
  if (!record) return null;
  const raw = record.jev_score ?? record.relevance_score ?? record.confidence_score ?? record.score;
  const num = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  return Number.isFinite(num) ? num : null;
}

function resolveAdjudicationStatus(record: WorkRecord | null, graph: GraphData, nodeId: string, jevScore: number | null): AdjudicationStatus {
  const raw = cleanField(record?.adjudication_status ?? record?.verdict ?? record?.status)?.toLowerCase();
  if (record?.conflict === true || raw === "contested" || raw === "refuted" || raw === "conflict") return "CONTESTED";
  if (graph.edges.some((e) => (e.src === nodeId || e.dst === nodeId) && ["contradict", "refute", "contest"].some((t) => e.rel.includes(t)))) return "CONTESTED";
  if (raw && ["verified", "supported", "confirmed", "accepted"].includes(raw)) return "VERIFIED";
  if (raw && ["preserved", "ambiguous", "unknown", "weak"].includes(raw)) return "PRESERVED";
  if (jevScore !== null) return jevScore >= 0.7 ? "VERIFIED" : "PRESERVED";
  return cleanField(record?.analysis_depth)?.toLowerCase() === "deep" ? "VERIFIED" : "PRESERVED";
}

function extractProvenanceSha(record: WorkRecord | null): string | null {
  if (!record) return null;
  const direct = cleanField(record.sha256 ?? record.provenance_sha ?? record.content_sha ?? record.hash);
  if (direct) return direct.replace(/^sha256:/i, "");
  const prov = record.provenance;
  if (prov && typeof prov === "object" && !Array.isArray(prov)) {
    const nested = cleanField((prov as Record<string, unknown>).sha256);
    if (nested) return nested.replace(/^sha256:/i, "");
  }
  return null;
}

function extractSourceLinks(record: WorkRecord | null): Array<{ label: string; href: string }> {
  if (!record) return [];
  const links: Array<{ label: string; href: string }> = [];
  const seen = new Set<string>();
  const add = (label: string, raw: unknown) => {
    const match = cleanField(raw)?.match(/https?:\/\/[^\s)]+/);
    if (!match || seen.has(match[0])) return;
    seen.add(match[0]);
    links.push({ label, href: match[0] });
  };
  add("source", record.url_primary ?? record.url);
  add("pdf", record.url_pdf);
  add("code", record.url_code ?? record.code_available);
  return links;
}

function extractKeyClaims(record: WorkRecord | null): KeyClaimItem[] {
  if (!record || !Array.isArray(record.key_claims)) return [];
  return record.key_claims
    .map((item): KeyClaimItem | null => {
      if (typeof item === "string" && item.trim()) return { text: item.trim() };
      if (item && typeof item === "object") {
        const obj = item as Record<string, unknown>;
        const text = cleanField(obj.text ?? obj.claim);
        return text ? { id: cleanField(obj.id) ?? undefined, kind: cleanField(obj.kind) ?? undefined, text } : null;
      }
      return null;
    })
    .filter((x): x is KeyClaimItem => Boolean(x));
}

function claimKindColor(kind: string): string {
  const k = kind.toLowerCase();
  if (k.includes("evidence") || k.includes("support")) return "var(--accent-emerald, #34d399)";
  if (k.includes("conflict") || k.includes("contest") || k.includes("risk")) return "var(--accent-crimson, #f87171)";
  return "var(--accent-cyan, #38bdf8)";
}

function edgeAccentColor(rel: string): string {
  const lower = rel.toLowerCase();
  if (["contradict", "refute", "pitfall", "risky"].some((t) => lower.includes(t))) return "var(--accent-crimson, #f87171)";
  if (["support", "transfer", "implement", "inform"].some((t) => lower.includes(t))) return "var(--accent-emerald, #34d399)";
  return lower.includes("route") ? "var(--accent-champagne, #c9b896)" : "var(--accent-cyan, #38bdf8)";
}

function depthAccent(depth: string | null): AccentKey | undefined {
  const lower = depth?.toLowerCase();
  return lower === "deep" ? "emerald" : lower === "medium" ? "amber" : lower === "shallow" ? "crimson" : undefined;
}

function fmFitAccent(value: string | null): AccentKey | undefined {
  const lower = value?.toLowerCase();
  if (!lower) return undefined;
  return lower.includes("high") || lower.includes("strong") ? "emerald" : lower.includes("medium") || lower.includes("moderate") ? "amber" : undefined;
}

function cleanField(value: unknown): string | null {
  if (value == null) return null;
  const s = String(value).trim();
  return !s || s === "-" || s === "—" || s.toLowerCase() === "n/a" ? null : s;
}

function arrayField(value: unknown): string[] {
  return Array.isArray(value) ? value.map((v) => String(v).trim()).filter(Boolean) : [];
}

const RELATION_PRIORITY = [
  "belongs_to_route", "transferable_to", "supports", "informs", "uses_technique",
  "uses_representation", "uses_objective", "extends", "suggests_experiment",
  "compares_against", "contradicts", "risky_for",
];

function relationSortKey(a: string, b: string) {
  const ra = RELATION_PRIORITY.indexOf(a);
  const rb = RELATION_PRIORITY.indexOf(b);
  const wa = ra === -1 ? RELATION_PRIORITY.length : ra;
  const wb = rb === -1 ? RELATION_PRIORITY.length : rb;
  return wa !== wb ? wa - wb : a.localeCompare(b);
}

function highlightJson(record: WorkRecord) {
  const json = escapeHtml(JSON.stringify(record, null, 2));
  return json.replace(
    /(&quot;.*?&quot;)(\s*:)?|(-?\d+(?:\.\d+)?)|\b(true|false)\b|\bnull\b/g,
    (_m: string, str?: string, key?: string, num?: string, bool?: string) => {
      if (str) return `<span class="${key ? "json-key" : "json-string"}">${str}</span>${key || ""}`;
      if (num) return `<span class="json-number">${num}</span>`;
      if (bool) return `<span class="json-boolean">${bool}</span>`;
      return `<span class="json-null">null</span>`;
    },
  );
}

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}
