import type { GraphData, GraphNode, WorkRecord } from "../lib/types";

type RoutePaneProps = {
  graph: GraphData;
  activeRoute: GraphNode | null;
  selectedNodeId: string | null;
  onSelectNode: (node: GraphNode) => void;
  records: Map<string, WorkRecord | null>;
};

type WorkRow = {
  node: GraphNode;
  year: string | null;
  depth: string | null;
  potential: string | null;
  jevScore: number | null;
};

export function RoutePane(props: RoutePaneProps) {
  const route = props.activeRoute;

  if (!route) {
    return (
      <section className="pane">
        <div className="pane-header">
          <p className="pane-title">Active Route</p>
        </div>
        <div className="route-empty" style={{ color: "var(--text-muted, #94a3b8)" }}>
          Pick a research route on the left to see the works that live in its execution bucket.
        </div>
      </section>
    );
  }

  const works = collectRouteWorks(props.graph, route.id).map<WorkRow>((node) => {
    const rec = props.records.get(node.id);
    return {
      node,
      year: cleanOptionalMetric(rec?.year),
      depth: cleanOptionalMetric(rec?.analysis_depth),
      potential: cleanOptionalMetric(rec?.foundation_model_potential),
      jevScore: extractNumericScore(rec),
    };
  });

  const hasYear = works.some((w) => w.year !== null);
  const hasJev = works.some((w) => w.jevScore !== null);
  const hasFmFit = works.some((w) => w.potential !== null && potentialScore(w.potential) !== null);

  const colWidths = computeColumnWidths({ hasYear, hasJev, hasFmFit });

  const deepCount = works.filter((w) => w.depth === "deep").length;
  const medCount = works.filter((w) => w.depth === "medium").length;
  const shallowCount = works.filter((w) => w.depth === "shallow").length;
  const naCount = works.length - deepCount - medCount - shallowCount;

  return (
    <section className="pane">
      <div className="pane-header">
        <p className="pane-title">Active Route</p>
        <span className="pane-aux" style={{ fontVariantNumeric: "tabular-nums" }}>
          {works.length} work{works.length === 1 ? "" : "s"} · click to inspect
        </span>
      </div>

      <div className="route-overview">
        <div
          className="route-stats"
          style={{
            borderBottom: "1px solid var(--border-hairline, rgba(148, 163, 184, 0.12))",
            color: "var(--text-muted, #94a3b8)",
          }}
        >
          <span className="route-stat">
            <strong style={{ color: "var(--text-primary, #f1f5f9)", fontVariantNumeric: "tabular-nums" }}>
              {works.length}
            </strong>{" "}
            works
          </span>
          <span className="route-stat">
            <strong style={{ color: "var(--accent-emerald, #34d399)", fontVariantNumeric: "tabular-nums" }}>
              {deepCount}
            </strong>{" "}
            deep
          </span>
          <span className="route-stat">
            <strong style={{ color: "var(--accent-amber, #f59e0b)", fontVariantNumeric: "tabular-nums" }}>
              {medCount}
            </strong>{" "}
            medium
          </span>
          <span className="route-stat">
            <strong style={{ color: "var(--accent-crimson, #f87171)", fontVariantNumeric: "tabular-nums" }}>
              {shallowCount}
            </strong>{" "}
            shallow
          </span>
          {naCount > 0 && (
            <span className="route-stat">
              <strong style={{ color: "var(--text-muted, #94a3b8)", fontVariantNumeric: "tabular-nums" }}>
                {naCount}
              </strong>{" "}
              unrated
            </span>
          )}
        </div>

        <div className="works-table" style={{ padding: "0 6px 10px" }}>
          {works.length === 0 ? (
            <div className="route-empty" style={{ padding: "18px", color: "var(--text-muted, #94a3b8)" }}>
              No works are currently linked to this route in the knowledge graph.
            </div>
          ) : (
            <table
              className="works-table-grid"
              style={{
                width: "100%",
                borderCollapse: "collapse",
                tableLayout: "fixed",
              }}
            >
              <colgroup>
                <col style={{ width: colWidths.work }} />
                {hasYear && <col style={{ width: colWidths.year }} />}
                {hasJev && <col style={{ width: colWidths.jev }} />}
                <col style={{ width: colWidths.depth }} />
                {hasFmFit && <col style={{ width: colWidths.fmFit }} />}
              </colgroup>
              <thead>
                <tr
                  style={{
                    position: "sticky",
                    top: 0,
                    zIndex: 1,
                    background: "var(--bg-surface, #0d1117)",
                    borderBottom: "1px solid var(--border-hairline, rgba(148, 163, 184, 0.12))",
                  }}
                >
                  <th style={TH_STYLE}>Work</th>
                  {hasYear && <th style={{ ...TH_STYLE, textAlign: "right" }}>Year</th>}
                  {hasJev && <th style={{ ...TH_STYLE, textAlign: "right" }}>JEV</th>}
                  <th style={{ ...TH_STYLE, textAlign: "right" }}>Depth</th>
                  {hasFmFit && <th style={{ ...TH_STYLE, textAlign: "right" }}>FM fit</th>}
                </tr>
              </thead>
              <tbody>
                {works.map((row) => {
                  const slug = row.node.id.replace(/^work:/, "");
                  const isSelected = row.node.id === props.selectedNodeId;
                  return (
                    <tr
                      key={row.node.id}
                      role="button"
                      tabIndex={0}
                      className={`work-table-row ${isSelected ? "is-selected" : ""}`}
                      onClick={() => props.onSelectNode(row.node)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          props.onSelectNode(row.node);
                        }
                      }}
                      style={{
                        cursor: "pointer",
                        background: isSelected ? "var(--bg-elevated, #131922)" : "transparent",
                        borderBottom: "1px solid var(--border-hairline, rgba(148, 163, 184, 0.08))",
                        boxShadow: isSelected
                          ? "inset 2px 0 0 var(--accent-champagne, #c9b896)"
                          : "none",
                        transition: "background 140ms ease",
                      }}
                    >
                      <td className="work-cell-title" style={{ padding: "9px 8px", verticalAlign: "top" }}>
                        <span
                          className="work-title"
                          title={row.node.label}
                          style={{
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                            whiteSpace: "normal",
                            lineHeight: 1.38,
                            fontSize: 13,
                            fontWeight: 500,
                            color: isSelected
                              ? "var(--text-primary, #f1f5f9)"
                              : "var(--text-secondary, #cbd5e1)",
                          }}
                        >
                          {row.node.label}
                        </span>
                        <span
                          className="work-slug"
                          style={{
                            display: "block",
                            marginTop: 2,
                            fontFamily: "var(--font-mono, 'JetBrains Mono', monospace)",
                            fontSize: 10.5,
                            color: "var(--text-muted, #94a3b8)",
                            opacity: 0.78,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {slug}
                        </span>
                      </td>
                      {hasYear && (
                        <td
                          className="work-cell-year"
                          style={{
                            padding: "9px 6px",
                            textAlign: "right",
                            verticalAlign: "top",
                            fontFamily: "var(--font-mono, 'JetBrains Mono', monospace)",
                            fontSize: 11,
                            fontVariantNumeric: "tabular-nums",
                            color: "var(--text-muted, #94a3b8)",
                          }}
                        >
                          {row.year ?? "—"}
                        </td>
                      )}
                      {hasJev && (
                        <td
                          className="work-cell-jev"
                          style={{
                            padding: "9px 6px",
                            textAlign: "right",
                            verticalAlign: "top",
                            fontFamily: "var(--font-mono, 'JetBrains Mono', monospace)",
                            fontSize: 11,
                            fontVariantNumeric: "tabular-nums",
                            color: "var(--accent-cyan, #38bdf8)",
                          }}
                        >
                          {row.jevScore != null ? row.jevScore.toFixed(2) : "—"}
                        </td>
                      )}
                      <td
                        className="work-cell-depth"
                        style={{
                          padding: "9px 6px",
                          textAlign: "right",
                          verticalAlign: "top",
                        }}
                      >
                        {renderDepthBadge(row.depth)}
                      </td>
                      {hasFmFit && (
                        <td
                          className="work-cell-potential"
                          style={{
                            padding: "9px 6px",
                            textAlign: "right",
                            verticalAlign: "top",
                          }}
                        >
                          {renderPotential(row.potential)}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  );
}

const TH_STYLE: React.CSSProperties = {
  padding: "8px 6px",
  textAlign: "left",
  fontFamily: "var(--font-mono, 'JetBrains Mono', monospace)",
  fontSize: 10.5,
  fontWeight: 500,
  color: "var(--text-muted, #94a3b8)",
  letterSpacing: "0.02em",
};

function computeColumnWidths(flags: { hasYear: boolean; hasJev: boolean; hasFmFit: boolean }) {
  const yearPct = flags.hasYear ? 13 : 0;
  const jevPct = flags.hasJev ? 13 : 0;
  const fmPct = flags.hasFmFit ? 14 : 0;
  const depthPct = flags.hasFmFit && flags.hasJev ? 15 : 18;
  const workPct = Math.max(55, 100 - yearPct - jevPct - depthPct - fmPct);
  return {
    work: `${workPct}%`,
    year: `${yearPct}%`,
    jev: `${jevPct}%`,
    depth: `${depthPct}%`,
    fmFit: `${fmPct}%`,
  };
}

function collectRouteWorks(graph: GraphData, routeId: string): GraphNode[] {
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const touched = new Set<string>();
  graph.edges.forEach((edge) => {
    if (edge.src === routeId) touched.add(edge.dst);
    else if (edge.dst === routeId) touched.add(edge.src);
  });
  return [...touched]
    .map((id) => nodeById.get(id))
    .filter((n): n is GraphNode => Boolean(n) && n?.kind === "work");
}

function cleanOptionalMetric(value: unknown): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === "-" || lower === "—" || lower === "–" || lower === "n/a" || lower === "na" || lower === "null") {
    return null;
  }
  return trimmed;
}

function extractNumericScore(record: WorkRecord | null | undefined): number | null {
  if (!record) return null;
  const raw = record.jev_score ?? record.relevance_score ?? record.score;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function renderDepthBadge(depth: string | null) {
  const lower = depth?.toLowerCase();
  const palette =
    lower === "deep"
      ? {
          color: "var(--accent-emerald, #34d399)",
          bg: "rgba(52, 211, 153, 0.12)",
          border: "rgba(52, 211, 153, 0.30)",
        }
      : lower === "medium"
        ? {
            color: "var(--accent-amber, #f59e0b)",
            bg: "rgba(245, 158, 11, 0.12)",
            border: "rgba(245, 158, 11, 0.30)",
          }
        : lower === "shallow"
          ? {
              color: "var(--accent-crimson, #f87171)",
              bg: "rgba(248, 113, 113, 0.12)",
              border: "rgba(248, 113, 113, 0.30)",
            }
          : {
              color: "var(--text-muted, #94a3b8)",
              bg: "transparent",
              border: "var(--border-hairline, rgba(148, 163, 184, 0.16))",
            };

  return (
    <span
      className={`depth-tag ${depth ? `depth-${depth}` : "depth-na"}`}
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "2px 7px",
        borderRadius: 999,
        fontFamily: "var(--font-mono, 'JetBrains Mono', monospace)",
        fontSize: 10,
        fontWeight: 600,
        color: palette.color,
        background: palette.bg,
        border: `1px solid ${palette.border}`,
      }}
    >
      {depth ?? "n/a"}
    </span>
  );
}

function renderPotential(value: string | null) {
  const score = potentialScore(value);
  if (score == null) return <span style={{ color: "var(--text-muted, #94a3b8)" }}>—</span>;
  const pips = [0, 1, 2, 3];
  return (
    <span className="potential-bar" aria-label={value ?? "unknown"} title={value ?? ""}>
      {pips.map((i) => (
        <span
          key={i}
          style={{
            background:
              i < score
                ? score >= 3
                  ? "var(--accent-emerald, #34d399)"
                  : "var(--accent-amber, #f59e0b)"
                : "rgba(148, 163, 184, 0.18)",
          }}
        />
      ))}
    </span>
  );
}

function potentialScore(raw: string | null): number | null {
  if (!raw) return null;
  const v = raw.toLowerCase();
  if (v.includes("high") || v.includes("strong")) return 3;
  if (v.includes("medium") || v.includes("moderate")) return 2;
  if (v.includes("low") || v.includes("weak")) return 1;
  if (v.includes("none") || v.includes("n/a")) return 0;
  return null;
}
