"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { saveRegionDraft } from "@/lib/site-draft-actions";
import { useEditChrome } from "@/components/EditMode";
import {
  addPageSection,
  deletePageSection,
  joinPageSections,
  movePageSection,
  splitPageSections,
} from "@/lib/site-regions";

export function EditableRegion({
  regionKey,
  label,
  canEdit,
  kind,
  title,
  body,
  baseTitle,
  baseBody,
  sourceLabel = "",
  sourceUrl = "",
  creditDate = "",
  creditAfter = "",
  children,
}: {
  regionKey: string;
  label: string;
  canEdit: boolean;
  kind: "text" | "markdown" | "page" | "gallery" | "credit";
  title?: string;
  body: string;
  baseTitle?: string;
  baseBody: string;
  sourceLabel?: string;
  sourceUrl?: string;
  creditDate?: string;
  creditAfter?: string;
  children: ReactNode;
}) {
  const path = usePathname() || "/";
  const chrome = useEditChrome();
  const [open, setOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState(title ?? "");
  const [draftBody, setDraftBody] = useState(body);
  const [sections, setSections] = useState(() => splitPageSections(body));
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const field = panelRef.current?.querySelector<HTMLElement>("textarea, input:not([type='hidden'])");
    field?.focus();
  }, [open]);

  if (!canEdit || !chrome) return <>{children}</>;

  function applySections(next: { heading: string; body: string }[]) {
    setSections(next);
    setDraftBody(joinPageSections(next));
  }

  return (
    <div className={`edit-region${open ? " is-open" : ""}`}>
      {children}
      {open ? (
        <div ref={panelRef} className="edit-region-panel" role="region" aria-labelledby={`${regionKey}-label`}>
          <h3 id={`${regionKey}-label`}>Edit {label}</h3>
          <p className="tiny">Saved as a draft. Visitors do not see it until you confirm.</p>
          <form className="stack" action={saveRegionDraft}>
            <input type="hidden" name="regionKey" value={regionKey} />
            <input type="hidden" name="returnTo" value={path} />
            <input type="hidden" name="baseTitle" value={baseTitle ?? ""} />
            <input type="hidden" name="baseBody" value={baseBody} />
            {kind === "page" || kind === "gallery" || kind === "credit" ? (
              <label htmlFor={`${regionKey}-title`}>
                {kind === "credit" ? "Link name" : "Title"}
                <input
                  id={`${regionKey}-title`}
                  name="title"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  required={kind !== "credit"}
                />
              </label>
            ) : (
              <input type="hidden" name="title" value={draftTitle} />
            )}
            <label htmlFor={`${regionKey}-body`}>
              {kind === "gallery" ? "Caption" : kind === "credit" ? "Text before the link" : kind === "text" ? label : "Body"}
              <textarea
                id={`${regionKey}-body`}
                name="body"
                rows={kind === "text" ? 4 : 10}
                value={draftBody}
                onChange={(e) => {
                  setDraftBody(e.target.value);
                  if (kind === "page") setSections(splitPageSections(e.target.value));
                }}
              />
            </label>
            {kind === "page" ? (
              <div className="edit-sections">
                <p className="tiny">Sections in this page. Adding one does not create a new public page.</p>
                <ul>
                  {sections.map((section, index) => (
                    <li key={`${section.heading}-${index}`}>
                      <span>{section.heading || "Introduction"}</span>
                      <button type="button" onClick={() => applySections(movePageSection(sections, index, "up"))} disabled={index === 0}>
                        Move up
                      </button>
                      <button
                        type="button"
                        onClick={() => applySections(movePageSection(sections, index, "down"))}
                        disabled={index === sections.length - 1}
                      >
                        Move down
                      </button>
                      <button type="button" onClick={() => applySections(deletePageSection(sections, index))} disabled={sections.length <= 1}>
                        Delete section
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => applySections(addPageSection(sections))}>
                  Add section
                </button>
              </div>
            ) : null}
            {kind === "markdown" || kind === "page" ? (
              <div className="md-preview prose prose-md" aria-label="Draft preview">
                {draftBody ? <SafeMarkdown source={draftBody} /> : <p className="muted">Nothing to preview yet.</p>}
              </div>
            ) : null}
            {kind === "credit" ? (
              <>
                <label htmlFor={`${regionKey}-url`}>
                  Link address
                  <input id={`${regionKey}-url`} name="sourceUrl" defaultValue={sourceUrl} placeholder="https://" />
                  <span className="field-help">Visitors see the link name, not this address.</span>
                </label>
                <label htmlFor={`${regionKey}-after`}>
                  Text after the link
                  <input id={`${regionKey}-after`} name="creditAfter" defaultValue={creditAfter} />
                </label>
              </>
            ) : null}
            {kind === "gallery" ? (
              <>
                <label htmlFor={`${regionKey}-source`}>
                  Credit source
                  <input
                    id={`${regionKey}-source`}
                    name="sourceLabel"
                    defaultValue={sourceLabel}
                    maxLength={80}
                    placeholder="Lodge archive"
                  />
                </label>
                <label htmlFor={`${regionKey}-url`}>
                  Source link
                  <input id={`${regionKey}-url`} name="sourceUrl" defaultValue={sourceUrl} placeholder="https://" />
                  <span className="field-help">Visitors see the source name, not this address.</span>
                </label>
                <label htmlFor={`${regionKey}-date`}>
                  Date
                  <input id={`${regionKey}-date`} name="creditDate" type="date" defaultValue={creditDate} />
                </label>
                <label htmlFor={`${regionKey}-file`}>
                  Replace image
                  <input id={`${regionKey}-file`} name="file" type="file" accept="image/jpeg,image/png,image/webp,image/gif" />
                  <span className="field-help">The new picture replaces this one when you confirm.</span>
                </label>
              </>
            ) : null}
            <div className="builder-actions">
              <button type="submit">Save as draft</button>
              <button type="button" className="builder-cancel" onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
          </form>
        </div>
      ) : (
        <button type="button" className="edit-region-toggle" aria-expanded={false} onClick={() => setOpen(true)}>
          Edit {label}
        </button>
      )}
    </div>
  );
}
