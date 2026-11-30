"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { SisecProposal } from "@/lib/sisec";

type Msg = {
  role: "user" | "assistant";
  content: string;
  proposals?: SisecProposal[];
  attachmentNames?: string[];
};

type Chip = {
  id: string;
  name: string;
  mime: string;
  size: number;
  file: File;
  previewUrl?: string;
  error?: string;
};

const MAX_FILES = 5;
const MAX_IMAGE = 4 * 1024 * 1024;
const MAX_TEXT = 400_000;
const MAX_TOTAL = 8 * 1024 * 1024;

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
                <span key={`${field.field}-${i}`} className={`sisec-diff-${ln.type}`}>
                  {ln.type === "add" ? "+" : ln.type === "del" ? "−" : " "} {ln.text}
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
  onResolved: (id: string, next: SisecProposal) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = proposal.status === "pending";
  const ledger = proposal.kind === "ledger_import";
  const helpdesk = proposal.kind === "helpdesk_ticket";
  const ticketNumber =
    helpdesk && proposal.after.ticketNumber != null && String(proposal.after.ticketNumber).trim()
      ? String(proposal.after.ticketNumber).trim()
      : "";
  const ticketState =
    helpdesk && typeof proposal.after.state === "string" && proposal.after.state.trim()
      ? proposal.after.state.trim()
      : "";
  const originNote =
    proposal.after.origin === "officer"
      ? "Filed as your helpdesk user."
      : proposal.after.origin === "lodgeware"
        ? "Filed as LodgeWare/SISec because no helpdesk user matched your sign-in email."
        : "";

  async function act(path: "confirm" | "cancel") {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/portal/sisec/pending/${proposal.id}/${path}`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Request failed");
      const next =
        data.proposal && data.proposal.id === proposal.id
          ? (data.proposal as SisecProposal)
          : { ...proposal, status: path === "confirm" ? "confirmed" : "cancelled" };
      onResolved(proposal.id, next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="card sisec-proposal" style={{ marginTop: "0.75rem" }}>
      <p className="badge">{helpdesk ? "Preview — not filed" : "Preview — not applied"}</p>
      <h3 style={{ margin: "0.35rem 0" }}>{proposal.summary}</h3>
      <p className="tiny muted">
        {proposal.kind} · expires {new Date(proposal.expiresAt).toLocaleString()}
        {proposal.status !== "pending" ? ` · ${proposal.status}` : ""}
      </p>
      <h4 style={{ margin: "0.75rem 0 0.35rem" }}>As it would look</h4>
      {proposal.previewHtml ? (
        <div className="prose prose-md sisec-preview" dangerouslySetInnerHTML={{ __html: proposal.previewHtml }} />
      ) : (
        <p className="muted">No rendered preview.</p>
      )}
      <DiffBlock proposal={proposal} />
      {pending ? (
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", marginTop: "0.75rem" }}>
          <button type="button" disabled={busy} onClick={() => act("confirm")}>
            {helpdesk ? "Confirm and file" : ledger ? "Confirm and post" : "Confirm and publish"}
          </button>
          <button type="button" className="danger" disabled={busy} onClick={() => act("cancel")}>
            Cancel
          </button>
        </div>
      ) : (
        <p className="tiny muted" style={{ marginTop: "0.75rem" }}>
          {proposal.status === "confirmed"
            ? helpdesk
              ? `Filed with the helpdesk after your confirmation.${ticketNumber ? ` Ticket ${ticketNumber}.` : ""}${ticketState ? ` Status: ${ticketState}.` : ""}${originNote ? ` ${originNote}` : ""}`
              : ledger
                ? "Posted to Lemur Ledger after your confirmation."
                : "Published after your confirmation."
            : helpdesk
              ? "Discarded. No helpdesk ticket was filed."
              : "Discarded. Nothing live was changed."}
        </p>
      )}
      {error ? <p className="flash">{error}</p> : null}
    </article>
  );
}

function clientFileError(file: File): string | undefined {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  const mime = (file.type || "").toLowerCase();
  if (mime === "image/heic" || mime === "image/heif" || ext === "heic" || ext === "heif") {
    return `${file.name} is a HEIC photo. This lodge's AI cannot read HEIC. Use a JPEG.`;
  }
  if (mime === "application/pdf" || ext === "pdf") {
    return `${file.name} is a PDF. SISec cannot send PDFs to the configured AI.`;
  }
  const image = mime.startsWith("image/") || ["jpg", "jpeg", "png", "gif", "webp"].includes(ext);
  if (image && file.size > MAX_IMAGE) return `${file.name} is larger than 4 MB.`;
  if (!image && file.size > MAX_TEXT) return `${file.name} is too large to send as text.`;
  return undefined;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || "");
      const i = raw.indexOf(",");
      resolve(i >= 0 ? raw.slice(i + 1) : raw);
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function formatDuration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

