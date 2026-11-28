import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";

import type { GraphData, GraphEdge, GraphNode } from "../lib/types";

export type GraphCanvasProps = {
  graph: GraphData;
  selectedNodeId: string | null;
  onSelectNode: (node: GraphNode) => void;
  highlightedKind?: string | null;
};

export const KIND_COLORS: Record<string, string> = {
  route: "#c9b896", work: "#38bdf8", technique: "#f59e0b", transferable_idea: "#34d399",
  pitfall: "#f87171", model_family: "#67e8f9", objective: "#60a5fa", representation: "#94a3b8",
  asset: "#d4c3a1", frequency: "#64748b", benchmark: "#fb7185", claim: "#f59e0b", conflict: "#f87171",
};

type GraphVisNode = GraphNode & d3.SimulationNodeDatum & { radius: number; computedDegree: number; contested: boolean };
type GraphVisLink = GraphEdge & { source: GraphVisNode; target: GraphVisNode };
export type Aabb = { x1: number; y1: number; x2: number; y2: number };
export type LabelPlacement = { visible: boolean; x: number; y: number; anchor: "middle" | "start" | "end"; tier: 0 | 1 | 2 };
export type LabelCandidateInput = {
  id: string; screenX: number; screenY: number; screenRadius: number;
  width: number; height: number; tier: 0 | 1 | 2; priority: number;
};

const LABEL_PAD_X = 8, LABEL_PAD_Y = 6, CIRCLE_PAD = 4, VIEWPORT_PAD = 8, BOTTOM_DOCK_CLEARANCE = 64, MAX_LABEL_CHARS = 28;

export function placeGraphLabels(
  candidates: LabelCandidateInput[],
  circles: Array<{ id: string; x: number; y: number; r: number }>,
  bounds: { width: number; height: number },
): Map<string, LabelPlacement> {
  const ordered = [...candidates].sort((a, b) =>
    a.tier !== b.tier ? a.tier - b.tier : a.priority !== b.priority ? b.priority - a.priority : a.id.localeCompare(b.id),
  );
  const placedBoxes: Aabb[] = [];
  const circleBoxes = circles.map((c) => ({
    x1: c.x - c.r - CIRCLE_PAD,
    y1: c.y - c.r - CIRCLE_PAD,
    x2: c.x + c.r + CIRCLE_PAD,
    y2: c.y + c.r + CIRCLE_PAD,
  }));
  const maxY = Math.max(VIEWPORT_PAD + 24, bounds.height - BOTTOM_DOCK_CLEARANCE);
  const placements = new Map<string, LabelPlacement>();

  for (const item of ordered) {
    const offsets = buildCandidateOffsets(item.screenX, item.screenY, item.screenRadius, item.width, item.height);
    let chosen: (typeof offsets)[number] | null = null;
    for (const candidate of offsets) {
      const b = candidate.box;
      if (b.x1 < VIEWPORT_PAD || b.x2 > bounds.width - VIEWPORT_PAD || b.y1 < VIEWPORT_PAD || b.y2 > maxY) continue;
      const padded: Aabb = { x1: b.x1 - LABEL_PAD_X, y1: b.y1 - LABEL_PAD_Y, x2: b.x2 + LABEL_PAD_X, y2: b.y2 + LABEL_PAD_Y };
      if (placedBoxes.some((ex) => boxesIntersect(padded, ex)) || circleBoxes.some((cb) => boxesIntersect(b, cb))) continue;
      chosen = candidate;
      break;
    }
    if (chosen) {
      placedBoxes.push(chosen.box);
      placements.set(item.id, { visible: true, x: chosen.x, y: chosen.y, anchor: chosen.anchor, tier: item.tier });
    } else {
      placements.set(item.id, { visible: false, x: item.screenX, y: item.screenY, anchor: "middle", tier: item.tier });
    }
  }
  return placements;
}

