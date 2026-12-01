"use client";

import { useMemo, useState } from "react";
import type { SisecProposal } from "@/lib/sisec";

type Msg = { role: "user" | "assistant"; content: string; proposals?: SisecProposal[] };

function DiffBlock({ proposal }: { proposal: SisecProposal }) {
  return (
    <div className="sisec-diff" style={{ marginTop: "0.75rem" }}>
      <h4 style={{ margin: "0 0 0.35rem" }}>Diff against the current version</h4>
      {proposal.diff.length === 0 ? (
        <p className="muted tiny">No text changes detected.</p>
      ) : (
        proposal.diff.map((field) => (
          <div key={field.field} style={{ marginBottom: "0.5rem" }}>
            <div className="tiny muted">{field.field}</div>
            <pre className="sisec-diff-pre">
              {field.lines.map((ln, i) => (
                <span
                  key={`${field.field}-${i}`}
                  className={`sisec-diff-${ln.type}`}
                >
                  {ln.type === "add" ? "+" : ln.type === "del" ? "−" : " "}{" "}
                  {ln.text}
                  {"\n"}
                </span>
              ))}
            </pre>
          </div>
        ))
      )}
    </div>
  );
}

function ProposalCard({
  proposal,
  onResolved,
}: {
  proposal: SisecProposal;
  onResolved: (id: string, status: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = proposal.status === "pending";

  async function act(path: "confirm" | "cancel") {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/portal/sisec/pending/${proposal.id}/${path}`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Request failed");
      onResolved(proposal.id, path === "confirm" ? "confirmed" : "cancelled");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="card sisec-proposal" style={{ marginTop: "0.75rem" }}>
      <p className="badge">Preview — not published</p>
      <h3 style={{ margin: "0.35rem 0" }}>{proposal.summary}</h3>
      <p className="tiny muted">
        {proposal.kind} · expires {new Date(proposal.expiresAt).toLocaleString()}
        {proposal.status !== "pending" ? ` · ${proposal.status}` : ""}
      </p>
      <h4 style={{ margin: "0.75rem 0 0.35rem" }}>As it would look</h4>
      {proposal.previewHtml ? (
        <div
          className="prose prose-md sisec-preview"
          dangerouslySetInnerHTML={{ __html: proposal.previewHtml }}
        />
      ) : (
        <p className="muted">No rendered preview.</p>
      )}
      <DiffBlock proposal={proposal} />
      {pending ? (
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", marginTop: "0.75rem" }}>
          {proposal.kind === "page" ? (
            <a className="btn btn-secondary" href={`/portal/site/builder?region=page:${encodeURIComponent(proposal.targetId)}`}>
              Open in the page editor
            </a>
          ) : null}
          <button type="button" disabled={busy} onClick={() => act("confirm")}>
            Confirm and publish
          </button>
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={() => act("cancel")}
          >
            Cancel
          </button>
        </div>
      ) : (
        <p className="tiny muted" style={{ marginTop: "0.75rem" }}>
          {proposal.status === "confirmed"
            ? "Published after your confirmation."
            : "Discarded. The live page was not changed."}
        </p>
      )}
      {error ? <p className="flash">{error}</p> : null}
    </article>
  );
}

export function SisecChat({
  lodgeName,
  initialPending,
}: {
  lodgeName: string;
  initialPending: SisecProposal[];
}) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<SisecProposal[]>(initialPending);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const open = useMemo(
    () => pending.filter((p) => p.status === "pending"),
    [pending],
  );

  function upsertProposals(list: SisecProposal[]) {
    setPending((prev) => {
      const map = new Map(prev.map((p) => [p.id, p]));
      for (const p of list) map.set(p.id, p);
      return [...map.values()];
    });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    const next = [...messages, { role: "user" as const, content: text }];
    setMessages(next);
    setInput("");
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/portal/sisec/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: next.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "SISec is unavailable");
      setMessages([
        ...next,
        {
          role: "assistant",
          content: data.text || "",
          proposals: data.proposals || [],
        },
      ]);
      if (Array.isArray(data.proposals)) upsertProposals(data.proposals);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {open.length > 0 ? (
        <section style={{ marginBottom: "1.25rem" }}>
          <h2>Waiting for your confirmation</h2>
          <p className="muted tiny">
            Nothing below is live until you click Confirm and publish.
          </p>
          {open.map((p) => (
            <ProposalCard
              key={p.id}
              proposal={p}
              onResolved={(id, status) =>
                setPending((prev) =>
                  prev.map((x) => (x.id === id ? { ...x, status } : x)),
                )
              }
            />
          ))}
        </section>
      ) : null}

      <div className="card" style={{ minHeight: "12rem" }}>
        {messages.length === 0 ? (
          <p className="muted">
            Ask {lodgeName}&apos;s secretary to draft a history paragraph, a
            gallery caption, or public event wording. You will always see a
            preview and must confirm before it is published.
          </p>
        ) : (
          messages.map((m, i) => (
            <div key={i} className={`sisec-msg sisec-msg-${m.role}`}>
              <div className="tiny muted">{m.role === "user" ? "You" : "SISec"}</div>
              <p style={{ whiteSpace: "pre-wrap" }}>{m.content}</p>
            </div>
          ))
        )}
        {busy ? <p className="muted tiny">SISec is thinking…</p> : null}
        {error ? <p className="flash">{error}</p> : null}
      </div>

      <form className="stack" onSubmit={onSubmit} style={{ marginTop: "1rem" }}>
        <label>
          Message
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={3}
            required
            disabled={busy}
          />
        </label>
        <button type="submit" disabled={busy}>
          Send to SISec
        </button>
      </form>
    </>
  );
}
