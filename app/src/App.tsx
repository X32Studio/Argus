import { useEffect, useMemo, useRef, useState } from "react";
import { Route, Routes, useParams } from "react-router-dom";

import { ActivityRail, useActivityState } from "./components/ActivityRail";
import { DecisionBoard } from "./components/DecisionBoard";
import { EmptyTopicView } from "./components/EmptyTopicView";
import { GraphCanvas } from "./components/GraphCanvas";
import { Hero, useTopicChromeMeta, type HeroView } from "./components/Hero";
import { Inspector } from "./components/Inspector";
import { Legend } from "./components/Legend";
import { ReportView } from "./components/ReportView";
import { RoutePane } from "./components/RoutePane";
import { Sidebar } from "./components/Sidebar";
import { TopicPicker } from "./components/TopicPicker";
import { useGraphData } from "./hooks/useGraphData";
import { useRouteRecords } from "./hooks/useRouteRecords";
import { useWorkMarkdown } from "./hooks/useWorkMarkdown";
import { useWorkRecord } from "./hooks/useWorkRecord";
import { summarizeGraph } from "./lib/graph";
import { computeVisibleGraph } from "./lib/graphView";
import type { GraphData, GraphNode, WorkRecord } from "./lib/types";
import { TopicProvider } from "./state/TopicContext";
import { createInitialUiState, selectNode } from "./state/uiState";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<TopicPicker />} />
      <Route path="/t/:slug" element={<TopicShell view="dashboard" />} />
      <Route path="/t/:slug/decisions" element={<TopicShell view="decisions" />} />
      <Route path="/t/:slug/report" element={<TopicShell view="report" />} />
      <Route path="*" element={<TopicPicker />} />
    </Routes>
  );
}

function TopicShell({ view }: { view: HeroView }) {
  const { slug } = useParams<{ slug: string }>();
  if (!slug) return <TopicPicker />;
  return (
    <TopicProvider slug={slug}>
      <TopicWorkspace slug={slug} view={view} />
    </TopicProvider>
  );
}

function TopicWorkspace({ slug, view }: { slug: string; view: HeroView }) {
  const { graph: liveGraph, isLoading, error } = useGraphData();
  const [activityOpen, setActivityOpen] = useState(false);
  const [routeDeepFallback, setRouteDeepFallback] = useState(0);
  const activity = useActivityState(slug, activityOpen);
  const chromeMeta = useTopicChromeMeta(slug);

  useEffect(() => {
    setActivityOpen(false);
  }, [slug]);

  const summary = useMemo(
    () => (liveGraph ? summarizeGraph(liveGraph) : { routeCount: 0, workCount: 0, techniqueCount: 0 }),
    [liveGraph],
  );
  const graphDeepCount = useMemo(
    () =>
      liveGraph
        ? liveGraph.nodes.filter(
            (node) => node.kind === "work" && (node as Record<string, unknown>).analysis_depth === "deep",
          ).length
        : 0,
    [liveGraph],
  );

  return (
    <div className="route-shell">
      <Hero
        slug={slug}
        current={view}
        topicName={chromeMeta.name}
        archetype={chromeMeta.archetype}
        engineMode={chromeMeta.engineMode}
        totalWorks={summary.workCount}
        deepCount={graphDeepCount > 0 ? graphDeepCount : routeDeepFallback}
        totalRoutes={summary.routeCount}
        contestedCount={chromeMeta.contestedCount}
        updatedAt={liveGraph?.updated_at ?? null}
        isLoading={isLoading}
        isError={Boolean(error)}
        activityOpen={activityOpen}
        activityCount={activity.entries.length}
        unreadCount={activity.unreadCount}
        blockedCount={activity.blockedCount}
        onToggleActivity={() => setActivityOpen((prev) => !prev)}
      />
      {view === "dashboard" && (
        <DashboardApp key={slug} liveGraph={liveGraph} isLoading={isLoading} error={error} onDeepFallbackChange={setRouteDeepFallback} />
      )}
      {view === "decisions" && <div className="page-scroll"><DecisionBoard /></div>}
      {view === "report" && <ReportView />}
      <ActivityRail open={activityOpen} entries={activity.entries} onClose={() => setActivityOpen(false)} />
    </div>
  );
}

