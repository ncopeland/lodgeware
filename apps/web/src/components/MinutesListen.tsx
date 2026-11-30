"use client";

import { useEffect, useRef, useState } from "react";
import {
  discardMinutesDraftAction,
  publishMinutesDraftAction,
  saveMinutesRecordingPermission,
} from "@/lib/minutes-listen-actions";

export type DraftRow = {
  id: string;
  title: string;
  meetingDate: string;
  kind: string;
  summary: string;
};

function formatDuration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function MinutesListen({
  returnTo,
  allowed,
  allowedAt,
  allowedBy,
  canToggle,
  canPublish,
  officerName,
  active,
  drafts,
}: {
  returnTo: "/portal/minutes" | "/portal/sisec";
  allowed: boolean;
  allowedAt: string | null;
  allowedBy: string | null;
  canToggle: boolean;
  canPublish: boolean;
  officerName: string;
  active: { userName: string | null; userEmail: string; startedAt: string } | null;
  drafts: DraftRow[];
}) {
  const [recording, setRecording] = useState(active);
  const [localOn, setLocalOn] = useState(false);
  const [started, setStarted] = useState(active ? new Date(active.startedAt).getTime() : 0);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState("");
  const [keptUrl, setKeptUrl] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState("");
  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const abandonRef = useRef(false);

  function stopTracks() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }

  function abandon() {
    abandonRef.current = true;
    const rec = recRef.current;
    recRef.current = null;
    if (rec && rec.state !== "inactive") rec.stop();
    stopTracks();
    setLocalOn(false);
  }

  useEffect(() => {
    const onLeave = () => abandon();
    window.addEventListener("pagehide", onLeave);
    return () => {
      window.removeEventListener("pagehide", onLeave);
      abandon();
      if (keptUrl) URL.revokeObjectURL(keptUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!recording && !localOn) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [recording, localOn]);

  useEffect(() => {
    const id = window.setInterval(async () => {
      const res = await fetch("/api/portal/minutes/recording");
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      const row = data.recording as { userName?: string | null; userEmail: string; startedAt: string } | null;
      setRecording(row ? { userName: row.userName ?? null, userEmail: row.userEmail, startedAt: row.startedAt } : null);
      if (!row && localOn) abandon();
    }, 4000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localOn]);

  async function stopServer() {
    await fetch("/api/portal/minutes/recording", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "stop" }),
    });
    setRecording(null);
  }

  async function upload(blob: Blob) {
    const body = new FormData();
    body.set("audio", blob, "meeting.webm");
    const res = await fetch("/api/portal/minutes/transcribe", { method: "POST", body });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const url = URL.createObjectURL(blob);
      setKeptUrl(url);
      throw new Error(data.error || "Transcription failed. The recording is still on this device.");
    }
    setDraftNote(`Draft saved: ${data.draft?.title || "Draft minutes"}. It is not published.`);
  }

  async function start() {
    setError("");
    setDraftNote("");
    if (keptUrl) {
      URL.revokeObjectURL(keptUrl);
      setKeptUrl(null);
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser has no microphone API. Recording did not start.");
      return;
    }
    const res = await fetch("/api/portal/minutes/recording", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "start" }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || "Recording did not start.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      await stopServer();
      setError(
        "The browser did not allow the microphone. Recording did not start. LodgeWare will not work around that permission.",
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
      stopTracks();
      await stopServer();
      setError("This browser could not start a recording.");
      return;
    }
    rec.ondataavailable = (ev) => {
      if (ev.data.size) chunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
      chunksRef.current = [];
      recRef.current = null;
      stopTracks();
      setLocalOn(false);
      void stopServer();
      if (abandonRef.current || !blob.size) return;
      void upload(blob).catch((e) => setError(e instanceof Error ? e.message : "Transcription failed"));
    };
    recRef.current = rec;
    rec.start();
    const at = Date.now();
    setStarted(at);
    setNow(at);
    setLocalOn(true);
    setRecording({
      userName: officerName,
      userEmail: "",
      startedAt: new Date(at).toISOString(),
    });
  }

  function stopLocal() {
    abandonRef.current = false;
    if (recRef.current && recRef.current.state !== "inactive") recRef.current.stop();
    else void stopServer();
  }

  const showLive = Boolean(recording || localOn);
  const who = recording?.userName || recording?.userEmail || officerName;
  const since = recording ? new Date(recording.startedAt).getTime() : started;

  return (
    <section id="minutes-listen" className="card" style={{ margin: "1rem 0" }}>
      <h2 style={{ marginTop: 0 }}>Meeting minutes</h2>
      <p className="muted tiny">
        This is separate from the message microphone. A tap there only dictates into the SISec
        box. Recording a meeting starts only from the button in this section, and only after the
        lodge has allowed it. The result is a draft. It is not published by itself.
      </p>
      <p className="tiny muted">
        LodgeWare does not give legal advice. The switch below only stores that an officer says
        the lodge rules permit recording.
      </p>
      {allowed ? (
        <p className="tiny">
          An officer confirmed on {allowedAt ? new Date(allowedAt).toLocaleString() : "file"}
          {allowedBy ? ` (${allowedBy})` : ""} that the lodge rules permit recording to draft minutes.
        </p>
      ) : (
        <p>Meeting recording is off for this lodge.</p>
      )}
      {canToggle ? (
        <form className="stack" action={saveMinutesRecordingPermission}>
          <input type="hidden" name="returnTo" value={returnTo} />
          <input type="hidden" name="allowed" value={allowed ? "0" : "1"} />
          {allowed ? null : (
            <label className="check-row">
              <input type="checkbox" name="confirmRules" required />
              <span>Our lodge rules permit recording the meeting to draft minutes.</span>
            </label>
          )}
          <button type="submit">{allowed ? "Turn meeting recording off" : "Save this confirmation"}</button>
        </form>
      ) : null}

      {allowed ? (
        <div style={{ marginTop: "0.8rem" }}>
          {showLive ? (
            <div className="sisec-live" role="status">
              <span className="sisec-live-dot" aria-hidden />
              <span>
                Recording the meeting — started by {who} — {formatDuration(now - since)}
              </span>
              <button type="button" onClick={stopLocal}>
                Stop
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => void start()}>
              Record the meeting to draft minutes
            </button>
          )}
        </div>
      ) : null}

      {error ? <p className="flash">{error}</p> : null}
      {keptUrl ? (
        <div>
          <p className="tiny">The audio stayed on this device. It was not stored on the server.</p>
          <audio controls src={keptUrl} />
          <p>
            <a href={keptUrl} download="meeting-recording.webm">
              Download
            </a>{" "}
            <button
              type="button"
              className="danger"
              onClick={() => {
                URL.revokeObjectURL(keptUrl);
                setKeptUrl(null);
              }}
            >
              Discard recording
            </button>
          </p>
        </div>
      ) : null}
      {draftNote ? <p>{draftNote}</p> : null}

      {drafts.length > 0 ? (
        <div style={{ marginTop: "1rem" }}>
          <h3>Draft minutes</h3>
          {drafts.map((d) => (
            <article key={d.id} className="card">
              <p className="tiny muted">Draft — not published · {d.kind}</p>
              {canPublish ? (
                <form className="stack" action={publishMinutesDraftAction}>
                  <input type="hidden" name="returnTo" value={returnTo} />
                  <input type="hidden" name="id" value={d.id} />
                  <label>
                    Title
                    <input name="title" required maxLength={200} defaultValue={d.title} />
                  </label>
                  <label>
                    Meeting date
                    <input name="meetingDate" type="date" required defaultValue={d.meetingDate} />
                  </label>
                  <label>
                    Kind
                    <select name="kind" defaultValue={d.kind}>
                      <option value="stated">Stated</option>
                      <option value="special">Special</option>
                      <option value="emergent">Emergent</option>
                    </select>
                  </label>
                  <label>
                    Summary
                    <textarea name="summary" rows={8} defaultValue={d.summary} />
                  </label>
                  <button type="submit">Publish into the minutes archive</button>
                </form>
              ) : (
                <>
                  <h3>{d.title}</h3>
                  <p style={{ whiteSpace: "pre-wrap" }}>{d.summary}</p>
                  <p className="tiny muted">The Secretary or Worshipful Master publishes this draft.</p>
                </>
              )}
              <form action={discardMinutesDraftAction}>
                <input type="hidden" name="returnTo" value={returnTo} />
                <input type="hidden" name="id" value={d.id} />
                <button type="submit" className="danger">
                  Discard draft
                </button>
              </form>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}