function buildCandidateOffsets(cx: number, cy: number, r: number, w: number, h: number) {
  const hw = w / 2;
  const hh = h / 2;
  const dx = r * 0.72 + 7;
  const dy = r * 0.72 + 6;
  const make = (x: number, y: number, anchor: "middle" | "start" | "end") => {
    const x1 = anchor === "middle" ? x - hw : anchor === "start" ? x : x - w;
    return { x, y, anchor, box: { x1, y1: y - hh, x2: x1 + w, y2: y + hh } };
  };
  return [
    make(cx, cy + r + hh + 7, "middle"),
    make(cx, cy - r - hh - 7, "middle"),
    make(cx + r + 9, cy, "start"),
    make(cx - r - 9, cy, "end"),
    make(cx + dx, cy + dy + hh, "start"),
    make(cx + dx, cy - dy - hh, "start"),
    make(cx - dx, cy + dy + hh, "end"),
    make(cx - dx, cy - dy - hh, "end"),
  ];
}

export function GraphCanvas({ graph, selectedNodeId, onSelectNode, highlightedKind }: GraphCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const zoomApiRef = useRef<{ zoomBy: (factor: number) => void; fit: () => void } | null>(null);
  const hoverNodeIdRef = useRef<string | null>(null);
  const selectedIdRef = useRef<string | null>(selectedNodeId);
  const kindFocusRef = useRef<string | null>(highlightedKind ?? null);
  const refreshVisualsRef = useRef<(() => void) | null>(null);

  const [tooltip, setTooltip] = useState<{ node: GraphVisNode; x: number; y: number; edgeCount: number } | null>(null);
  const [localKindFocus, setLocalKindFocus] = useState<string | null>(null);
  const effectiveKindFocus = highlightedKind ?? localKindFocus;

  useEffect(() => {
    selectedIdRef.current = selectedNodeId;
    refreshVisualsRef.current?.();
  }, [selectedNodeId]);

  useEffect(() => {
    kindFocusRef.current = effectiveKindFocus;
    refreshVisualsRef.current?.();
  }, [effectiveKindFocus]);

  useEffect(() => {
    const handler = (event: Event) => setLocalKindFocus((event as CustomEvent<{ kind: string | null }>).detail?.kind ?? null);
    window.addEventListener("argus:graph-kind-focus", handler);
    return () => window.removeEventListener("argus:graph-kind-focus", handler);
  }, []);

  const prepared = useMemo(() => {
    const degreeMap = new Map<string, number>();
    const contestedIds = new Set<string>();
    const adjacency = new Map<string, Set<string>>();
    for (const node of graph.nodes) {
      degreeMap.set(node.id, 0);
      adjacency.set(node.id, new Set());
      if (node.kind === "pitfall" || node.kind === "conflict") contestedIds.add(node.id);
    }
    for (const edge of graph.edges) {
      degreeMap.set(edge.src, (degreeMap.get(edge.src) ?? 0) + 1);
      degreeMap.set(edge.dst, (degreeMap.get(edge.dst) ?? 0) + 1);
      adjacency.get(edge.src)?.add(edge.dst);
      adjacency.get(edge.dst)?.add(edge.src);
      if (isRefuteRelation(edge.rel)) {
        contestedIds.add(edge.src);
        contestedIds.add(edge.dst);
      }
    }
    const sortedNodes = [...graph.nodes]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((node) => ({
        ...node,
        radius: node.kind === "route" ? 13 : node.kind === "work" ? 8 : 5.5,
        computedDegree: node.degree ?? degreeMap.get(node.id) ?? 0,
        contested: contestedIds.has(node.id),
      }));
    return { sortedNodes, adjacency };
  }, [graph.nodes, graph.edges]);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    let width = svgEl.clientWidth || 800;
    let height = svgEl.clientHeight || 520;
    const svg = d3.select(svgEl);
    svg.selectAll("*").remove();
    svg.attr("viewBox", `0 0 ${width} ${height}`);

    const worldLayer = svg.append("g").attr("class", "graph-world-layer");
    const linkLayer = worldLayer.append("g").attr("class", "graph-link-layer");
    const nodeLayer = worldLayer.append("g").attr("class", "graph-node-layer");
    const labelLayer = svg.append("g").attr("class", "graph-label-layer");

    const nodeMap = new Map<string, GraphVisNode>(prepared.sortedNodes.map((n) => [n.id, { ...n }]));
    const visNodes = [...nodeMap.values()];
    const links: GraphVisLink[] = graph.edges
      .map((edge) => ({ ...edge, source: nodeMap.get(edge.src), target: nodeMap.get(edge.dst) }))
      .filter((edge): edge is GraphVisLink => Boolean(edge.source && edge.target));

    const topWorkIds = new Set(
      visNodes.filter((n) => n.kind === "work").sort((a, b) => b.computedDegree - a.computedDegree || a.id.localeCompare(b.id)).slice(0, 6).map((n) => n.id),
    );

    const simulation = d3
      .forceSimulation<GraphVisNode>(visNodes)
      .force("link", d3.forceLink<GraphVisNode, GraphVisLink>(links).id((n) => n.id).distance((l) => (l.source.kind === "route" || l.target.kind === "route" ? 112 : 78)).strength(0.32))
      .force("charge", d3.forceManyBody<GraphVisNode>().strength((n) => (n.kind === "route" ? -340 : n.kind === "work" ? -210 : -150)))
      .force("center", d3.forceCenter(width / 2, height / 2))
      .force("x", d3.forceX<GraphVisNode>(width / 2).strength(0.055))
      .force("y", d3.forceY<GraphVisNode>(height / 2).strength(0.055))
      .force("collision", d3.forceCollide<GraphVisNode>().radius((n) => n.radius + 14));

    simulation.stop();
    for (let i = 0; i < 180; i += 1) simulation.tick();

    let currentTransform = computeFitTransform(visNodes, width, height);

    const linkSelection = linkLayer
      .selectAll<SVGLineElement, GraphVisLink>("line")
      .data(links)
      .join("line")
      .attr("class", "link-line")
      .attr("stroke", (l) => relationColor(l.rel))
      .attr("stroke-width", (l) => relationWeight(l.rel));

    const updateTooltip = (event: MouseEvent, node: GraphVisNode) => {
      const rect = frameRef.current?.getBoundingClientRect();
      if (!rect) return;
      setTooltip({ node, x: event.clientX - rect.left, y: event.clientY - rect.top, edgeCount: prepared.adjacency.get(node.id)?.size ?? 0 });
    };

    const nodeSelection = nodeLayer
      .selectAll<SVGCircleElement, GraphVisNode>("circle")
      .data(visNodes)
      .join("circle")
      .attr("class", "node-circle")
      .attr("r", (n) => n.radius)
      .attr("fill", (n) => KIND_COLORS[n.kind] ?? "#94a3b8")
      .on("mouseenter", (event, node) => { hoverNodeIdRef.current = node.id; renderLabelsAndStyles(); updateTooltip(event, node); })
      .on("mousemove", (event, node) => updateTooltip(event, node))
      .on("mouseleave", () => { hoverNodeIdRef.current = null; setTooltip(null); renderLabelsAndStyles(); })
      .on("click", (_, node) => onSelectNode(node))
      .call(
        d3.drag<SVGCircleElement, GraphVisNode>()
          .on("start", (e) => { if (!e.active) simulation.alphaTarget(0.2).restart(); e.subject.fx = e.subject.x; e.subject.fy = e.subject.y; })
          .on("drag", (e) => { e.subject.fx = e.x; e.subject.fy = e.y; })
          .on("end", (e) => { if (!e.active) simulation.alphaTarget(0); e.subject.fx = null; e.subject.fy = null; }),
      );

    const labelSelection = labelLayer
      .selectAll<SVGTextElement, GraphVisNode>("text")
      .data(visNodes)
      .join("text")
      .attr("class", "node-label")
      .attr("dominant-baseline", "central")
      .style("font-family", "var(--font-sans, 'Inter', 'Instrument Sans', 'Noto Sans SC', sans-serif)")
      .style("font-size", (n) => (n.kind === "route" ? "11.5px" : "11px"))
      .style("font-weight", (n) => (n.kind === "route" ? "600" : "500"))
      .style("paint-order", "stroke").style("stroke", "rgba(7, 9, 13, 0.94)")
      .style("stroke-width", "3.5px").style("stroke-linejoin", "round").style("pointer-events", "none")
      .text((n) => truncateLabel(n.label, MAX_LABEL_CHARS));

    const labelMetrics = new Map<string, { w: number; h: number }>();
    labelSelection.each(function measure(node) {
      let w = 0, h = 0;
      try { const bbox = this.getBBox(); w = bbox.width; h = bbox.height; } catch { w = 0; }
      if (!Number.isFinite(w) || w < 4) w = estimateLabelWidth(truncateLabel(node.label, MAX_LABEL_CHARS), node.kind === "route");
      if (!Number.isFinite(h) || h < 8) h = node.kind === "route" ? 16 : 15;
      labelMetrics.set(node.id, { w: Math.ceil(w + 6), h: Math.ceil(h + 4) });
    });

    function syncPositions() {
      linkSelection.attr("x1", (l) => l.source.x ?? 0).attr("y1", (l) => l.source.y ?? 0).attr("x2", (l) => l.target.x ?? 0).attr("y2", (l) => l.target.y ?? 0);
      nodeSelection.attr("cx", (n) => n.x ?? 0).attr("cy", (n) => n.y ?? 0);
    }

    function renderLabelsAndStyles() {
      const hoveredId = hoverNodeIdRef.current;
      const selId = selectedIdRef.current;
      const activeKind = kindFocusRef.current;
      const focusId = hoveredId ?? (selId && nodeMap.has(selId) ? selId : null);
      const focusNeighbors = focusId ? prepared.adjacency.get(focusId) ?? new Set<string>() : null;

      nodeSelection
        .classed("is-selected", (n) => n.id === selId)
        .style("stroke", (n) => (n.id === hoveredId ? "var(--accent-cyan, #38bdf8)" : n.id === selId ? "var(--accent-champagne, #c9b896)" : "rgba(7, 9, 13, 0.92)"))
        .style("stroke-width", (n) => (n.id === selId || n.id === hoveredId ? "2.4px" : "1.5px"))
        .style("filter", (n) => (n.id === hoveredId ? "drop-shadow(0 0 8px rgba(56, 189, 248, 0.45))" : n.id === selId ? "drop-shadow(0 0 8px rgba(201, 184, 150, 0.45))" : "none"))
        .style("opacity", (n) => {
          if (hoveredId) return n.id === hoveredId || focusNeighbors?.has(n.id) ? 1 : 0.25;
          if (activeKind) return n.kind === activeKind ? 1 : 0.25;
          return !focusId || n.id === focusId || focusNeighbors?.has(n.id) ? 1 : 0.25;
        });

      linkSelection
        .attr("stroke", (l) => relationColor(l.rel))
        .attr("stroke-width", (l) => (focusId && (l.source.id === focusId || l.target.id === focusId) ? relationWeight(l.rel) + 0.8 : relationWeight(l.rel)))
        .style("stroke-opacity", (l) => {
          if (hoveredId) return l.source.id === hoveredId || l.target.id === hoveredId ? 0.92 : 0.1;
          if (activeKind) return l.source.kind === activeKind || l.target.kind === activeKind ? 0.72 : 0.1;
          return !focusId ? 0.45 : l.source.id === focusId || l.target.id === focusId ? 0.88 : 0.12;
        });

      const circles = visNodes.map((n) => ({
        id: n.id, x: currentTransform.applyX(n.x ?? 0), y: currentTransform.applyY(n.y ?? 0), r: Math.max(4, n.radius * currentTransform.k),
      }));

      const candidates: LabelCandidateInput[] = visNodes.map((n) => {
        const metrics = labelMetrics.get(n.id) ?? { w: 96, h: 18 };
        let tier: 0 | 1 | 2 = 2;
        let priority = n.computedDegree;
        if (n.id === hoveredId) { tier = 0; priority = 10000; }
        else if (n.id === selId) { tier = 0; priority = 9000; }
        else if (n.kind === "route") { tier = 0; priority = 8000 + n.computedDegree; }
        else if (focusNeighbors?.has(n.id) || n.contested || topWorkIds.has(n.id)) {
          tier = 1;
          priority = (focusNeighbors?.has(n.id) ? 500 : 0) + (n.contested ? 200 : 0) + n.computedDegree;
        }
        return {
          id: n.id, screenX: currentTransform.applyX(n.x ?? 0), screenY: currentTransform.applyY(n.y ?? 0),
          screenRadius: Math.max(4, n.radius * currentTransform.k), width: metrics.w, height: metrics.h, tier, priority,
        };
      });

      const placements = placeGraphLabels(candidates, circles, { width, height });
      labelSelection.each(function applyPlacement(node) {
        const el = d3.select(this);
        const placed = placements.get(node.id);
        if (!placed || !placed.visible) {
          el.attr("data-label-hidden", "true").attr("visibility", "hidden").style("display", "none").style("opacity", 0);
          return;
        }
        const isFocused = !focusId || node.id === focusId || Boolean(focusNeighbors?.has(node.id)) || (activeKind ? node.kind === activeKind : false);
        const fill = node.id === hoveredId ? "var(--accent-cyan, #38bdf8)" : node.id === selId || node.kind === "route" ? "var(--accent-champagne, #c9b896)" : "var(--text-primary, #f1f5f9)";
        el.attr("data-label-hidden", "false").attr("data-label-tier", String(placed.tier)).attr("visibility", "visible")
          .attr("text-anchor", placed.anchor).attr("x", placed.x).attr("y", placed.y)
          .style("display", "block").style("fill", fill).style("opacity", isFocused ? 0.96 : 0.35);
      });
    }

    const zoomBehavior = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.35, 3.8])
      .on("zoom", (event) => {
        currentTransform = event.transform;
        worldLayer.attr("transform", currentTransform.toString());
        renderLabelsAndStyles();
      });

    zoomApiRef.current = {
      zoomBy: (factor: number) => void svg.transition().duration(160).call(zoomBehavior.scaleBy, factor),
      fit: () => void svg.transition().duration(180).call(zoomBehavior.transform, computeFitTransform(visNodes, width, height)),
    };

    refreshVisualsRef.current = renderLabelsAndStyles;
    syncPositions();
    svg.call(zoomBehavior);
    svg.call(zoomBehavior.transform, currentTransform);
    simulation.on("tick", () => {
      syncPositions();
      renderLabelsAndStyles();
    });

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver((entries) => {
            const rect = entries[0]?.contentRect;
            if (!rect || rect.width < 40 || rect.height < 40) return;
            width = rect.width;
            height = rect.height;
            svg.attr("viewBox", `0 0 ${width} ${height}`);
            renderLabelsAndStyles();
          })
        : null;
    resizeObserver?.observe(svgEl);

    return () => {
      resizeObserver?.disconnect();
      svg.on(".zoom", null);
      zoomApiRef.current = null;
      refreshVisualsRef.current = null;
      simulation.stop();
    };
  }, [graph.edges, prepared, onSelectNode]);

  return (
    <div ref={frameRef} className="graph-frame" style={FRAME_STYLE}>
      {graph.nodes.length === 0 && (
        <div className="empty-state" style={EMPTY_STYLE}>
          No nodes match the current filters.
        </div>
      )}
      <svg ref={svgRef} id="graph-svg" aria-label="knowledge graph canvas" />
      <div className="graph-zoom-controls" style={ZOOM_DOCK_STYLE}>
        <button type="button" aria-label="Zoom in" onClick={() => zoomApiRef.current?.zoomBy(1.25)} style={ZOOM_BTN_STYLE}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomApiRef.current?.zoomBy(0.8)} style={ZOOM_BTN_STYLE}>−</button>
        <button type="button" aria-label="Fit graph" onClick={() => zoomApiRef.current?.fit()} style={{ ...ZOOM_BTN_STYLE, padding: "0 8px", width: "auto" }}>Fit</button>
      </div>
      {tooltip && (
        <div
          className="graph-tooltip"
          role="status"
          style={{
            ...TOOLTIP_STYLE,
            left: Math.min(Math.max(12, tooltip.x + 14), (frameRef.current?.clientWidth ?? 600) - 270),
            top: Math.max(12, tooltip.y - 12),
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 4, fontFamily: "var(--font-mono, monospace)", fontSize: 10, color: KIND_COLORS[tooltip.node.kind] ?? "#c9b896", textTransform: "uppercase" }}>
            <span>{tooltip.node.kind.replace(/_/g, " ")}</span>
            <span style={{ color: "var(--text-muted, #94a3b8)", fontVariantNumeric: "tabular-nums" }}>
              {tooltip.edgeCount} link{tooltip.edgeCount === 1 ? "" : "s"}
            </span>
          </div>
          <div style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.35, color: "var(--text-primary, #f1f5f9)", wordBreak: "break-word" }}>
            {tooltip.node.label}
          </div>
        </div>
      )}
    </div>
  );
}