function DashboardApp({
  liveGraph, isLoading, error, onDeepFallbackChange,
}: {
  liveGraph: GraphData | null; isLoading: boolean; error: string; onDeepFallbackChange: (count: number) => void;
}) {
  const [graphToRender, setGraphToRender] = useState<GraphData | null>(null);
  const [viewMode, setViewMode] = useState<"route" | "full">("route");
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<Set<string>>(new Set());
  const [relationFilter, setRelationFilter] = useState<Set<string>>(new Set());
  const [activeRouteId, setActiveRouteId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [recordTab, setRecordTab] = useState<"summary" | "markdown" | "json">("summary");
  const [middleWidth, setMiddleWidth] = useState<number>(readStoredWidth);
  const [isResizing, setIsResizing] = useState(false);
  const dragStart = useRef<{ x: number; w: number } | null>(null);

  useEffect(() => {
    if (liveGraph && (!graphToRender || graphToRender.nodes.length === 0)) setGraphToRender(liveGraph);
  }, [liveGraph, graphToRender]);

  useEffect(() => {
    try {
      window.localStorage.setItem("ks-middle-width", String(middleWidth));
    } catch {
      return;
    }
  }, [middleWidth]);

  useEffect(() => {
    if (!liveGraph || activeRouteId) return;
    const firstRoute = liveGraph.nodes.find((node) => node.kind === "route")?.id ?? null;
    const initial = createInitialUiState(firstRoute);
    setActiveRouteId(initial.activeRouteId);
    setSelectedNodeId(initial.selectedNodeId);
    setKindFilter(new Set(liveGraph.nodes.map((node) => node.kind)));
    setRelationFilter(new Set(liveGraph.edges.map((edge) => edge.rel)));
  }, [liveGraph, activeRouteId]);

  const graphDiff = useMemo(() => computeGraphDiff(liveGraph, graphToRender), [liveGraph, graphToRender]);
  const selectedNode = useMemo(
    () => liveGraph?.nodes.find((node) => node.id === selectedNodeId) ?? null,
    [liveGraph, selectedNodeId],
  );
  const activeRoute = useMemo(
    () => liveGraph?.nodes.find((node) => node.id === activeRouteId) ?? null,
    [liveGraph, activeRouteId],
  );

  const { record, isLoading: recordLoading, error: recordError } = useWorkRecord(selectedNodeId);
  const { markdown, isLoading: markdownLoading, error: markdownError } = useWorkMarkdown(
    selectedNodeId,
    recordTab === "markdown",
  );

  const visibleGraph = useMemo(() => {
    if (!graphToRender) return { nodes: [], edges: [], routeLabel: null };
    return computeVisibleGraph({
      graph: graphToRender,
      activeRouteId,
      selectedNodeId,
      viewMode,
      search,
      activeKinds: kindFilter.size ? kindFilter : new Set(graphToRender.nodes.map((node) => node.kind)),
      activeRelations: relationFilter.size ? relationFilter : new Set(graphToRender.edges.map((edge) => edge.rel)),
    });
  }, [activeRouteId, graphToRender, kindFilter, relationFilter, search, selectedNodeId, viewMode]);

  const routeMeta = useMemo(() => buildRouteMeta(liveGraph), [liveGraph]);
  const routeWorkIds = useMemo(() => routeWorkIdsFor(liveGraph, activeRouteId), [liveGraph, activeRouteId]);
  const routeRecords = useRouteRecords(routeWorkIds);
  const routes = useMemo(() => liveGraph?.nodes.filter((node) => node.kind === "route") ?? [], [liveGraph]);

  useEffect(() => {
    let deep = 0;
    routeRecords.forEach((rec) => {
      if (rec?.analysis_depth === "deep") deep += 1;
    });
    onDeepFallbackChange(deep);
  }, [routeRecords, onDeepFallbackChange]);

  function handleNodeSelect(node: GraphNode) {
    const next = selectNode({ activeRouteId, selectedNodeId }, node);
    setActiveRouteId(next.activeRouteId);
    setSelectedNodeId(next.selectedNodeId);
  }

  function handleReset() {
    if (!liveGraph) return;
    const firstRoute = liveGraph.nodes.find((node) => node.kind === "route")?.id ?? null;
    const initial = createInitialUiState(firstRoute);
    setViewMode("route");
    setSearch("");
    setActiveRouteId(initial.activeRouteId);
    setSelectedNodeId(initial.selectedNodeId);
    setKindFilter(new Set(liveGraph.nodes.map((node) => node.kind)));
    setRelationFilter(new Set(liveGraph.edges.map((edge) => edge.rel)));
    setRecordTab("summary");
  }

  if (!liveGraph && isLoading) {
    return (
      <div className="boot-shell">
        <div className="boot-card">
          <h1 className="boot-title">Loading intelligence workspace…</h1>
          <p className="boot-body">Fetching knowledge graph topology and per-work evidence records.</p>
        </div>
      </div>
    );
  }

  if (!liveGraph) {
    return (
      <div className="boot-shell">
        <div className="boot-card">
          <h1 className="boot-title">Graph unavailable</h1>
          <p className="boot-body">
            Unable to load the knowledge graph. Confirm <code>npm run sync-data</code> has completed and that{" "}
            <code>public/topics/&lt;slug&gt;/indexes/knowledge_graph.json</code> exists.
            {error ? <> — {error}</> : null}
          </p>
        </div>
      </div>
    );
  }

  if (liveGraph.nodes.length === 0) return <EmptyTopicView />;

  return (
    <div className="app-shell">
      <div
        className={`workspace ${isResizing ? "is-resizing" : ""}`}
        style={{ ["--middle-width" as unknown as string]: `${middleWidth}px` } as React.CSSProperties}
      >
        <Sidebar
          routes={routes}
          activeRouteId={activeRouteId}
          routeMeta={routeMeta}
          onSelectRoute={(routeId) => {
            const node = liveGraph.nodes.find((n) => n.id === routeId);
            if (node) handleNodeSelect(node);
          }}
        />

        <div className="middle-stack">
          <RoutePane
            graph={liveGraph}
            activeRoute={activeRoute}
            selectedNodeId={selectedNodeId}
            onSelectNode={handleNodeSelect}
            records={routeRecords}
          />
          <Inspector
            graph={liveGraph}
            selectedNode={selectedNode}
            activeRoute={activeRoute}
            record={record as WorkRecord | null}
            recordLoading={recordLoading}
            recordError={recordError}
            markdown={markdown}
            markdownLoading={markdownLoading}
            markdownError={markdownError}
            recordTab={recordTab}
            onTabChange={setRecordTab}
            onSelectNode={handleNodeSelect}
          />
        </div>

        <div
          className="col-divider"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize middle and graph columns"
          onPointerDown={(event) => {
            dragStart.current = { x: event.clientX, w: middleWidth };
            setIsResizing(true);
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!dragStart.current) return;
            setMiddleWidth(Math.max(280, Math.min(900, dragStart.current.w + (event.clientX - dragStart.current.x))));
          }}
          onPointerUp={(event) => {
            dragStart.current = null;
            setIsResizing(false);
            try {
              event.currentTarget.releasePointerCapture(event.pointerId);
            } catch {
              return;
            }
          }}
          onPointerCancel={() => {
            dragStart.current = null;
            setIsResizing(false);
          }}
        />

        <div className="pane graph-pane">
          <div className="pane-header">
            <p className="pane-title">Knowledge Graph</p>
            <span className="pane-aux">
              {visibleGraph.nodes.length} nodes · {visibleGraph.edges.length} edges
            </span>
            {graphDiff && (
              <button
                type="button"
                className="graph-refresh-badge"
                onClick={() => setGraphToRender(liveGraph)}
                title="Reflow the graph to include new works and edges"
              >
                <span className="graph-refresh-badge-dot" />
                <span className="graph-refresh-badge-text">
                  {graphDiff.newWorks > 0 && <><strong>{graphDiff.newWorks}</strong> new {graphDiff.newWorks === 1 ? "work" : "works"}</>}
                  {graphDiff.newWorks > 0 && graphDiff.newEdges > 0 && " · "}
                  {graphDiff.newEdges > 0 && <><strong>{graphDiff.newEdges}</strong> new {graphDiff.newEdges === 1 ? "edge" : "edges"}</>}
                </span>
                <span className="graph-refresh-badge-action">apply</span>
              </button>
            )}
          </div>
          <div className="pane-body pane-body-flush">
            {graphToRender && (
              <GraphCanvas
                graph={{ ...graphToRender, nodes: visibleGraph.nodes, edges: visibleGraph.edges }}
                selectedNodeId={selectedNodeId}
                onSelectNode={handleNodeSelect}
              />
            )}
            <Legend />
          </div>
        </div>
      </div>

      <FilterStrip
        search={search}
        onSearchChange={setSearch}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        kinds={[...new Set(liveGraph.nodes.map((node) => node.kind))]}
        activeKinds={kindFilter}
        onToggleKind={(kind) => setKindFilter((prev) => toggleInSet(prev, kind))}
        relations={[...new Set(liveGraph.edges.map((edge) => edge.rel))]}
        activeRelations={relationFilter}
        onToggleRelation={(rel) => setRelationFilter((prev) => toggleInSet(prev, rel))}
        onReset={handleReset}
      />
    </div>
  );
}

