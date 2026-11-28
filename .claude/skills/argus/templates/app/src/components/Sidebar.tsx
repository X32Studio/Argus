import type { GraphNode } from "../lib/types";

type SidebarProps = {
  routes: GraphNode[];
  activeRouteId: string | null;
  routeMeta: Record<string, { works: number; techniques: number }>;
  onSelectRoute: (routeId: string) => void;
};

export function Sidebar(props: SidebarProps) {
  return (
    <aside className="pane">
      <div className="pane-header">
        <p className="pane-title">Routes</p>
        <span className="pane-aux" style={{ fontVariantNumeric: "tabular-nums" }}>
          {props.routes.length} bucket{props.routes.length === 1 ? "" : "s"}
        </span>
      </div>
      <div className="pane-body">
        <div className="routes-list">
          {props.routes.map((route, idx) => {
            const meta = props.routeMeta[route.id] ?? { works: 0, techniques: 0 };
            const isActive = route.id === props.activeRouteId;
            const subtitle =
              meta.techniques > 0
                ? `${meta.techniques} technique${meta.techniques === 1 ? "" : "s"} linked`
                : `${meta.works} work${meta.works === 1 ? "" : "s"} indexed`;

            return (
              <button
                key={route.id}
                type="button"
                className={`route-row ${isActive ? "is-active" : ""}`}
                onClick={() => props.onSelectRoute(route.id)}
                style={{
                  background: isActive ? "var(--bg-elevated, #131922)" : "transparent",
                  color: isActive
                    ? "var(--text-primary, #f1f5f9)"
                    : "var(--text-secondary, #cbd5e1)",
                  border: `1px solid ${
                    isActive
                      ? "var(--border-strong, rgba(201, 184, 150, 0.34))"
                      : "transparent"
                  }`,
                  boxShadow: isActive
                    ? "inset 2px 0 0 var(--accent-champagne, #c9b896)"
                    : "none",
                }}
              >
                <span
                  className="route-index"
                  style={{
                    fontVariantNumeric: "tabular-nums",
                    color: isActive
                      ? "var(--accent-champagne, #c9b896)"
                      : "var(--text-muted, #94a3b8)",
                  }}
                >
                  {String(idx + 1).padStart(2, "0")}
                </span>
                <span className="route-body">
                  <span
                    className="route-name"
                    style={{
                      display: "-webkit-box",
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                      whiteSpace: "normal",
                      lineHeight: 1.38,
                      fontSize: 13,
                      fontWeight: isActive ? 600 : 500,
                    }}
                  >
                    {stripRoutePrefix(route.label)}
                  </span>
                  <span
                    className="route-meta"
                    style={{
                      color: "var(--text-muted, #94a3b8)",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {subtitle}
                  </span>
                </span>
                <span
                  className="route-count"
                  style={{
                    fontVariantNumeric: "tabular-nums",
                    color: isActive
                      ? "var(--accent-champagne, #c9b896)"
                      : "var(--text-muted, #94a3b8)",
                    background: isActive
                      ? "rgba(201, 184, 150, 0.14)"
                      : "var(--bg-canvas, #07090d)",
                    border: `1px solid ${
                      isActive
                        ? "rgba(201, 184, 150, 0.36)"
                        : "var(--border-hairline, rgba(148, 163, 184, 0.12))"
                    }`,
                  }}
                >
                  {meta.works}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

function stripRoutePrefix(label: string) {
  return label.replace(/^\s*route\s*\d+\s*[:\-–]\s*/i, "").trim();
}