const FRAME_STYLE: React.CSSProperties = {
  backgroundColor: "var(--bg-canvas, #07090d)",
  backgroundImage: "radial-gradient(rgba(148, 163, 184, 0.11) 1px, transparent 1px)",
  backgroundSize: "24px 24px",
};
const EMPTY_STYLE: React.CSSProperties = {
  background: "var(--bg-surface, #0d1117)",
  border: "1px solid var(--border-hairline, rgba(148, 163, 184, 0.14))",
  color: "var(--text-muted, #94a3b8)",
};
const ZOOM_DOCK_STYLE: React.CSSProperties = {
  position: "absolute", top: 10, right: 10, display: "inline-flex", gap: 4, padding: 4, zIndex: 4,
  background: "var(--bg-glass, rgba(13, 17, 23, 0.86))", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)",
  border: "1px solid var(--border-hairline, rgba(148, 163, 184, 0.14))", borderRadius: 8,
};
const ZOOM_BTN_STYLE: React.CSSProperties = {
  width: 24, height: 24, display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: 5,
  background: "var(--bg-elevated, #131922)", border: "1px solid var(--border-hairline, rgba(148, 163, 184, 0.14))",
  color: "var(--text-secondary, #cbd5e1)", fontFamily: "var(--font-mono, monospace)", fontSize: 11, cursor: "pointer",
};
const TOOLTIP_STYLE: React.CSSProperties = {
  position: "absolute", maxWidth: 260, padding: "8px 11px", pointerEvents: "none", zIndex: 8, borderRadius: 8,
  background: "var(--bg-glass, rgba(13, 17, 23, 0.92))", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)",
  border: "1px solid var(--border-strong, rgba(201, 184, 150, 0.34))", boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
};

