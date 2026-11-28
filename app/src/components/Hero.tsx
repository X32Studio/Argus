import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { decisionBoardPath } from "../lib/records";

export type HeroView = "dashboard" | "decisions" | "report";

export type TopicChromeMeta = {
  name: string;
  archetype?: string;
  engineMode?: string;
  contestedCount: number;
};

export function useTopicChromeMeta(slug: string): TopicChromeMeta {
  const [meta, setMeta] = useState<TopicChromeMeta>({ name: slug, contestedCount: 0 });

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [indexRes, boardRes] = await Promise.allSettled([
        fetch("/topics/_index.json"),
        fetch(decisionBoardPath(slug)),
      ]);
      let name = slug;
      let archetype: string | undefined;
      let engineMode: string | undefined;
      let contestedCount = 0;

      if (indexRes.status === "fulfilled" && indexRes.value.ok) {
        try {
          const payload = (await indexRes.value.json()) as {
            topics: Array<{ slug: string; name?: string; archetype?: string; engine_mode?: string }>;
          };
          const found = payload.topics.find((item) => item.slug === slug);
          if (found) {
            name = found.name || slug;
            archetype = found.archetype;
            engineMode = found.engine_mode;
          }
        } catch {
          name = slug;
        }
      }

      if (boardRes.status === "fulfilled" && boardRes.value.ok) {
        try {
          const board = (await boardRes.value.json()) as {
            archetype?: string;
            engine_mode?: string;
            claims?: Array<{ verdict?: string; conflict?: boolean }>;
          };
          if (!archetype && board.archetype) archetype = board.archetype;
          if (!engineMode && board.engine_mode) engineMode = board.engine_mode;
          contestedCount = (board.claims ?? []).filter(
            (claim) => claim.conflict || claim.verdict === "contested",
          ).length;
        } catch {
          contestedCount = 0;
        }
      }

      if (!cancelled) setMeta({ name, archetype, engineMode, contestedCount });
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  return meta;
}

export type HeroProps = {
  slug: string;
  current: HeroView;
  topicName?: string;
  archetype?: string;
  engineMode?: string;
  totalWorks: number;
  deepCount: number;
  totalRoutes: number;
  contestedCount: number;
  updatedAt?: string | null;
  isLoading?: boolean;
  isError?: boolean;
  activityOpen: boolean;
  activityCount: number;
  unreadCount: number;
  blockedCount: number;
  onToggleActivity: () => void;
};

export function Hero(props: HeroProps) {
  const title = props.topicName?.trim() || props.slug;
  const statusClass = props.isError ? "is-error" : props.isLoading ? "is-syncing" : "";
  const statusTitle = buildStatusTitle(props.updatedAt, props.isLoading, props.isError);
  const badgeCount = props.unreadCount > 0 ? props.unreadCount : props.activityCount;

  return (
    <header className="top-chrome" data-view={props.current}>
      <div className="top-chrome-left">
        <Link to="/" className="top-chrome-brand" title="Back to Argus Intelligence Hub">
          <svg className="brand-ring" width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <circle cx="9" cy="9" r="7" stroke="currentColor" strokeWidth="1.5" />
            <circle cx="9" cy="9" r="2.5" fill="var(--accent-cyan)" />
          </svg>
          <span>Argus</span>
        </Link>
        <span className="top-chrome-sep" aria-hidden="true">/</span>
        <span className="top-chrome-topic" title={title}>
          {title}
        </span>
        {(props.archetype || props.engineMode) && (
          <span className="top-chrome-badges">
            {props.archetype && <span className="meta-pill is-cyan">{props.archetype}</span>}
            {props.engineMode && <span className="meta-pill is-champagne">{props.engineMode}</span>}
          </span>
        )}
      </div>

      <nav className="top-chrome-tabs" role="tablist" aria-label="Workspace views">
        <Link
          to={`/t/${props.slug}`}
          role="tab"
          aria-selected={props.current === "dashboard"}
          className={`top-chrome-tab ${props.current === "dashboard" ? "is-active" : ""}`}
        >
          Graph
        </Link>
        <Link
          to={`/t/${props.slug}/decisions`}
          role="tab"
          aria-selected={props.current === "decisions"}
          className={`top-chrome-tab ${props.current === "decisions" ? "is-active" : ""}`}
        >
          Decision Board
        </Link>
        <Link
          to={`/t/${props.slug}/report`}
          role="tab"
          aria-selected={props.current === "report"}
          className={`top-chrome-tab ${props.current === "report" ? "is-active" : ""}`}
        >
          Synthesis Report
        </Link>
      </nav>

      <div className="top-chrome-right">
        <div className="top-chrome-telemetry" title={statusTitle}>
          <span className={`status-indicator ${statusClass}`} aria-hidden="true" />
          <span><strong>{props.totalWorks}</strong> works</span>
          <span className="telemetry-dot" aria-hidden="true">·</span>
          <span><strong>{props.deepCount}</strong> deep</span>
          <span className="telemetry-dot" aria-hidden="true">·</span>
          <span><strong>{props.totalRoutes}</strong> routes</span>
        </div>

        {props.contestedCount > 0 && (
          <span className="meta-pill is-crimson" title="Active contested claims">
            {props.contestedCount} contested
          </span>
        )}

        <button
          type="button"
          className={`activity-toggle ${props.activityOpen ? "is-open" : ""} ${props.blockedCount > 0 ? "is-blocked" : ""}`}
          onClick={props.onToggleActivity}
          aria-expanded={props.activityOpen}
          aria-controls="activity-drawer"
        >
          <span>Activity</span>
          <span
            className={`activity-toggle-count ${props.blockedCount > 0 ? "is-blocked" : props.unreadCount > 0 ? "is-unread" : ""}`}
          >
            {badgeCount > 99 ? "99+" : badgeCount}
          </span>
        </button>
      </div>
    </header>
  );
}

function buildStatusTitle(updatedAt?: string | null, isLoading?: boolean, isError?: boolean) {
  const state = isError ? "Offline" : isLoading ? "Syncing" : "Live";
  if (!updatedAt) return `${state} · awaiting first cycle`;
  const parsed = new Date(updatedAt);
  if (Number.isNaN(parsed.getTime())) return `${state} · ${updatedAt}`;
  return `${state} · updated ${parsed.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}
