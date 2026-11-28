import { useEffect, useMemo, useRef, useState } from "react";

import { useNotices } from "../hooks/useNotices";
import { NOTICE_RENDER_LIMIT, type NoticeEntry, type NoticeLevel } from "../lib/notices";

const LEVEL_LABEL: Record<NoticeLevel, string> = {
  info: "info",
  attention: "attention",
  blocked: "blocked",
};

const SEEN_KEY = "argus-activity-drawer-seen-count";
const ORIGINAL_TITLE = typeof document !== "undefined" ? document.title : "";

export type ActivityState = {
  entries: NoticeEntry[];
  unreadCount: number;
  blockedCount: number;
};

export function useActivityState(slug: string | null, open: boolean): ActivityState {
  const entries = useNotices(slug);
  const [seenCount, setSeenCount] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem(SEEN_KEY);
      const parsed = raw ? parseInt(raw, 10) : 0;
      return Number.isFinite(parsed) ? parsed : 0;
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    if (!open) return;
    setSeenCount(entries.length);
    try {
      window.localStorage.setItem(SEEN_KEY, String(entries.length));
    } catch {
      return;
    }
  }, [open, entries.length]);

  const unreadCount = Math.max(0, entries.length - seenCount);
  const blockedCount = useMemo(
    () => entries.slice(seenCount).filter((entry) => entry.level === "blocked").length,
    [entries, seenCount],
  );

  const lastBlockedRef = useRef<number>(0);
  useEffect(() => {
    const blockedTotal = entries.filter((entry) => entry.level === "blocked").length;
    if (blockedTotal === 0 || blockedCount === 0 || lastBlockedRef.current === blockedTotal) return;
    lastBlockedRef.current = blockedTotal;

    let toggled = false;
    const intervalId = window.setInterval(() => {
      document.title = toggled ? ORIGINAL_TITLE : "[!] Argus needs attention";
      toggled = !toggled;
    }, 1000);
    const timeoutId = window.setTimeout(() => {
      window.clearInterval(intervalId);
      document.title = ORIGINAL_TITLE;
    }, 30000);

    return () => {
      window.clearInterval(intervalId);
      window.clearTimeout(timeoutId);
      document.title = ORIGINAL_TITLE;
    };
  }, [entries, blockedCount]);

  return { entries, unreadCount, blockedCount };
}

type ActivityRailProps = {
  open: boolean;
  entries: NoticeEntry[];
  onClose: () => void;
};

export function ActivityRail({ open, entries, onClose }: ActivityRailProps) {
  const [levelFilter, setLevelFilter] = useState<"all" | NoticeLevel>("all");

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const rendered = useMemo(() => {
    const filtered = levelFilter === "all" ? entries : entries.filter((entry) => entry.level === levelFilter);
    return filtered.slice(-NOTICE_RENDER_LIMIT).reverse();
  }, [entries, levelFilter]);

  if (!open) return null;

  return (
    <>
      <div className="activity-backdrop" onClick={onClose} aria-hidden="true" />
      <aside id="activity-drawer" className="activity-drawer" aria-label="Argus activity drawer">
        <div className="activity-rail-header">
          <span className="activity-rail-title">Activity Feed</span>
          <span className="activity-rail-count">{entries.length}</span>
          <button
            type="button"
            className="activity-rail-collapse"
            onClick={onClose}
            aria-label="Close activity drawer"
          >
            ×
          </button>
        </div>

        <div className="activity-rail-filters" role="group" aria-label="Filter notices">
          {(["all", "info", "attention", "blocked"] as const).map((level) => (
            <button
              key={level}
              type="button"
              className={`filter-chip ${levelFilter === level ? "is-active" : ""}`}
              onClick={() => setLevelFilter(level)}
            >
              {level}
            </button>
          ))}
        </div>

        <div className="activity-rail-body">
          {rendered.length === 0 ? (
            <p className="activity-rail-empty">
              No matching activity yet. Loop milestones, JEV routing notices, and disambiguation probes appear here as they emit.
            </p>
          ) : (
            <ul className="activity-rail-list">
              {rendered.map((entry, index) => (
                <NoticeItem key={`${entry.ts}-${index}`} entry={entry} />
              ))}
            </ul>
          )}
        </div>
      </aside>
    </>
  );
}

function NoticeItem({ entry }: { entry: NoticeEntry }) {
  return (
    <li className={`activity-rail-item is-${entry.level}`}>
      <div className="activity-rail-meta">
        <span className="activity-rail-time">{formatTime(entry.ts)}</span>
        <span className={`activity-rail-level is-${entry.level}`}>{LEVEL_LABEL[entry.level]}</span>
        <span className="activity-rail-source">{entry.source}</span>
        {entry.cycle !== null && <span className="activity-rail-cycle">c{entry.cycle}</span>}
      </div>
      <p className="activity-rail-text">{entry.text}</p>
    </li>
  );
}

function formatTime(iso: string): string {
  try {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return iso.slice(11, 19);
    const h = String(parsed.getHours()).padStart(2, "0");
    const m = String(parsed.getMinutes()).padStart(2, "0");
    const s = String(parsed.getSeconds()).padStart(2, "0");
    return `${h}:${m}:${s}`;
  } catch {
    return iso;
  }
}
