import { useState } from "react";

import { KIND_COLORS } from "./GraphCanvas";

const LEGEND_ORDER = ["route", "work", "technique", "transferable_idea", "pitfall"];

const EDGE_SEMANTICS = [
  { key: "support", label: "support", color: "var(--accent-emerald, #34d399)" },
  { key: "refute", label: "refute", color: "var(--accent-crimson, #f87171)" },
  { key: "route", label: "route", color: "var(--accent-champagne, #c9b896)" },
  { key: "extends", label: "extends", color: "var(--accent-cyan, #38bdf8)" },
];

export type LegendProps = {
  kinds?: string[];
  activeKinds?: Set<string>;
  onToggleKind?: (kind: string) => void;
};

export function Legend(props: LegendProps) {
  const [focusedKind, setFocusedKind] = useState<string | null>(null);
  const kinds = props.kinds && props.kinds.length > 0 ? props.kinds : LEGEND_ORDER;

  function handleChipClick(kind: string) {
    if (props.onToggleKind) {
      props.onToggleKind(kind);
      return;
    }
    const next = focusedKind === kind ? null : kind;
    setFocusedKind(next);
    window.dispatchEvent(new CustomEvent("argus:graph-kind-focus", { detail: { kind: next } }));
  }

  return (
    <div
      className="graph-legend graph-filter-dock"
      role="toolbar"
      aria-label="Graph legend and kind filter dock"
      style={{
        position: "absolute",
        left: "50%",
        right: "auto",
        bottom: 12,
        transform: "translateX(-50%)",
        width: "max-content",
        maxWidth: "calc(100% - 32px)",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        padding: "6px 10px",
        background: "var(--bg-glass, rgba(13, 17, 23, 0.86))",
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
        border: "1px solid var(--border-hairline, rgba(148, 163, 184, 0.14))",
        borderRadius: 10,
        pointerEvents: "auto",
        zIndex: 5,
      }}
    >
      {kinds.map((kind) => {
        const isControlledActive = props.activeKinds ? props.activeKinds.has(kind) : false;
        const isFocused = focusedKind === kind;
        const isHighlighted = props.activeKinds ? isControlledActive : isFocused;
        const accentColor =
          kind === "work" ? "var(--accent-cyan, #38bdf8)" : "var(--accent-champagne, #c9b896)";
        const activeBg =
          kind === "work" ? "rgba(56, 189, 248, 0.14)" : "rgba(201, 184, 150, 0.14)";
        const activeBorder =
          kind === "work" ? "rgba(56, 189, 248, 0.42)" : "rgba(201, 184, 150, 0.42)";

        return (
          <button
            key={kind}
            type="button"
            className={`graph-legend-row graph-dock-chip ${isHighlighted ? "is-active" : ""}`}
            aria-pressed={isHighlighted}
            onClick={() => handleChipClick(kind)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "3px 9px",
              borderRadius: 999,
              background: isHighlighted ? activeBg : "var(--bg-elevated, #131922)",
              border: `1px solid ${
                isHighlighted ? activeBorder : "var(--border-hairline, rgba(148, 163, 184, 0.14))"
              }`,
              color: isHighlighted ? accentColor : "var(--text-muted, #94a3b8)",
              fontFamily: "var(--font-mono, 'JetBrains Mono', monospace)",
              fontSize: 10.5,
              fontWeight: isHighlighted ? 600 : 500,
              lineHeight: 1.3,
              whiteSpace: "nowrap",
              cursor: "pointer",
              transition: "background 150ms ease, border-color 150ms ease, color 150ms ease",
            }}
          >
            <span
              className="graph-legend-swatch"
              style={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                background: KIND_COLORS[kind] ?? "var(--text-muted, #94a3b8)",
                flexShrink: 0,
              }}
            />
            <span>{kind.replace(/_/g, " ")}</span>
          </button>
        );
      })}

      <span
        aria-hidden="true"
        style={{
          width: 1,
          height: 14,
          background: "var(--border-hairline, rgba(148, 163, 184, 0.16))",
          margin: "0 2px",
          flexShrink: 0,
        }}
      />

      {EDGE_SEMANTICS.map((edge) => (
        <span
          key={edge.key}
          className="graph-dock-chip"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            padding: "3px 8px",
            borderRadius: 999,
            background: "var(--bg-elevated, #131922)",
            border: "1px solid var(--border-hairline, rgba(148, 163, 184, 0.12))",
            color: "var(--text-muted, #94a3b8)",
            fontFamily: "var(--font-mono, 'JetBrains Mono', monospace)",
            fontSize: 10,
            lineHeight: 1.3,
            whiteSpace: "nowrap",
          }}
        >
          <span
            style={{
              width: 10,
              height: 2,
              borderRadius: 2,
              background: edge.color,
              flexShrink: 0,
            }}
          />
          <span>{edge.label}</span>
        </span>
      ))}
    </div>
  );
}