type SpeechCtor = new () => {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
};

function deviceSpeech(): SpeechCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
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
  const [chips, setChips] = useState<Chip[]>([]);
  const [plusOpen, setPlusOpen] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [dictateStarted, setDictateStarted] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [offerDevice, setOfferDevice] = useState(false);
  const filesRef = useRef<HTMLInputElement>(null);
  const photosRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const abandonRef = useRef(false);
  const chipsRef = useRef<Chip[]>([]);
  chipsRef.current = chips;

  const open = useMemo(() => pending.filter((p) => p.status === "pending"), [pending]);
  const goodChips = chips.filter((c) => !c.error);

  function releaseChips(list: Chip[]) {
    for (const c of list) if (c.previewUrl) URL.revokeObjectURL(c.previewUrl);
  }

  function stopMicTracks() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }

  function abandonDictation() {
    abandonRef.current = true;
    const rec = recRef.current;
    recRef.current = null;
    if (rec && rec.state !== "inactive") rec.stop();
    stopMicTracks();
    setDictating(false);
  }

  useEffect(() => {
    const onLeave = () => abandonDictation();
    window.addEventListener("pagehide", onLeave);
    return () => {
      window.removeEventListener("pagehide", onLeave);
      abandonDictation();
      releaseChips(chipsRef.current);
    };
    // The recorder must stop when this page unmounts. Chips are released then too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!dictating) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [dictating]);

  function upsertProposals(list: SisecProposal[]) {
    setPending((prev) => {
      const map = new Map(prev.map((p) => [p.id, p]));
      for (const p of list) map.set(p.id, p);
      return [...map.values()];
    });
  }

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    setChips((prev) => {
      const next = [...prev];
      for (const file of Array.from(list)) {
        if (next.length >= MAX_FILES) break;
        const total = next.reduce((s, c) => s + c.size, 0) + file.size;
        const error =
          total > MAX_TOTAL ? "Attachments together are larger than 8 MB." : clientFileError(file);
        const image = (file.type || "").startsWith("image/") || /\.(jpe?g|png|gif|webp)$/i.test(file.name);
        next.push({
          id: `${Date.now()}-${next.length}-${file.name}`,
          name: file.name || "attachment",
          mime: file.type || "application/octet-stream",
          size: file.size,
          file,
          previewUrl: image && !error ? URL.createObjectURL(file) : undefined,
          error,
        });
      }
      return next;
    });
    setPlusOpen(false);
  }

  function removeChip(id: string) {
    setChips((prev) => {
      const chip = prev.find((c) => c.id === id);
      if (chip?.previewUrl) URL.revokeObjectURL(chip.previewUrl);
      return prev.filter((c) => c.id !== id);
    });
  }

  async function sendDictation(blob: Blob) {
    setBusy(true);
    setError("");
    setOfferDevice(false);
    try {
      const body = new FormData();
      body.set("audio", blob, "dictation.webm");
      const res = await fetch("/api/portal/sisec/dictate", { method: "POST", body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Dictation failed");
      const text = String(data.text || "").trim();
      if (!text) throw new Error("The transcript was empty. Nothing was added to the message.");
      setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Dictation failed");
      setOfferDevice(Boolean(deviceSpeech()));
    } finally {
      setBusy(false);
    }
  }

  async function toggleMic() {
    if (dictating) {
      abandonRef.current = false;
      recRef.current?.stop();
      return;
    }
    setError("");
    setOfferDevice(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser has no microphone API. Dictation did not start.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError(
        "The browser did not allow the microphone. Dictation did not start. LodgeWare will not work around that permission.",
      );
      return;
    }
    abandonRef.current = false;
    streamRef.current = stream;
    chunksRef.current = [];
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream);
    } catch {
      stopMicTracks();
      setError("This browser could not start a recording. Dictation did not start.");
      return;
    }
    rec.ondataavailable = (ev) => {
      if (ev.data.size) chunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
      chunksRef.current = [];
      recRef.current = null;
      stopMicTracks();
      setDictating(false);
      if (abandonRef.current || !blob.size) return;
      void sendDictation(blob);
    };
    recRef.current = rec;
    rec.start();
    setDictateStarted(Date.now());
    setNow(Date.now());
    setDictating(true);
  }

  function dictateOnDevice() {
    const Ctor = deviceSpeech();
    if (!Ctor) {
      setError("This browser has no on-device dictation. Nothing was added.");
      return;
    }
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const parts: string[] = [];
      for (let i = 0; i < ev.results.length; i++) parts.push(ev.results[i][0]?.transcript || "");
      const text = parts.join(" ").trim();
      if (!text) return;
      setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
      setError("Added an on-device transcript. It did not come from the lodge AI.");
      setOfferDevice(false);
    };
    rec.onerror = () => setError("On-device dictation failed. Nothing was added.");
    try {
      rec.start();
    } catch {
      setError("On-device dictation could not start. Nothing was added.");
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (busy || dictating) return;
    if (!text && goodChips.length === 0) {
      setError(chips.some((c) => c.error) ? "Remove the files SISec cannot send, or write a message." : "Write a message or add a file.");
      return;
    }
    if (chips.some((c) => c.error)) {
      setError("Remove the files SISec cannot send before sending.");
      return;
    }
    const next: Msg[] = [
      ...messages,
      { role: "user", content: text, attachmentNames: goodChips.map((c) => c.name) },
    ];
    setMessages(next);
    setInput("");
    setBusy(true);
    setError("");
    try {
      const attachments = await Promise.all(
        goodChips.map(async (c) => ({
          name: c.name,
          mime: c.mime,
          data: await fileToBase64(c.file),
        })),
      );
      releaseChips(chips);
      setChips([]);
      const res = await fetch("/api/portal/sisec/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: next.map((m) => ({ role: m.role, content: m.content })),
          attachments,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "SISec is unavailable");
      setMessages([
        ...next,
        { role: "assistant", content: data.text || "", proposals: data.proposals || [] },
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
      {pending.length > 0 ? (
        <section style={{ marginBottom: "1.25rem" }}>
          {open.length > 0 ? (
            <>
              <h2>Waiting for your confirmation</h2>
              <p className="muted tiny">Nothing below is applied until you click Confirm.</p>
            </>
          ) : null}
          {pending.map((p) => (
            <ProposalCard
              key={p.id}
              proposal={p}
              onResolved={(id, next) => setPending((prev) => prev.map((x) => (x.id === id ? next : x)))}
            />
          ))}
        </section>
      ) : null}

      <div className="card" style={{ minHeight: "12rem" }}>
        {messages.length === 0 ? (
          <p className="muted">
            Ask {lodgeName}&apos;s secretary to draft a page, a gallery caption, or public event
            wording, or, if you are the Worshipful Master, Secretary, or an admin, a helpdesk
            ticket about this lodge&apos;s website. The microphone types into this box. It does
            not record a meeting. You will always see a preview and must confirm before anything
            is published or filed.
          </p>
        ) : (
          messages.map((m, i) => (
            <div key={i} className={`sisec-msg sisec-msg-${m.role}`}>
              <div className="tiny muted">{m.role === "user" ? "You" : "SISec"}</div>
              {m.content ? <p style={{ whiteSpace: "pre-wrap" }}>{m.content}</p> : null}
              {m.attachmentNames?.length ? (
                <p className="tiny muted">Attached: {m.attachmentNames.join(", ")}</p>
              ) : null}
            </div>
          ))
        )}
        {busy ? <p className="muted tiny">SISec is working…</p> : null}
        {error ? <p className="flash">{error}</p> : null}
        {offerDevice ? (
          <p>
            <button type="button" className="btn btn-secondary" onClick={dictateOnDevice}>
              Use on-device dictation instead
            </button>
          </p>
        ) : null}
      </div>

      <form className="stack sisec-composer" onSubmit={onSubmit} style={{ marginTop: "1rem" }}>
        {dictating ? (
          <div className="sisec-live" role="status">
            <span className="sisec-live-dot" aria-hidden />
            <span>
              Dictating a message — {formatDuration(now - dictateStarted)}. This is not a meeting
              recording.
            </span>
            <button type="button" onClick={() => void toggleMic()}>
              Stop
            </button>
          </div>
        ) : null}
        {chips.length > 0 ? (
          <ul className="sisec-chips">
            {chips.map((c) => (
              <li key={c.id} className={c.error ? "is-bad" : undefined}>
                {c.previewUrl ? (
                  // Blob previews are local to this page and are not public images.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.previewUrl} alt="" />
                ) : (
                  <span className="sisec-file">{c.name.split(".").pop()}</span>
                )}
                <span className="sisec-chip-name">{c.error || c.name}</span>
                <button type="button" onClick={() => removeChip(c.id)} aria-label={`Remove ${c.name}`}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <label>
          Message
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={3}
            disabled={busy || dictating}
            placeholder="Message SISec. The mic button dictates into this box."
          />
        </label>
        <div className="sisec-compose-actions">
          <div className="sisec-plus">
            <button
              type="button"
              className="sisec-icon"
              aria-expanded={plusOpen}
              aria-label="Add a file, photo, or camera picture"
              onClick={() => setPlusOpen((v) => !v)}
            >
              +
            </button>
            {plusOpen ? (
              <div className="sisec-plus-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => filesRef.current?.click()}>
                  Files
                </button>
                <button type="button" role="menuitem" onClick={() => photosRef.current?.click()}>
                  Photos
                </button>
                <button type="button" role="menuitem" onClick={() => cameraRef.current?.click()}>
                  Camera
                </button>
              </div>
            ) : null}
          </div>
          <button
            type="button"
            className={`sisec-icon${dictating ? " is-live" : ""}`}
            aria-pressed={dictating}
            aria-label={dictating ? "Stop dictation" : "Dictate a message"}
            disabled={busy}
            onClick={() => void toggleMic()}
          >
            Mic
          </button>
          <button type="submit" disabled={busy || dictating}>
            Send to SISec
          </button>
        </div>
        <input
          ref={filesRef}
          type="file"
          hidden
          multiple
          accept=".txt,.md,.csv,.qif,.ofx,.qfx,.json,text/plain,text/csv,application/json"
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={photosRef}
          type="file"
          hidden
          accept="image/*"
          multiple
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={cameraRef}
          type="file"
          hidden
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <p className="tiny muted">
          The mic types into the message. It does not record the meeting. Files stay in this chat
          until you send them. They are not added to the public gallery.
        </p>
      </form>
    </>
  );
}