function computeFitTransform(nodes: GraphVisNode[], width: number, height: number): d3.ZoomTransform {
  if (nodes.length === 0) return d3.zoomIdentity;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const n of nodes) {
    const x = n.x ?? width / 2;
    const y = n.y ?? height / 2;
    if (x - n.radius < minX) minX = x - n.radius;
    if (x + n.radius > maxX) maxX = x + n.radius;
    if (y - n.radius < minY) minY = y - n.radius;
    if (y + n.radius > maxY) maxY = y + n.radius;
  }
  const usableW = Math.max(160, width - 176);
  const usableH = Math.max(140, height - 138);
  const scale = Math.min(1.15, Math.max(0.45, Math.min(usableW / Math.max(120, maxX - minX), usableH / Math.max(120, maxY - minY))));
  return d3.zoomIdentity.translate(width / 2 - ((minX + maxX) / 2) * scale, 52 + usableH / 2 - ((minY + maxY) / 2) * scale).scale(scale);
}

function boxesIntersect(a: Aabb, b: Aabb): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

function estimateLabelWidth(text: string, bold: boolean): number {
  let px = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    px += code > 0x2e80 ? 12 : code >= 65 && code <= 90 ? 7.6 : 6.4;
  }
  return Math.ceil(px * (bold ? 1.08 : 1) + 8);
}

export function truncateLabel(text: string, max = MAX_LABEL_CHARS): string {
  return !text ? "" : text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function isRefuteRelation(rel: string): boolean {
  const lower = rel.toLowerCase();
  return ["contradict", "refute", "contest", "pitfall", "risky", "warn"].some((tok) => lower.includes(tok));
}

function relationWeight(rel: string): number {
  if (["belongs_to_route", "belongs_to_family", "uses_technique"].includes(rel)) return 1.45;
  if (["supports", "transferable_to", "implements_idea", "informs"].includes(rel)) return 1.2;
  return 0.95;
}

function relationColor(rel: string): string {
  const lower = rel.toLowerCase();
  if (isRefuteRelation(lower)) return "#f87171";
  if (["support", "confirm", "transfer", "implement", "inform"].some((tok) => lower.includes(tok))) return "#34d399";
  if (lower.includes("route")) return "#c9b896";
  if (["extend", "compare", "depend"].some((tok) => lower.includes(tok))) return "#38bdf8";
  return "rgba(148, 163, 184, 0.48)";
}
