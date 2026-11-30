"use client";

import { useEffect, useState, useTransition } from "react";
import {
  draftDiffersFromSaved,
  pageDraftKey,
  parsePageDraft,
  serializePageDraft,
  type PageDraft,
} from "@/lib/page-draft";
import { renderSafeMarkdown } from "@/lib/content-sanitize";

export function PublicPageEditor({
  slug,
  label,
  defaultTitle,
  defaultBody,
  publicHref,
  lastUpdated,
  action,
  onDraftChange,
  onSaved,
}: {
  slug: string;
  label: string;
  defaultTitle: string;
  defaultBody: string;
  publicHref: string;
  lastUpdated?: string;
  action: (formData: FormData) => Promise<void>;
  /** Fires as the officer types so a surrounding preview can update. Does not save. */
  onDraftChange?: (draft: { title: string; body: string }) => void;
  onSaved?: (draft: { title: string; body: string }) => void;
}) {
  const key = pageDraftKey(slug);
  const [title, setTitle] = useState(defaultTitle);
  const [body, setBody] = useState(defaultBody);
  const [restored, setRestored] = useState(false);
  const [ready, setReady] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const draft = parsePageDraft(window.localStorage.getItem(key));
    if (draft && draftDiffersFromSaved(draft, { title: defaultTitle, body: defaultBody })) {
      setTitle(draft.title);
      setBody(draft.body);
      setRestored(true);
    }
    setReady(true);
  }, [key, defaultTitle, defaultBody]);

  useEffect(() => {
    if (!ready) return;
    onDraftChange?.({ title, body });
  }, [ready, title, body, onDraftChange]);

  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => {
      const draft: PageDraft = { title, body, savedAt: Date.now() };
      if (draftDiffersFromSaved(draft, { title: defaultTitle, body: defaultBody })) {
        window.localStorage.setItem(key, serializePageDraft(draft));
      } else {
        window.localStorage.removeItem(key);
        setRestored(false);
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [title, body, ready, key, defaultTitle, defaultBody]);

  function discardDraft() {
    window.localStorage.removeItem(key);
    setTitle(defaultTitle);
    setBody(defaultBody);
    setRestored(false);
    setError(null);
  }

  function onSubmit(formData: FormData) {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      try {
        await action(formData);
        window.localStorage.removeItem(key);
        setRestored(false);
        setSaved(true);
        onSaved?.({ title, body });
      } catch (e) {
        setError(
          e instanceof Error && e.message
            ? e.message
            : "Save failed. Your draft is still on this device.",
        );
      }
    });
  }

  return (
    <form className="stack card" action={onSubmit} style={{ margin: "1rem 0" }}>
      <h3 style={{ margin: 0 }}>{label}</h3>
      <input type="hidden" name="slug" value={slug} />
      {restored ? (
        <p className="muted tiny" role="status">
          Restored an unsaved draft from this browser.{" "}
          <button type="button" className="tap-link" onClick={discardDraft}>
            Discard draft
          </button>
        </p>
      ) : null}
      {saved ? (
        <p className="flash flash-ok" role="status">Saved. The public page is updated.</p>
      ) : null}
      {error ? (
        <p className="flash flash-error" role="alert">
          {error}
        </p>
      ) : null}
      <label>
        Title
        <input
          name="title"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <div className="editor-tabs" role="tablist" aria-label={`${label} editor`}>
        <button type="button" role="tab" aria-selected={!preview} className={preview ? "tab-off" : "tab-on"} onClick={() => setPreview(false)}>
          Write
        </button>
        <button type="button" role="tab" aria-selected={preview} className={preview ? "tab-on" : "tab-off"} onClick={() => setPreview(true)}>
          Preview
        </button>
      </div>
      <label style={preview ? { display: "none" } : undefined}>
        Body
        <textarea
          name="body"
          rows={12}
          value={body}
          onChange={(e) => { setBody(e.target.value); setSaved(false); }}
        />
      </label>
      {preview ? (
        <div
          className="md-preview prose prose-md"
          aria-label="Preview"
          dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(body) || "<p class=\"muted\">Nothing to preview yet.</p>" }}
        />
      ) : null}
      <p className="tiny muted">
        Public page:{" "}
        <a href={publicHref} target="_blank" rel="noreferrer">
          {publicHref}
        </a>
        {lastUpdated ? ` · last updated ${lastUpdated}` : ""}
      </p>
      <button type="submit" disabled={pending}>
        {pending ? "Saving…" : `Save ${label}`}
      </button>
    </form>
  );
}