type FilterStripProps = {
  search: string;
  onSearchChange: (value: string) => void;
  viewMode: "route" | "full";
  onViewModeChange: (mode: "route" | "full") => void;
  kinds: string[];
  activeKinds: Set<string>;
  onToggleKind: (kind: string) => void;
  relations: string[];
  activeRelations: Set<string>;
  onToggleRelation: (rel: string) => void;
  onReset: () => void;
};

function FilterStrip(props: FilterStripProps) {
  const [showAllRels, setShowAllRels] = useState(false);
  const visibleRels = showAllRels ? props.relations : props.relations.slice(0, 6);

  return (
    <footer className="filter-strip" aria-label="Graph filter dock">
      <div className="search-box">
        <span className="search-icon">/</span>
        <input
          className="search-input"
          type="search"
          placeholder="Search nodes, labels, relations"
          value={props.search}
          onChange={(event) => props.onSearchChange(event.target.value)}
        />
      </div>

      <div className="filter-chips">
        <div className="filter-chip-group">
          <span className="filter-group-label">Kinds</span>
          {props.kinds.map((kind) => (
            <button key={kind} type="button" className={`filter-chip ${props.activeKinds.has(kind) ? "is-active" : ""}`} onClick={() => props.onToggleKind(kind)}>
              {kind.replace(/_/g, " ")}
            </button>
          ))}
        </div>
        <div className="filter-chip-group">
          <span className="filter-group-label">Edges</span>
          {visibleRels.map((rel) => (
            <button key={rel} type="button" className={`filter-chip is-edge ${props.activeRelations.has(rel) ? "is-active" : ""}`} onClick={() => props.onToggleRelation(rel)}>
              {rel.replace(/_/g, " ")}
            </button>
          ))}
          {props.relations.length > 6 && (
            <button type="button" className="filter-chip is-more" onClick={() => setShowAllRels((prev) => !prev)}>
              {showAllRels ? "fewer" : `+${props.relations.length - 6} more`}
            </button>
          )}
        </div>
      </div>

      <div className="filter-actions">
        <div className="mode-toggle">
          <button type="button" className={props.viewMode === "route" ? "is-active" : ""} onClick={() => props.onViewModeChange("route")}>Route</button>
          <button type="button" className={props.viewMode === "full" ? "is-active" : ""} onClick={() => props.onViewModeChange("full")}>Full</button>
        </div>
        <button type="button" className="reset-button" onClick={props.onReset}>Reset</button>
      </div>
    </footer>
  );
}

