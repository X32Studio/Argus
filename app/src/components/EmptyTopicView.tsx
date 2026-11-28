import { useState } from "react";
import { Link } from "react-router-dom";

import { useTopic } from "../state/TopicContext";

type CommandRow = {
  id: string;
  label: string;
  command: string;
};

export function EmptyTopicView() {
  const { slug } = useTopic();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const commands: CommandRow[] = [
    { id: "skill", label: "Claude Code · Skill Loop", command: `/argus loop ${slug}` },
    { id: "cli-status", label: "CLI · Inspect Status & Queue", command: `node engine/cli.mjs status --topic ${slug}` },
    { id: "cli-decide", label: "CLI · Build Decision Board", command: `node engine/cli.mjs decide --topic ${slug}` },
  ];

  async function copyCommand(row: CommandRow) {
    try {
      await navigator.clipboard.writeText(row.command);
      setCopiedId(row.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === row.id ? null : prev)), 1500);
    } catch {
      return;
    }
  }

  return (
    <div className="empty-topic-shell">
      <div className="empty-topic-card">
        <p className="empty-topic-eyebrow">Topic Initialized · Awaiting First Cycle</p>
        <h1 className="empty-topic-title">
          <code>{slug}</code>
        </h1>
        <p className="empty-topic-body">
          This dossier has no indexed works yet. Launch an Argus exploration cycle to populate the knowledge graph, preserve conflicting evidence, and synthesize a decision brief.
        </p>

        <div className="empty-topic-commands">
          {commands.map((row) => {
            const isCopied = copiedId === row.id;
            return (
              <div key={row.id} className="empty-topic-command-group">
                <span className="empty-topic-cmd-label">{row.label}</span>
                <div className="empty-topic-command">
                  <code>{row.command}</code>
                  <button
                    type="button"
                    className={`empty-topic-copy ${isCopied ? "is-copied" : ""}`}
                    onClick={() => copyCommand(row)}
                  >
                    {isCopied ? "copied" : "copy"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <p className="empty-topic-hint">
          Works land in <code>topics/{slug}/records/</code> and sync into <code>knowledge_graph.json</code>. Leave this workspace open — background polling updates automatically without a manual refresh.
        </p>

        <div className="empty-topic-footer">
          <Link to="/" className="empty-topic-back">
            ← Back to Intelligence Hub
          </Link>
          <div className="topic-card-actions">
            <Link to={`/t/${slug}/decisions`} className="hub-action">
              Decision Board
            </Link>
            <Link to={`/t/${slug}/report`} className="hub-action">
              Synthesis Brief
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
