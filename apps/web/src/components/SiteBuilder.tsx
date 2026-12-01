"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmButton } from "@/components/ConfirmButton";
import { MasonryView } from "@/components/MasonryView";
import { PublicPageEditor } from "@/components/PublicPageEditor";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { masonryDocumentFromStored } from "@/lib/masonry-document";
import { SettingsField } from "@/components/SettingsField";
import { renderSafeMarkdown } from "@/lib/content-sanitize";
import { draftDiffersFromSaved, pageDraftKey, parsePageDraft } from "@/lib/page-draft";
import { CUSTOM_PAGE_MAX } from "@/lib/record-rules";
import {
  BUILDER_HOME_REGIONS,
  SITE_BUILDER_PATH,
  homeLeadText,
  homeShowsOfficers,
  homeShowsSince,
  isSafePublicImagePath,
  withHomeField,
  type BuilderHomeValues,
  type PublicOfficerLine,
} from "@/lib/site-builder";
import { SECTION_FIELDS } from "@/lib/site-settings";

export type BuilderPageModel = {
  canSettings: boolean;
  lodgeName: string;
  lodgeNumber: string;
  displayName: string;
  automaticLead: string;
  showContact: boolean;
  phone: string;
  email: string;
  phoneHref: string;
  facebookUrl: string;
  facebookLinkText: string;
  facebookButtonText: string;
  showInlineFacebook: boolean;
  showCalendar: boolean;
  jurisdictionUrl: string;
  jurisdictionText: string;
  statedMeeting: string;
  meetingTime: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  venueNote: string;
  officers: PublicOfficerLine[];
  heroFallbackSrc: string;
  heroFallbackAlt: string;
  heroFallbackCaption: string;
  heroDefaultAlt: string;
  heroDefaultCaption: string;
  heroCaptionSuffix: string;
  heroChoices: { imagePath: string; label: string }[];
  home: BuilderHomeValues;
  pages: {
    slug: "history" | "what-is-masonry";
    label: string;
    title: string;
    body: string;
    updatedAt: string;
  }[];
  customPages: { id: string; slug: string; title: string; body: string; published: boolean }[];
  initialPage: string;
};

type FormAction = (formData: FormData) => Promise<void>;
type PageDraft = { title: string; body: string };
type CustomDraft = { title: string; slug: string; body: string; published: boolean };

const LEAVE_MSG = "Leave without saving? The public site will keep the saved page.";

function pictureOf(values: BuilderHomeValues, data: BuilderPageModel) {
  const configured = isSafePublicImagePath(values.heroImage);
  const fallback = isSafePublicImagePath(data.heroFallbackSrc) ? data.heroFallbackSrc : "";
  const src = configured ? values.heroImage.trim() : fallback;
  const alt = configured ? values.heroImageAlt.trim() || data.heroDefaultAlt : data.heroFallbackAlt;
  const caption = configured
    ? values.heroImageCaption.trim() || values.heroImageAlt.trim() || data.heroDefaultCaption
    : data.heroFallbackCaption;
  return { src, alt, caption };
}