function readStoredWidth(): number {
  if (typeof window === "undefined") return 420;
  try {
    const parsed = parseInt(window.localStorage.getItem("ks-middle-width") ?? "", 10);
    if (Number.isFinite(parsed) && parsed >= 280 && parsed <= 900) return parsed;
  } catch { return 420; }
  return 420;
}

function computeGraphDiff(liveGraph: GraphData | null, graphToRender: GraphData | null) {
  if (!liveGraph || !graphToRender || liveGraph === graphToRender) return null;
  const renderedNodeIds = new Set(graphToRender.nodes.map((n) => n.id));
  const renderedEdgeKeys = new Set(graphToRender.edges.map((e) => `${e.src}|${e.dst}|${e.rel}`));
  const newNodes = liveGraph.nodes.filter((n) => !renderedNodeIds.has(n.id));
  const newEdges = liveGraph.edges.filter((e) => !renderedEdgeKeys.has(`${e.src}|${e.dst}|${e.rel}`));
  if (newNodes.length === 0 && newEdges.length === 0) return null;
  return { newWorks: newNodes.filter((n) => n.kind === "work").length, newNodes: newNodes.length, newEdges: newEdges.length };
}

function buildRouteMeta(liveGraph: GraphData | null) {
  if (!liveGraph) return {};
  const meta: Record<string, { works: number; techniques: number }> = {};
  const allKinds = new Set(liveGraph.nodes.map((node) => node.kind));
  const allRels = new Set(liveGraph.edges.map((edge) => edge.rel));
  liveGraph.nodes.filter((node) => node.kind === "route").forEach((route) => {
    const local = computeVisibleGraph({
      graph: liveGraph, activeRouteId: route.id, selectedNodeId: route.id, viewMode: "route",
      search: "", activeKinds: allKinds, activeRelations: allRels,
    }).nodes;
    meta[route.id] = {
      works: local.filter((node) => node.kind === "work").length,
      techniques: local.filter((node) => node.kind === "technique").length,
    };
  });
  return meta;
}

function routeWorkIdsFor(graph: GraphData | null | undefined, routeId: string | null): string[] {
  if (!graph || !routeId) return [];
  const ids = new Set<string>();
  graph.edges.forEach((edge) => {
    if (edge.src === routeId && edge.dst.startsWith("work:")) ids.add(edge.dst);
    else if (edge.dst === routeId && edge.src.startsWith("work:")) ids.add(edge.src);
  });
  return [...ids].sort();
}

function toggleInSet(set: Set<string>, key: string) {
  const next = new Set(set);
  if (next.has(key)) next.delete(key); else next.add(key);
  return next;
}
