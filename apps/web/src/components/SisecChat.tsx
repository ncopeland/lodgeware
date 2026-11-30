"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { SisecProposal } from "@/lib/sisec";
import {
  isSisecThreadId,
  safeThumb,
  sisecActiveKey,
  sisecDraftKey,
  sisecThreadCookieHeader,
  visibleOutcomeLine,
  type SisecStoredAttachment,
  type SisecThreadSummary,
  type SisecTranscriptMessage,
} from "@/lib/sisec-transcript";

type Chip = {
  id: string;
  name: string;
  mime: string;
  size: number;
  file: File;
  previewUrl?: string;
  thumb?: string;
  error?: string;
};

function normalizeMessage(raw: unknown, fallbackId: string): SisecTranscriptMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Partial<SisecTranscriptMessage>;
  if (row.role !== "user" && row.role !== "assistant") return null;
  const attachments: SisecStoredAttachment[] = [];
  if (Array.isArray(row.attachments)) {
    for (const item of row.attachments) {
      if (!item || typeof item.name !== "string" || !item.name) continue;
      attachments.push({
        name: item.name,
        kind: item.kind === "image" ? "image" : "file",
        thumb: typeof item.thumb === "string" ? item.thumb : undefined,
      });
    }
  }
  const outcomes = Array.isArray(row.outcomes)
    ? row.outcomes.filter((item) => item && typeof item.id === "string")
    : [];
  return {
    id: typeof row.id === "string" ? row.id : fallbackId,
    role: row.role,
    content: typeof row.content === "string" ? row.content : "",
    attachments,
    outcomes,
    createdAt: typeof row.createdAt === "string" ? row.createdAt : new Date().toISOString(),
  };
}

function messagesFromPayload(raw: unknown): SisecTranscriptMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: SisecTranscriptMessage[] = [];
  raw.forEach((item, index) => {
    const message = normalizeMessage(item, `loaded-${index}`);
    if (message) out.push(message);
  });
  return out;
}