export function SiteBuilder({
  data,
  saveHome,
  savePage,
  saveCustom,
  addCustom,
  removeCustom,
}: {
  data: BuilderPageModel;
  saveHome: FormAction;
  savePage: FormAction;
  saveCustom: FormAction;
  addCustom: FormAction;
  removeCustom: FormAction;
}) {
  const router = useRouter();
  const [pageId, setPageId] = useState(data.initialPage);
  const [editing, setEditing] = useState<string | null>(null);
  const [homeDraft, setHomeDraft] = useState(data.home);
  const [pageDrafts, setPageDrafts] = useState<Record<string, PageDraft>>({});
  const [customDrafts, setCustomDrafts] = useState<Record<string, CustomDraft>>({});
  const [addDraft, setAddDraft] = useState<CustomDraft>({ title: "", slug: "", body: "", published: true });
  const [localSaved, setLocalSaved] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const pagesRef = useRef(data.pages);
  pagesRef.current = data.pages;
  const pagesKey = data.pages.map((p) => `${p.slug}\u0000${p.title}\u0000${p.body}`).join("\u0001");

  const homeValues = editing?.startsWith("home.") ? homeDraft : data.home;

  function unsavedWillBeLost(): boolean {
    if (!editing) return false;
    if (editing.startsWith("home.")) return JSON.stringify(homeDraft) !== JSON.stringify(data.home);
    if (editing === "add") {
      return addDraft.title !== "" || addDraft.slug !== "" || addDraft.body !== "" || addDraft.published !== true;
    }
    if (editing.startsWith("custom:")) {
      const id = editing.slice("custom:".length);
      const saved = data.customPages.find((p) => p.id === id);
      const draft = customDrafts[id];
      if (!saved || !draft) return false;
      return (
        draft.title !== saved.title ||
        draft.slug !== saved.slug ||
        draft.body !== saved.body ||
        draft.published !== saved.published
      );
    }
    return false;
  }

  function confirmLeave(): boolean {
    if (!unsavedWillBeLost()) return true;
    return window.confirm(LEAVE_MSG);
  }

  const dirtyRef = useRef(false);
  dirtyRef.current = unsavedWillBeLost();
  const cancelRef = useRef<() => void>(() => {});
  cancelRef.current = () => {
    if (!confirmLeave()) return;
    setHomeDraft(data.home);
    setEditing(null);
    if (pageId === "add") setPageId("home");
  };

  useEffect(() => {
    setPageDrafts((prev) => {
      const copy = { ...prev };
      let changed = false;
      for (const p of pagesRef.current) {
        const saved = { title: p.title, body: p.body };
        const existing = copy[p.slug];
        if (existing && existing.title === saved.title && existing.body === saved.body) {
          delete copy[p.slug];
          changed = true;
          continue;
        }
        if (!existing) {
          const raw = parsePageDraft(window.localStorage.getItem(pageDraftKey(p.slug)));
          if (raw && draftDiffersFromSaved(raw, saved)) {
            copy[p.slug] = { title: raw.title, body: raw.body };
            changed = true;
          }
        }
      }
      return changed ? copy : prev;
    });
  }, [pagesKey]);

  useEffect(() => {
    function onLeave(e: BeforeUnloadEvent) {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, []);

  useEffect(() => {
    if (!editing) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      cancelRef.current();
    }
    window.addEventListener("keydown", onKey);
    const field = editorRef.current?.querySelector<HTMLElement>(
      "input:not([type='hidden']), textarea, select",
    );
    field?.focus();
    editorRef.current?.scrollIntoView({ block: "nearest" });
    return () => window.removeEventListener("keydown", onKey);
  }, [editing]);

  function selectPage(id: string) {
    const nextEditing = id === "home" ? null : id;
    if (id === pageId && editing === nextEditing) return;
    if (!confirmLeave()) return;
    setHomeDraft(data.home);
    setPageId(id);
    setEditing(nextEditing);
    setNotice(null);
    if (id.startsWith("custom:")) {
      const cp = data.customPages.find((p) => `custom:${p.id}` === id);
      if (cp) {
        setCustomDrafts((prev) => ({
          ...prev,
          [cp.id]: { title: cp.title, slug: cp.slug, body: cp.body, published: cp.published },
        }));
      }
    }
    if (id === "add") setAddDraft({ title: "", slug: "", body: "", published: true });
  }

  function beginRegion(id: string) {
    if (editing === id) return;
    if (!confirmLeave()) return;
    setHomeDraft(data.home);
    setPageId("home");
    setEditing(id);
    setNotice(null);
  }

  const onFixedDraft = useCallback((draft: PageDraft) => {
    setPageDrafts((prev) => {
      const slug = pageId;
      if (slug !== "history" && slug !== "what-is-masonry") return prev;
      const cur = prev[slug];
      if (cur && cur.title === draft.title && cur.body === draft.body) return prev;
      return { ...prev, [slug]: draft };
    });
  }, [pageId]);

  function fixedSaved(slug: string) {
    return data.pages.find((p) => p.slug === slug);
  }

  function fixedShowsUnpublished(slug: string): boolean {
    const saved = fixedSaved(slug);
    const draft = pageDrafts[slug];
    if (!saved || !draft) return false;
    if (draft.title === saved.title && draft.body === saved.body) return false;
    return localSaved[slug] !== `${draft.title}\u0000${draft.body}`;
  }

  const unpublished =
    unsavedWillBeLost() ||
    ((pageId === "history" || pageId === "what-is-masonry") && fixedShowsUnpublished(pageId));

  const facebookUrl = data.facebookUrl.startsWith("https://") ? data.facebookUrl : "";
  const jurisdictionUrl = data.jurisdictionUrl.startsWith("http://") || data.jurisdictionUrl.startsWith("https://")
    ? data.jurisdictionUrl
    : "";

  function homeEditor(regionId: string) {
    const region = BUILDER_HOME_REGIONS.find((item) => item.id === regionId);
    if (!region || !data.canSettings) return null;
    const visible = new Set<string>(region.fields);
    return (
      <div ref={editorRef} className="builder-editor" role="region" aria-labelledby="builder-editor-title">
        <h3 id="builder-editor-title">{region.label}</h3>
        <p className="tiny muted">Visitors still see the saved page until you save.</p>
        <form className="stack" action={saveHome}>
          <input type="hidden" name="section" value="home" />
          <input type="hidden" name="returnTo" value={SITE_BUILDER_PATH} />
          {visible.has("heroImage") ? (
            <label htmlFor="b-heroImage">
              Main picture
              <select
                id="b-heroImage"
                name="heroImage"
                value={homeDraft.heroImage}
                onChange={(e) => setHomeDraft((prev) => withHomeField(prev, "heroImage", e.target.value))}
              >
                <option value="">Automatic (newest gallery photo)</option>
                {data.heroChoices.map((choice) => (
                  <option key={choice.imagePath} value={choice.imagePath}>
                    {choice.label}
                  </option>
                ))}
              </select>
              <span className="field-help">Or upload a new picture from the form editor.</span>
            </label>
          ) : (
            <input type="hidden" name="heroImage" value={homeDraft.heroImage} />
          )}
          {SECTION_FIELDS.home.map((def) => {
            if (visible.has(def.name)) {
              const current = homeDraft[def.name as keyof BuilderHomeValues];
              return (
                <SettingsField
                  key={def.name}
                  def={def}
                  idPrefix="b"
                  value={current}
                  placeholder={
                    def.name === "heroLead"
                      ? "Automatic sentence from the city and meeting schedule"
                      : undefined
                  }
                  onValue={(value) => setHomeDraft((prev) => withHomeField(prev, def.name, value))}
                />
              );
            }
            if (def.kind === "checkbox") {
              const saved = homeDraft[def.name as keyof BuilderHomeValues] === true;
              return saved ? <input key={def.name} type="hidden" name={def.name} value="on" /> : null;
            }
            const raw = homeDraft[def.name as keyof BuilderHomeValues];
            return (
              <input key={def.name} type="hidden" name={def.name} value={typeof raw === "string" ? raw : ""} />
            );
          })}
          <div className="builder-actions">
            <button type="submit">{region.saveLabel}</button>
            <button type="button" className="builder-cancel" onClick={() => cancelRef.current()}>
              Cancel
            </button>
          </div>
        </form>
        {regionId === "home.picture" ? (
          <p>
            <a className="tap-link" href="/portal/site#home">
              Upload a new picture in the form editor
            </a>
          </p>
        ) : null}
      </div>
    );
  }

  function homePreview() {
    const lead = homeLeadText(homeValues.heroLead, data.automaticLead);
    const showOfficers = homeShowsOfficers(homeValues, data.officers.length);
    const showSince = homeShowsSince(homeValues);
    const picture = pictureOf(homeValues, data);
    const showContact = data.showContact && (data.phone || data.email);
    return (
      <div className="wrap">
        {!data.canSettings ? (
          <p className="card">
            Home page wording is changed by the Worshipful Master, the Secretary, or an admin.
            You can still edit History, What is Masonry, and custom pages.
          </p>
        ) : null}
        <section className="hero">
          <div>
            {homeValues.heroBadge ? <p className="badge">{homeValues.heroBadge}</p> : null}
            {data.canSettings && editing !== "home.badge" ? (
              <button type="button" className="builder-edit" onClick={() => beginRegion("home.badge")}>
                {homeValues.heroBadge ? "Edit badge" : "Add a badge"}
              </button>
            ) : null}
            {editing === "home.badge" ? homeEditor("home.badge") : null}
            <p className="builder-lodge-name">
              {data.lodgeName}
              <br />
              No. {data.lodgeNumber}
            </p>
            {data.canSettings ? (
              <p>
                <a className="tap-link" href="/portal/site#identity">
                  Edit the lodge name
                </a>
              </p>
            ) : null}
            {editing === "home.lead" ? (
              <p className="lead">{lead}</p>
            ) : data.canSettings ? (
              <button type="button" className="builder-hit" onClick={() => beginRegion("home.lead")}>
                <span className="lead">{lead}</span>
                <span className="builder-hit-label">Edit intro</span>
              </button>
            ) : (
              <p className="lead">{lead}</p>
            )}
            {editing === "home.lead" ? homeEditor("home.lead") : null}
            {showOfficers ? (
              <div className="hero-officers">
                <h2>{homeValues.heroOfficersTitle}</h2>
                <ul>
                  {data.officers.map((officer) => (
                    <li key={officer.id}>
                      {officer.title} — {officer.holderName}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {data.canSettings && editing !== "home.officers" ? (
              <button type="button" className="builder-edit" onClick={() => beginRegion("home.officers")}>
                Edit officers list
              </button>
            ) : null}
            {editing === "home.officers" ? homeEditor("home.officers") : null}
            <p>
              <a className="tap-link" href="/portal/officers">
                Edit officer names
              </a>
            </p>
            {showContact || data.showInlineFacebook ? (
              <p className="hero-contact">
                {data.showContact && data.phone ? (
                  <>
                    Phone <a href={data.phoneHref || undefined}>{data.phone}</a>
                    {data.email ? ". " : data.showInlineFacebook ? ". " : "."}
                  </>
                ) : null}
                {data.showContact && data.email ? (
                  <>
                    Email <a href={`mailto:${data.email}`}>{data.email}</a>
                    {data.showInlineFacebook ? ". " : "."}
                  </>
                ) : null}
                {data.showInlineFacebook && facebookUrl ? (
                  <a href={facebookUrl} target="_blank" rel="noopener noreferrer">
                    {data.facebookLinkText || "Facebook"}
                  </a>
                ) : null}
              </p>
            ) : null}
            {data.canSettings ? (
              <p className="builder-also">
                <a className="tap-link" href="/portal/site#contact">Edit contact</a>
                <a className="tap-link" href="/portal/site#social">Edit Facebook</a>
              </p>
            ) : null}
            <div className="cta-row">
              <Link className="btn btn-primary" href="/join">Petition to join</Link>
              <Link className="btn btn-secondary" href="/visit">Visit / Contact</Link>
              {facebookUrl ? (
                <a className="btn btn-secondary" href={facebookUrl} target="_blank" rel="noopener noreferrer">
                  {data.facebookButtonText || "Visit us on Facebook"}
                </a>
              ) : null}
              <Link className="btn btn-secondary" href="/portal">Member login</Link>
            </div>
          </div>
          <div>
            {picture.src ? (
              <figure className="hero-panel">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={picture.src} alt={picture.alt} width={768} height={576} />
                <figcaption>
                  {picture.caption}
                  {data.heroCaptionSuffix ? ` ${data.heroCaptionSuffix}` : ""}{" "}
                  <Link href="/gallery">See gallery</Link>
                </figcaption>
              </figure>
            ) : (
              <p className="tiny muted">No picture yet. Visitors do not see a main picture.</p>
            )}
            {data.canSettings && editing !== "home.picture" ? (
              <button type="button" className="builder-edit" onClick={() => beginRegion("home.picture")}>
                Edit main picture
              </button>
            ) : null}
            {editing === "home.picture" ? homeEditor("home.picture") : null}
            <p>
              <a className="tap-link" href="/portal/site#gallery">Edit gallery</a>
            </p>
          </div>
        </section>
        <section className="section grid-2">
          <article className="card">
            <h2>Stated meetings</h2>
            <p>
              <strong>{data.statedMeeting}</strong>
              <br />
              {data.meetingTime}
            </p>
            <p className="muted">
              {data.street}
              {data.street ? ", " : ""}
              {data.city}
              {data.state ? `, ${data.state}` : ""} {data.zip}
              {data.venueNote ? (
                <>
                  <br />
                  {data.venueNote}
                </>
              ) : null}
            </p>
            <p>
              {data.showCalendar ? (
                <Link href="/calendar">Full calendar of events →</Link>
              ) : (
                <Link href="/visit">Visit / Contact →</Link>
              )}
            </p>
            <p className="builder-also">
              <a className="tap-link" href="/portal/calendar">Edit events</a>
              {data.canSettings ? <a className="tap-link" href="/portal/site#meetings">Edit meetings</a> : null}
            </p>
          </article>
          <article className="card">
            {showSince ? (
              <>
                <h2>{homeValues.sinceTitle}</h2>
                <p>{homeValues.sinceBody}</p>
              </>
            ) : (
              <>
                <h2>About the lodge</h2>
                <p>Learn our history and how to visit or petition for membership.</p>
              </>
            )}
            <p>
              <Link href="/history">Read our history →</Link>
            </p>
            {data.canSettings && editing !== "home.since" ? (
              <button type="button" className="builder-edit" onClick={() => beginRegion("home.since")}>
                Edit history box
              </button>
            ) : null}
            {editing === "home.since" ? homeEditor("home.since") : null}
          </article>
        </section>
      </div>
    );
  }

  function fixedPreview(slug: "history" | "what-is-masonry") {
    const saved = fixedSaved(slug);
    if (!saved) return null;
    const draft = pageDrafts[slug] ?? { title: saved.title, body: saved.body };
    const open = editing === slug;
    const masonry =
      slug === "what-is-masonry"
        ? masonryDocumentFromStored(draft.body, {
            markdown: draft.body,
            tiles: [],
            petition: {
              before: "Ready to take the next step?",
              label: `Petition ${data.displayName}`,
              href: "/join",
            },
            jurisdiction: jurisdictionUrl
              ? {
                  before: "Learn more from the",
                  label: data.jurisdictionText || "Grand Lodge",
                  href: jurisdictionUrl,
                }
              : null,
          })
        : null;
    return (
      <div className="wrap section">
        <h2 className="builder-page-title">{draft.title || saved.label}</h2>
        {masonry ? (
          <MasonryView doc={masonry} />
        ) : draft.body ? (
          <SafeMarkdown source={draft.body} />
        ) : (
          <p className="muted">This page has no text yet.</p>
        )}
        {slug === "what-is-masonry" ? (
          <p>
            <Link className="tap-link" href="/what-is-masonry">
              Edit blocks and slides on the Masonry page
            </Link>
            . Save as a draft there. Confirm publish stays on this page, and Revert to draft loads an earlier version
            without publishing it.
          </p>
        ) : open ? (
          <div ref={editorRef} className="builder-editor" role="region" aria-label={`Edit ${saved.label}`}>
            <PublicPageEditor
              slug={slug}
              label={saved.label}
              defaultTitle={saved.title}
              defaultBody={saved.body}
              publicHref={slug === "history" ? "/history" : "/what-is-masonry"}
              lastUpdated={saved.updatedAt || undefined}
              action={savePage}
              onDraftChange={onFixedDraft}
              onSaved={(next) => {
                setLocalSaved((prev) => ({ ...prev, [slug]: `${next.title}\u0000${next.body}` }));
                setPageDrafts((prev) => ({ ...prev, [slug]: next }));
                setNotice(`Saved. ${saved.label} is updated on the public site.`);
                setEditing(null);
                router.refresh();
              }}
            />
            <button type="button" className="builder-edit builder-cancel" onClick={() => cancelRef.current()}>
              Close
            </button>
          </div>
        ) : (
          <button type="button" className="builder-edit" onClick={() => selectPage(slug)}>
            Edit {saved.label}
          </button>
        )}
      </div>
    );
  }

  function customPreview(cp: BuilderPageModel["customPages"][number]) {
    const open = editing === `custom:${cp.id}`;
    const draft = open
      ? customDrafts[cp.id] ?? { title: cp.title, slug: cp.slug, body: cp.body, published: cp.published }
      : { title: cp.title, slug: cp.slug, body: cp.body, published: cp.published };
    const addressChanged = draft.slug !== cp.slug;
    return (
      <div className="wrap section">
        {draft.published ? null : (
          <p className="flash" role="status">
            Visitors cannot see this page. It stays off the public site until you show it and save.
          </p>
        )}
        <h2 className="builder-page-title">{draft.title || "Untitled page"}</h2>
        {draft.body ? <SafeMarkdown source={draft.body} /> : <p className="muted">This page has no text yet.</p>}
        <p className="tiny muted">
          Public address: /p/{draft.slug || cp.slug}
          {addressChanged ? " — the address changes on the public site when you save." : ""}
        </p>
        {open ? (
          <div ref={editorRef} className="builder-editor" role="region" aria-labelledby="builder-editor-title">
            <h3 id="builder-editor-title">Edit {cp.title}</h3>
            <p className="tiny muted">Visitors still see the saved page until you save. Markdown is supported. HTML is escaped and will not run.</p>
            <form className="stack" action={saveCustom}>
              <input type="hidden" name="id" value={cp.id} />
              <input type="hidden" name="returnTo" value={SITE_BUILDER_PATH} />
              <label htmlFor={`cp-title-${cp.id}`}>
                Title
                <input
                  id={`cp-title-${cp.id}`}
                  name="title"
                  required
                  maxLength={200}
                  value={draft.title}
                  onChange={(e) =>
                    setCustomDrafts((prev) => ({ ...prev, [cp.id]: { ...draft, title: e.target.value } }))
                  }
                />
              </label>
              <label htmlFor={`cp-slug-${cp.id}`}>
                Page address
                <input
                  id={`cp-slug-${cp.id}`}
                  name="slug"
                  maxLength={60}
                  value={draft.slug}
                  onChange={(e) =>
                    setCustomDrafts((prev) => ({ ...prev, [cp.id]: { ...draft, slug: e.target.value } }))
                  }
                />
                <span className="field-help">Letters, numbers, and dashes. Changing it breaks old links.</span>
              </label>
              <label htmlFor={`cp-body-${cp.id}`}>
                Body
                <textarea
                  id={`cp-body-${cp.id}`}
                  name="body"
                  rows={10}
                  value={draft.body}
                  onChange={(e) =>
                    setCustomDrafts((prev) => ({ ...prev, [cp.id]: { ...draft, body: e.target.value } }))
                  }
                />
              </label>
              <div
                className="md-preview prose prose-md"
                aria-label="Markdown preview"
                dangerouslySetInnerHTML={{
                  __html: renderSafeMarkdown(draft.body) || "<p class=\"muted\">Nothing to preview yet.</p>",
                }}
              />
              <label className="check-row" htmlFor={`cp-published-${cp.id}`}>
                <input
                  id={`cp-published-${cp.id}`}
                  type="checkbox"
                  name="published"
                  checked={draft.published}
                  onChange={(e) =>
                    setCustomDrafts((prev) => ({ ...prev, [cp.id]: { ...draft, published: e.target.checked } }))
                  }
                />
                <span className="check-copy">
                  <strong>Visible on the public site</strong>
                </span>
              </label>
              <div className="builder-actions">
                <button type="submit">Save page</button>
                <button type="button" className="builder-cancel" onClick={() => cancelRef.current()}>
                  Cancel
                </button>
              </div>
            </form>
            <form action={removeCustom}>
              <input type="hidden" name="id" value={cp.id} />
              <input type="hidden" name="returnTo" value={SITE_BUILDER_PATH} />
              <ConfirmButton message={`Delete the page “${cp.title}”? It disappears from the site right away. Its text is kept in the change log.`}>
                Delete page
              </ConfirmButton>
            </form>
            <p>
              <a className="tap-link" href="/portal/site#custom-pages">Reorder pages in the form editor</a>
            </p>
          </div>
        ) : (
          <button type="button" className="builder-edit" onClick={() => selectPage(`custom:${cp.id}`)}>
            Edit this page
          </button>
        )}
      </div>
    );
  }

  function addPreview() {
    return (
      <div className="wrap section" ref={editorRef} role="region" aria-labelledby="builder-add-title">
        <h2 id="builder-add-title" className="builder-page-title">
          {addDraft.title || "New page"}
        </h2>
        <p className="flash" role="status">
          This page is not on the public site until you save.
        </p>
        {addDraft.body ? <SafeMarkdown source={addDraft.body} /> : null}
        <form className="stack builder-editor" action={addCustom}>
          <input type="hidden" name="returnTo" value={SITE_BUILDER_PATH} />
          <label htmlFor="add-title">
            Title
            <input
              id="add-title"
              name="title"
              required
              maxLength={200}
              value={addDraft.title}
              placeholder="Hall rental"
              onChange={(e) => setAddDraft((prev) => ({ ...prev, title: e.target.value }))}
            />
          </label>
          <label htmlFor="add-slug">
            Page address (optional)
            <input
              id="add-slug"
              name="slug"
              maxLength={60}
              value={addDraft.slug}
              placeholder="made from the title, e.g. hall-rental"
              onChange={(e) => setAddDraft((prev) => ({ ...prev, slug: e.target.value }))}
            />
          </label>
          <label htmlFor="add-body">
            Body
            <textarea
              id="add-body"
              name="body"
              rows={8}
              value={addDraft.body}
              onChange={(e) => setAddDraft((prev) => ({ ...prev, body: e.target.value }))}
            />
          </label>
          <label className="check-row" htmlFor="add-published">
            <input
              id="add-published"
              type="checkbox"
              name="published"
              checked={addDraft.published}
              onChange={(e) => setAddDraft((prev) => ({ ...prev, published: e.target.checked }))}
            />
            <span className="check-copy">
              <strong>Visible on the public site</strong>
            </span>
          </label>
          <div className="builder-actions">
            <button type="submit">Add page</button>
            <button type="button" className="builder-cancel" onClick={() => cancelRef.current()}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    );
  }

  const custom = data.customPages.find((cp) => pageId === `custom:${cp.id}`);

  return (
    <div className="site-builder">
      <p className="builder-status" role="status">
        {unpublished
          ? "Preview only. Visitors still see the saved page until you save."
          : "Showing the saved public page."}
      </p>
      {notice ? (
        <p className="flash flash-ok" role="status">
          {notice}
        </p>
      ) : null}
      <nav className="builder-pages" aria-label="Public pages">
        <button type="button" aria-current={pageId === "home" ? "page" : undefined} onClick={() => selectPage("home")}>
          Home
        </button>
        {data.pages.map((page) => (
          <button
            key={page.slug}
            type="button"
            aria-current={pageId === page.slug ? "page" : undefined}
            onClick={() => selectPage(page.slug)}
          >
            {page.label}
          </button>
        ))}
        {data.customPages.map((cp) => (
          <button
            key={cp.id}
            type="button"
            aria-current={pageId === `custom:${cp.id}` ? "page" : undefined}
            onClick={() => selectPage(`custom:${cp.id}`)}
          >
            {cp.title}
            {cp.published ? "" : " (hidden)"}
          </button>
        ))}
        {data.customPages.length < CUSTOM_PAGE_MAX ? (
          <button type="button" aria-current={pageId === "add" ? "page" : undefined} onClick={() => selectPage("add")}>
            Add a page
          </button>
        ) : (
          <p className="tiny muted">The limit of {CUSTOM_PAGE_MAX} custom pages is reached.</p>
        )}
      </nav>
      <nav className="builder-also" aria-label="Other website editors">
        <Link className="tap-link" href="/portal/site">Form editor</Link>
        <Link className="tap-link" href="/portal/site#gallery">Gallery</Link>
        <Link className="tap-link" href="/portal/calendar">Events</Link>
      </nav>
      <div className="builder-stage">
        <p className="tiny muted">Preview of what visitors see</p>
        {pageId === "home" ? homePreview() : null}
        {pageId === "history" || pageId === "what-is-masonry" ? fixedPreview(pageId) : null}
        {custom ? customPreview(custom) : null}
        {pageId === "add" ? addPreview() : null}
      </div>
      <noscript>
        <p>
          This preview needs JavaScript. Use the <a href="/portal/site">form editor</a> to save changes.
        </p>
      </noscript>
    </div>
  );
}
