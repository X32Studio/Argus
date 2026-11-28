import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { decisionBoardPath, graphPath } from "../lib/records";
import { REFRESH_INTERVAL_MS } from "../lib/refresh";
import type { GraphData } from "../lib/types";

type TopicMeta = {
  slug: string;
  name: string;
  description: string;
  archetype?: string;
  engine_mode?: string;
  status: string;
  created_at: string;
  accepted_at: string;
};

type TopicTelemetry = {
  works: number;
  deepReads: number;
  routes: number;
  contested: number;
  verifiedClaims: number;
  options: number;
  updatedAt: string | null;
};

type BoardSnippet = {
  options?: Array<{ id: string }>;
  claims?: Array<{ verdict?: string; conflict?: boolean }>;
  updated_at?: string;
};

const ARCHETYPE_FILTERS = ["all", "decision", "intel", "hunt", "research"] as const;

export function TopicPicker() {
  const [topics, setTopics] = useState<TopicMeta[]>([]);
  const [telemetryBySlug, setTelemetryBySlug] = useState<Record<string, TopicTelemetry>>({});
  const [search, setSearch] = useState("");
  const [archetypeFilter, setArchetypeFilter] = useState<(typeof ARCHETYPE_FILTERS)[number]>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function fetchOnce(isInitial: boolean) {
      try {
        const res = await fetch("/topics/_index.json");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = (await res.json()) as { topics: TopicMeta[] };
        if (cancelled) return;
        setTopics(payload.topics);
        setError("");

        const statsEntries = await Promise.all(
          payload.topics
            .filter((topic) => topic.status === "accepted")
            .map(async (topic) => [topic.slug, await loadTopicTelemetry(topic.slug)] as const),
        );
        if (cancelled) return;
        setTelemetryBySlug(Object.fromEntries(statsEntries));
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "unknown error");
      } finally {
        if (!cancelled && isInitial) setLoading(false);
      }
    }

    fetchOnce(true);
    const id = window.setInterval(() => fetchOnce(false), REFRESH_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  const accepted = useMemo(() => topics.filter((topic) => topic.status === "accepted"), [topics]);
  const drafts = useMemo(() => topics.filter((topic) => topic.status !== "accepted"), [topics]);

  const filteredAccepted = useMemo(() => {
    const query = search.trim().toLowerCase();
    return accepted.filter((topic) => {
      const archetype = (topic.archetype ?? "research").toLowerCase();
      if (archetypeFilter !== "all" && archetype !== archetypeFilter) return false;
      if (!query) return true;
      return (
        topic.name.toLowerCase().includes(query) ||
        topic.slug.toLowerCase().includes(query) ||
        topic.description.toLowerCase().includes(query)
      );
    });
  }, [accepted, archetypeFilter, search]);

  const totals = useMemo(() => {
    return Object.values(telemetryBySlug).reduce(
      (acc, item) => ({
        works: acc.works + item.works,
        verifiedClaims: acc.verifiedClaims + item.verifiedClaims,
        contested: acc.contested + item.contested,
      }),
      { works: 0, verifiedClaims: 0, contested: 0 },
    );
  }, [telemetryBySlug]);

  return (
    <div className="topic-picker-scroll">
      <div className="topic-picker">
        <header className="hub-masthead">
          <div>
            <div className="topic-picker-brand">
              <svg className="brand-ring" width="20" height="20" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                <circle cx="9" cy="9" r="7" stroke="currentColor" strokeWidth="1.5" />
                <circle cx="9" cy="9" r="2.5" fill="var(--accent-cyan)" />
              </svg>
              <span>X32 · Argus 2.0 Intelligence Workbench</span>
            </div>
            <h1 className="topic-picker-title">Decision &amp; Research Dossiers</h1>
            <p className="topic-picker-sub">
              Persistent deep exploration, collision-free temporal knowledge graphs, and calibrated multi-layer JEV decision boards.
            </p>
          </div>

          <div className="hub-telemetry-strip" aria-label="Corpus summary">
            <div className="hub-metric-card">
              <span className="hub-metric-label">Active Topics</span>
              <strong className="hub-metric-value is-champagne">{accepted.length}</strong>
            </div>
            <div className="hub-metric-card">
              <span className="hub-metric-label">Indexed Works</span>
              <strong className="hub-metric-value">{totals.works}</strong>
            </div>
            <div className="hub-metric-card">
              <span className="hub-metric-label">JEV Claims</span>
              <strong className="hub-metric-value is-cyan">{totals.verifiedClaims}</strong>
            </div>
            <div className="hub-metric-card">
              <span className="hub-metric-label">Contested</span>
              <strong className={`hub-metric-value ${totals.contested > 0 ? "is-crimson" : ""}`}>
                {totals.contested}
              </strong>
            </div>
          </div>
        </header>

        {!loading && !error && accepted.length > 0 && (
          <div className="hub-controls">
            <div className="search-box hub-search">
              <span className="search-icon">/</span>
              <input
                className="search-input"
                type="search"
                placeholder="Filter dossiers by title, slug, or thesis"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>

            <div className="hub-archetype-filters" role="group" aria-label="Filter by archetype">
              {ARCHETYPE_FILTERS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className={`filter-chip ${archetypeFilter === kind ? "is-active" : ""}`}
                  onClick={() => setArchetypeFilter(kind)}
                >
                  {kind === "all" ? "All archetypes" : kind.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        )}

        {loading && <div className="topic-picker-loading">Loading intelligence dossiers…</div>}

        {error && (
          <div className="topic-picker-error">
            <strong>Unable to load /topics/_index.json</strong>
            <span>{error}</span>
            <span className="topic-picker-hint">
              Run <code>npm run sync-data</code> or verify at least one topic exists under <code>topics/</code>.
            </span>
          </div>
        )}

        {!loading && !error && accepted.length === 0 && drafts.length === 0 && (
          <div className="topic-picker-empty">
            <strong>No active dossiers yet</strong>
            <p className="topic-picker-hint">
              Initialize a topic with <code>/argus init "&lt;your topic thesis&gt;"</code> or <code>node engine/cli.mjs archetypes</code>.
            </p>
          </div>
        )}

        {!loading && !error && accepted.length > 0 && (
          <section className="topic-picker-section">
            <h2 className="topic-picker-section-title">
              Active Dossiers · {filteredAccepted.length} of {accepted.length}
            </h2>
            {filteredAccepted.length === 0 ? (
              <div className="topic-picker-empty">No dossiers match the current search or archetype filter.</div>
            ) : (
              <ul className="topic-picker-list">
                {filteredAccepted.map((topic) => {
                  const stats = telemetryBySlug[topic.slug];
                  const contested = stats?.contested ?? 0;
                  const options = stats?.options ?? 0;
                  const fourthValue = contested > 0 ? `${contested} contested` : options > 0 ? `${options} options` : "—";
                  return (
                    <li key={topic.slug} className="topic-card">
                      <div>
                        <div className="topic-card-top">
                          <div className="topic-card-badges">
                            <span className="meta-pill is-cyan">{(topic.archetype ?? "research").toUpperCase()}</span>
                            <span className="meta-pill is-champagne">{(topic.engine_mode ?? "jev-hybrid").toUpperCase()}</span>
                          </div>
                          {contested > 0 ? (
                            <span className="meta-pill is-crimson">{contested} contested</span>
                          ) : (
                            <span className="meta-pill is-emerald">active</span>
                          )}
                        </div>

                        <h3 className="topic-card-name">
                          <Link to={`/t/${topic.slug}`}>{topic.name}</Link>
                        </h3>
                        <p className="topic-card-slug">{topic.slug}</p>
                        {topic.description && <p className="topic-card-desc">{topic.description}</p>}
                      </div>

                      <div className="topic-card-telemetry" aria-label={`${topic.name} telemetry`}>
                        <div className="topic-stat">
                          <span className="topic-stat-label">Works</span>
                          <strong className="topic-stat-value">{stats ? stats.works : "—"}</strong>
                        </div>
                        <div className="topic-stat">
                          <span className="topic-stat-label">Deep Reads</span>
                          <strong className="topic-stat-value is-emerald">{stats ? stats.deepReads : "—"}</strong>
                        </div>
                        <div className="topic-stat">
                          <span className="topic-stat-label">Routes</span>
                          <strong className="topic-stat-value">{stats ? stats.routes : "—"}</strong>
                        </div>
                        <div className="topic-stat">
                          <span className="topic-stat-label">Signals</span>
                          <strong className={`topic-stat-value ${contested > 0 ? "is-crimson" : ""}`}>
                            {fourthValue}
                          </strong>
                        </div>
                      </div>

                      <div className="topic-card-footer">
                        <div className="topic-card-actions">
                          <Link to={`/t/${topic.slug}`} className="hub-action is-primary">
                            Open Graph
                          </Link>
                          <Link to={`/t/${topic.slug}/decisions`} className="hub-action">
                            Decision Board
                          </Link>
                          <Link to={`/t/${topic.slug}/report`} className="hub-action">
                            Synthesis Brief
                          </Link>
                        </div>
                        <p className="topic-card-meta">
                          accepted {topic.accepted_at || "—"}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {!loading && !error && drafts.length > 0 && (
          <section className="topic-picker-section">
            <h2 className="topic-picker-section-title">Drafts · {drafts.length}</h2>
            <ul className="topic-picker-list">
              {drafts.map((topic) => (
                <li key={topic.slug} className="topic-card is-draft">
                  <div>
                    <div className="topic-card-top">
                      <span className="meta-pill">{topic.status}</span>
                    </div>
                    <h3 className="topic-card-name">{topic.name}</h3>
                    <p className="topic-card-slug">{topic.slug}</p>
                    {topic.description && <p className="topic-card-desc">{topic.description}</p>}
                  </div>
                  <p className="topic-card-meta">
                    Run <code>/argus accept {topic.slug}</code> to activate loops and dashboard views.
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

async function loadTopicTelemetry(slug: string): Promise<TopicTelemetry> {
  const [graphRes, boardRes] = await Promise.allSettled([
    fetch(graphPath(slug)),
    fetch(decisionBoardPath(slug)),
  ]);

  let works = 0;
  let deepReads = 0;
  let routes = 0;
  let updatedAt: string | null = null;

  if (graphRes.status === "fulfilled" && graphRes.value.ok) {
    try {
      const graph = (await graphRes.value.json()) as GraphData;
      works = graph.nodes.filter((node) => node.kind === "work").length;
      routes = graph.nodes.filter((node) => node.kind === "route").length;
      deepReads = graph.nodes.filter(
        (node) => node.kind === "work" && (node as Record<string, unknown>).analysis_depth === "deep",
      ).length;
      updatedAt = graph.updated_at ?? null;
    } catch {
      works = 0;
    }
  }

  let contested = 0;
  let verifiedClaims = 0;
  let options = 0;

  if (boardRes.status === "fulfilled" && boardRes.value.ok) {
    try {
      const board = (await boardRes.value.json()) as BoardSnippet;
      options = board.options?.length ?? 0;
      const claims = board.claims ?? [];
      verifiedClaims = claims.length;
      contested = claims.filter((claim) => claim.conflict || claim.verdict === "contested").length;
      if (!updatedAt && board.updated_at) updatedAt = board.updated_at;
    } catch {
      contested = 0;
    }
  }

  return { works, deepReads, routes, contested, verifiedClaims, options, updatedAt };
}