function normalizeThread(raw: unknown): SisecThreadSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Partial<SisecThreadSummary>;
  if (typeof row.id !== "string" || !row.id) return null;
  return {
    id: row.id,
    title: typeof row.title === "string" && row.title ? row.title : "Chat",
    updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : new Date().toISOString(),
  };
}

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
  onResolved: (id: string, status: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = proposal.status === "pending";
  const ledger = proposal.kind === "ledger_import";

  async function act(path: "confirm" | "cancel") {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/portal/sisec/pending/${proposal.id}/${path}`, { method: "POST" });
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
      <p className="badge">Preview — not applied</p>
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
            {ledger ? "Confirm and post" : "Confirm and publish"}
          </button>
          <button type="button" className="danger" disabled={busy} onClick={() => act("cancel")}>
            Cancel
          </button>
        </div>
      ) : (
        <p className="tiny muted" style={{ marginTop: "0.75rem" }}>
          {proposal.status === "confirmed"
            ? ledger
              ? "Posted to Lemur Ledger after your confirmation."
              : "Published after your confirmation."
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

async function makeThumb(file: File): Promise<string | undefined> {
  if (typeof createImageBitmap !== "function") return;
  try {
    const bmp = await createImageBitmap(file);
    const max = 96;
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bmp.close();
      return;
    }
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    let url = canvas.toDataURL("image/jpeg", 0.6);
    if (url.length > 32_000) url = canvas.toDataURL("image/jpeg", 0.4);
    if (!safeThumb(url)) return;
    return url;
  } catch {
    return;
  }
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
  userId,
  initialPending,
  initialThreads,
  initialThreadId,
  initialMessages,
}: {
  lodgeName: string;
  userId: string;
  initialPending: SisecProposal[];
  initialThreads: SisecThreadSummary[];
  initialThreadId: string | null;
  initialMessages: SisecTranscriptMessage[];
}) {
  const [messages, setMessages] = useState<SisecTranscriptMessage[]>(initialMessages);
  const [threads, setThreads] = useState<SisecThreadSummary[]>(initialThreads);
  const [threadId, setThreadId] = useState<string | null>(initialThreadId);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<SisecProposal[]>(initialPending);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const [draftReady, setDraftReady] = useState(false);
  const [unsavedReply, setUnsavedReply] = useState("");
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
  const heldRef = useRef<Chip[] | null>(null);
  const loadGen = useRef(0);
  chipsRef.current = chips;

  const open = useMemo(() => pending.filter((p) => p.status === "pending"), [pending]);
  const goodChips = chips.filter((c) => !c.error);
  const locked = busy || opening;
  const currentTitle = threadId ? threads.find((thread) => thread.id === threadId)?.title || "This chat" : "New chat";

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
      if (heldRef.current) releaseChips(heldRef.current);
    };
    // The recorder must stop when this page unmounts. Chips are released then too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!dictating) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [dictating]);

  function rememberThread(id: string | null) {
    const value = id || "new";
    document.cookie = sisecThreadCookieHeader(value);
    try {
      localStorage.setItem(sisecActiveKey(userId), value);
    } catch {
      /* private mode */
    }
  }

  function readDraft(thread: string | null) {
    try {
      return (localStorage.getItem(sisecDraftKey(userId, thread)) || "").slice(0, 8000);
    } catch {
      return "";
    }
  }

  function clearDraft(thread: string | null) {
    try {
      localStorage.removeItem(sisecDraftKey(userId, thread));
    } catch {
      /* private mode */
    }
  }

  async function loadThread(id: string) {
    const gen = ++loadGen.current;
    setError("");
    setUnsavedReply("");
    setThreadId(id);
    rememberThread(id);
    setInput(readDraft(id));
    setMessages([]);
    setOpening(true);
    try {
      const res = await fetch(`/api/portal/sisec/threads/${encodeURIComponent(id)}`);
      const data = await res.json().catch(() => ({}));
      if (gen !== loadGen.current) return;
      if (!res.ok) throw new Error(data.error || "That chat could not be opened.");
      setMessages(messagesFromPayload(data.messages));
      const thread = normalizeThread(data.thread);
      if (thread) {
        setThreads((prev) => [thread, ...prev.filter((item) => item.id !== thread.id)]);
      }
    } catch (err) {
      if (gen !== loadGen.current) return;
      setError(err instanceof Error ? err.message : "That chat could not be opened.");
    } finally {
      if (gen === loadGen.current) setOpening(false);
    }
  }

  function startNew() {
    if (locked || dictating) return;
    loadGen.current += 1;
    setOpening(false);
    setThreadId(null);
    setMessages([]);
    setError("");
    setUnsavedReply("");
    rememberThread(null);
    setInput(readDraft(null));
  }

  useEffect(() => {
    if (!draftReady || busy) return;
    try {
      const key = sisecDraftKey(userId, threadId);
      if (input) localStorage.setItem(key, input.slice(0, 8000));
      else localStorage.removeItem(key);
    } catch {
      /* private mode */
    }
  }, [input, threadId, draftReady, busy, userId]);

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(sisecActiveKey(userId));
    } catch {
      saved = null;
    }
    const serverKey = initialThreadId || "new";
    if (saved && saved !== serverKey) {
      if (saved === "new") {
        setThreadId(null);
        setMessages([]);
        setInput(readDraft(null));
      } else if (isSisecThreadId(saved)) {
        void loadThread(saved);
      } else {
        setInput(readDraft(initialThreadId));
      }
    } else {
      setInput(readDraft(initialThreadId));
    }
    setDraftReady(true);
    // The saved thread and unsent draft are read once, after this page is in the browser.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function upsertProposals(list: SisecProposal[]) {
    setPending((prev) => {
      const map = new Map(prev.map((p) => [p.id, p]));
      for (const p of list) map.set(p.id, p);
      return [...map.values()];
    });
  }

  function addFiles(list: FileList | null) {
    if (!list?.length || locked || dictating) return;
    const added: Chip[] = [];
    setChips((prev) => {
      const next = [...prev];
      for (const file of Array.from(list)) {
        if (next.length >= MAX_FILES) break;
        const total = next.reduce((s, c) => s + c.size, 0) + file.size;
        const error =
          total > MAX_TOTAL ? "Attachments together are larger than 8 MB." : clientFileError(file);
        const image = (file.type || "").startsWith("image/") || /\.(jpe?g|png|gif|webp)$/i.test(file.name);
        const chip: Chip = {
          id: `${Date.now()}-${next.length}-${file.name}`,
          name: file.name || "attachment",
          mime: file.type || "application/octet-stream",
          size: file.size,
          file,
          previewUrl: image && !error ? URL.createObjectURL(file) : undefined,
          error,
        };
        next.push(chip);
        added.push(chip);
      }
      return next;
    });
    setPlusOpen(false);
    for (const chip of added) {
      if (chip.error || !chip.previewUrl) continue;
      void makeThumb(chip.file).then((thumb) => {
        if (!thumb) return;
        setChips((prev) => prev.map((item) => (item.id === chip.id ? { ...item, thumb } : item)));
      });
    }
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

  function restoreUnsent(raw: string, files: Chip[]) {
    setMessages((prev) => prev.filter((message) => !message.id.startsWith("local-")));
    setInput(raw);
    setChips(files);
    heldRef.current = null;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const raw = input;
    const text = raw.trim();
    if (locked || dictating) return;
    if (!text && goodChips.length === 0) {
      setError(chips.some((c) => c.error) ? "Remove the files SISec cannot send, or write a message." : "Write a message or add a file.");
      return;
    }
    if (chips.some((c) => c.error)) {
      setError("Remove the files SISec cannot send before sending.");
      return;
    }
    const files = goodChips;
    const fromThread = threadId;
    const localId = `local-${Date.now()}`;
    const optimistic: SisecTranscriptMessage = {
      id: localId,
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
      attachments: files.map((chip) => ({
        name: chip.name,
        kind: chip.previewUrl ? "image" : "file",
        thumb: chip.thumb,
      })),
      outcomes: [],
    };
    heldRef.current = files;
    setMessages((prev) => [...prev, optimistic]);
    setUnsavedReply("");
    setInput("");
    setChips([]);
    setBusy(true);
    setError("");
    try {
      const attachments = await Promise.all(
        files.map(async (chip) => ({
          name: chip.name,
          mime: chip.mime,
          data: await fileToBase64(chip.file),
          thumb: chip.thumb,
        })),
      );
      const res = await fetch("/api/portal/sisec/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threadId: fromThread,
          content: text,
          attachments,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "SISec is unavailable");
      if (Array.isArray(data.proposals)) upsertProposals(data.proposals);
      const userMessage = normalizeMessage(data.userMessage, "saved-user");
      const assistantMessage = normalizeMessage(data.assistantMessage, "saved-assistant");
      const thread = normalizeThread(data.thread);
      if (!data.persisted || !userMessage || !assistantMessage || !thread) {
        restoreUnsent(raw, files);
        setUnsavedReply(typeof data.text === "string" ? data.text : "");
        setError("This reply was not saved. A refresh will not keep it.");
        return;
      }
      setMessages((prev) => [...prev.filter((message) => message.id !== localId), userMessage, assistantMessage]);
      clearDraft(fromThread);
      clearDraft(thread.id);
      setThreadId(thread.id);
      rememberThread(thread.id);
      setThreads((prev) => [thread, ...prev.filter((item) => item.id !== thread.id)]);
      releaseChips(files);
      heldRef.current = null;
      setInput("");
    } catch (err) {
      restoreUnsent(raw, files);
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
          <p className="muted tiny">Nothing below is applied until you click Confirm.</p>
          {open.map((p) => (
            <ProposalCard
              key={p.id}
              proposal={p}
              onResolved={(id, status) => {
                setPending((prev) => prev.map((item) => (item.id === id ? { ...item, status } : item)));
                setMessages((prev) =>
                  prev.map((message) => ({
                    ...message,
                    outcomes: message.outcomes.map((outcome) =>
                      outcome.id === id ? { ...outcome, status } : outcome,
                    ),
                  })),
                );
              }}
            />
          ))}
        </section>
      ) : null}

      <div className="sisec-history">
        <div className="sisec-history-bar">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={startNew}
            disabled={locked || dictating || (threadId === null && messages.length === 0)}
          >
            New chat
          </button>
          <span className="tiny muted">{currentTitle}</span>
        </div>
        {threads.length > 0 ? (
          <ul className="sisec-threads" aria-label="Your saved chats">
            {threads.map((thread) => (
              <li key={thread.id}>
                <button
                  type="button"
                  className={`sisec-thread${thread.id === threadId ? " is-current" : ""}`}
                  aria-current={thread.id === threadId ? "true" : undefined}
                  title={new Date(thread.updatedAt).toLocaleString()}
                  disabled={locked || dictating}
                  onClick={() => {
                    if (thread.id !== threadId) void loadThread(thread.id);
                  }}
                >
                  {thread.title || "Chat"}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="tiny muted">Your chats are saved for you on this lodge. A refresh keeps this conversation.</p>
        )}
      </div>

      <div className="card" style={{ minHeight: "12rem" }}>
        {messages.length === 0 && !opening ? (
          <p className="muted">
            Ask {lodgeName}&apos;s secretary to draft a page, a gallery caption, or public event
            wording. The microphone types into this box. It does not record a meeting. You will
            always see a preview and must confirm before anything is published.
          </p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`sisec-msg sisec-msg-${m.role}`}>
              <div className="tiny muted">{m.role === "user" ? "You" : "SISec"}</div>
              {m.content ? <p style={{ whiteSpace: "pre-wrap" }}>{m.content}</p> : null}
              {m.attachments.map((attachment, index) => {
                const thumb = safeThumb(attachment.thumb);
                return (
                  <p key={`${m.id}-${index}`} className="sisec-attach">
                    {thumb ? (
                      // Saved thumbs are small data URLs in this officer's chat.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={thumb} alt="" />
                    ) : (
                      <span className="sisec-file">
                        {attachment.kind === "image" ? "photo" : attachment.name.split(".").pop() || "file"}
                      </span>
                    )}
                    <span>{attachment.name}</span>
                  </p>
                );
              })}
              {m.role === "assistant"
                ? m.outcomes.map((outcome) => {
                    const line = visibleOutcomeLine(outcome);
                    if (!line) return null;
                    return (
                      <p key={outcome.id} className="tiny muted sisec-outcome">
                        {outcome.summary ? `${outcome.summary}. ${line}` : line}
                      </p>
                    );
                  })
                : null}
            </div>
          ))
        )}
        {unsavedReply ? (
          <div className="sisec-msg sisec-msg-assistant">
            <div className="tiny muted">SISec — not saved</div>
            <p style={{ whiteSpace: "pre-wrap" }}>{unsavedReply}</p>
          </div>
        ) : null}
        {opening ? <p className="muted tiny">Opening chat…</p> : null}
        {busy ? <p className="muted tiny">SISec is working…</p> : null}
        {error ? <p className="flash" style={{ whiteSpace: "pre-wrap" }}>{error}</p> : null}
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
            disabled={locked || dictating}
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
              disabled={locked || dictating}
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
            disabled={locked && !dictating}
            onClick={() => void toggleMic()}
          >
            Mic
          </button>
          <button type="submit" disabled={locked || dictating}>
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
          until you send them. They are not added to the public gallery. A saved chat keeps the
          file name and a small photo preview.
        </p>
      </form>
    </>
  );
}
