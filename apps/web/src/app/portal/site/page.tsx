import Link from "next/link";
import { notFound } from "next/navigation";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { getLodge, getPetitionConfig, loadTenantFile } from "@/lib/tenant";
import { prisma } from "@/lib/db";
import { PUBLIC_PAGE_SLUGS } from "@/lib/content-sanitize";
import { canManageSiteSettings, hasAdminPowers } from "@/lib/roles";
import {
  defaultFooterLine,
  defaultHeaderLine,
  lodgeDisplayName,
  lodgeStyleLabel,
  safePublicImageSrc,
} from "@/lib/public-copy";
import {
  SECTION_FIELDS,
  SETTINGS_SECTIONS,
  currentValues,
  type FieldDef,
  type LodgeSettingsRow,
  type SettingsSectionId,
} from "@/lib/site-settings";
import { saveSiteSettings, uploadHeroImage } from "@/lib/site-settings-actions";
import { AffiliationForm } from "@/components/AffiliationForm";
import { PublicPageEditor } from "@/components/PublicPageEditor";
import { ConfirmButton } from "@/components/ConfirmButton";
import { PortalFlash, StickyHeaderOffset } from "@/components/PortalFlash";
import {
  addGalleryItem,
  removeGalleryItem,
  saveGalleryItem,
  savePublicPage,
} from "@/lib/site-actions";
import type { TenantConfig } from "@/lib/tenant";
import {
  addCustomPage,
  deleteCustomPage,
  moveCustomPage,
  saveCustomPage,
  setCustomPageVisible,
} from "@/lib/records-actions";
import { CUSTOM_PAGE_MAX, flashFrom } from "@/lib/record-rules";

export const dynamic = "force-dynamic";

const PAGE_LABELS: Record<string, string> = {
  history: "History",
  "what-is-masonry": "What is Masonry?",
};

const SECTION_INTRO: Record<SettingsSectionId, string> = {
  identity: "The lodge's name and number appear in the header, footer, browser title, and app name.",
  contact: "How people reach the lodge, and where to send mail such as petitions and dues.",
  meetings: "Shown on the home page, the Visit page, and the calendar.",
  home: "The main picture and the text at the top of the home page.",
  join: "The Join page and petition. Fee wording appears on the petition form and the Join page.",
  social: "Facebook link and button on the home page.",
  appearance: "Colors and the wording search engines and browser tabs show. Leave text blank to use the automatic wording shown in grey.",
};

const GALLERY_PER_PAGE = 24;

function first(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

function SettingsField({
  def,
  value,
  placeholder,
}: {
  def: FieldDef;
  value: string | boolean | undefined;
  placeholder?: string;
}) {
  const id = `f-${def.name}`;
  if (def.kind === "checkbox") {
    return (
      <label className="check-row" htmlFor={id}>
        <input id={id} type="checkbox" name={def.name} defaultChecked={value === true} />
        <span className="check-copy">
          <strong>{def.label}</strong>
          {def.help ? <span>{def.help}</span> : null}
        </span>
      </label>
    );
  }
  const str = typeof value === "string" ? value : "";
  const help = def.help ? <span className="field-help">{def.help}</span> : null;
  if (def.kind === "textarea") {
    return (
      <label htmlFor={id}>
        {def.label}
        <textarea id={id} name={def.name} rows={def.rows ?? 3} defaultValue={str} placeholder={placeholder} />
        {help}
      </label>
    );
  }
  if (def.kind === "select") {
    return (
      <label htmlFor={id}>
        {def.label}
        <select id={id} name={def.name} defaultValue={str}>
          {(def.options ?? []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {help}
      </label>
    );
  }
  if (def.kind === "color") {
    return (
      <label htmlFor={id} className="color-field">
        {def.label}
        <span className="color-row">
          <input id={id} type="color" name={def.name} defaultValue={str.toLowerCase()} />
          <code>{str}</code>
        </span>
      </label>
    );
  }
  const type =
    def.kind === "email" ? "email" : def.kind === "tel" ? "tel" : def.kind === "url" ? "url" : "text";
  const extra: Record<string, string> = {};
  if (def.kind === "zip") {
    extra.pattern = "\\d{5}(-\\d{4})?";
    extra.inputMode = "numeric";
    extra.title = "12345 or 12345-6789";
  }
  if (def.kind === "state") {
    extra.pattern = "[A-Za-z]{2}";
    extra.maxLength = "2";
    extra.title = "Two-letter state code";
  }
  if (def.kind === "money") {
    extra.inputMode = "decimal";
    extra.pattern = "\\$?\\d{1,5}(\\.\\d{1,2})?";
  }
  if (def.kind === "url") extra.pattern = "https://.*";
  return (
    <label htmlFor={id}>
      {def.label}
      <input
        id={id}
        type={type}
        name={def.name}
        defaultValue={str}
        required={def.required}
        placeholder={placeholder}
        {...extra}
      />
      {help}
    </label>
  );
}

function autoPlaceholders(tenant: TenantConfig, lodge: LodgeSettingsRow): Record<string, string> {
  const bare = { ...tenant, publicCopy: { ...(tenant.publicCopy ?? {}) } };
  delete bare.publicCopy.headerLine;
  delete bare.publicCopy.footerLine;
  const display = lodgeDisplayName(tenant);
  const style = lodgeStyleLabel(tenant);
  const schedule = [lodge.statedMeeting, lodge.meetingTime].filter(Boolean).join(" ");
  return {
    headerLine: `Automatic: ${defaultHeaderLine(bare)}`,
    footerLine: `Automatic: ${defaultFooterLine(bare)}`,
    titleDefault: `Automatic: ${display} | ${lodge.city}, ${lodge.state}`,
    titleTemplate: `Automatic: %s | ${display}`,
    metaDescription: `Automatic: ${display}${style ? ` ${style}` : ""}, ${lodge.city}, ${lodge.state}.${schedule ? ` Stated meetings ${schedule}.` : ""}`,
    heroLead: "Automatic sentence from the city and meeting schedule",
    contactLead: "Use the form below to contact the lodge.",
    petitionFeeHelp: "Please contact the lodge secretary for the current petition fee and payment details.",
    petitionFeeCashNote: "Same as the fee help above",
    facebookLinkText: "Facebook",
    facebookButtonText: "Visit us on Facebook",
  };
}

export default async function WebsiteEditorPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const officer = await getOfficerOrNull();
  if (!officer) notFound();
  const sp = (await searchParams) || {};
  const lodge = await getLodge();
  const tenant = loadTenantFile();
  const row = lodge as unknown as LodgeSettingsRow;
  const canSettings = canManageSiteSettings(officer.role);
  const petition = getPetitionConfig();
  const effective = {
    petitionEnabled: petition.enabled !== false,
    onlineEnabled: petition.onlineEnabled !== false,
    pdfEnabled: Boolean(petition.pdfEnabled),
  };
  const placeholders = autoPlaceholders(tenant, row);

  const saved = first(sp.saved);
  const error = first(sp.error);
  const errorSection = first(sp.section);
  const savedTitle = saved
    ? (SETTINGS_SECTIONS.find((s) => s.id === saved)?.title ?? "Settings")
    : null;

  const pages = await prisma.contentPage.findMany({
    where: { lodgeId: lodge.id, slug: { in: [...PUBLIC_PAGE_SLUGS] } },
  });
  const bySlug = new Map(pages.map((p) => [p.slug, p]));
  const custom = await prisma.contentPage.findMany({
    where: { lodgeId: lodge.id, custom: true },
    orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
  });
  const flash = flashFrom(sp);
  const flashFor = (anchor: string) =>
    flash.at === anchor && (flash.ok || flash.err) ? (
      <PortalFlash kind={flash.err ? "err" : "ok"}>{flash.err || flash.ok}</PortalFlash>
    ) : null;

  const galleryTotal = await prisma.galleryItem.count({ where: { lodgeId: lodge.id } });
  const galleryPages = Math.max(1, Math.ceil(galleryTotal / GALLERY_PER_PAGE));
  const gp = Math.min(galleryPages, Math.max(1, Number(first(sp.gp)) || 1));
  const gallery = await prisma.galleryItem.findMany({
    where: { lodgeId: lodge.id },
    orderBy: [{ takenAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }, { sortOrder: "asc" }],
    skip: (gp - 1) * GALLERY_PER_PAGE,
    take: GALLERY_PER_PAGE,
  });
  const heroChoices = await prisma.galleryItem.findMany({
    where: { lodgeId: lodge.id },
    orderBy: [{ takenAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    select: { imagePath: true, title: true },
    take: 300,
  });
  const albums = (
    await prisma.galleryItem.findMany({
      where: { lodgeId: lodge.id, album: { not: null } },
      distinct: ["album"],
      select: { album: true },
    })
  )
    .map((a) => a.album!)
    .sort();
  const eventCount = await prisma.event.count({ where: { lodgeId: lodge.id } });

  const heroCurrent = tenant.publicCopy?.heroImage ?? "";
  const heroPreview = safePublicImageSrc(heroCurrent) ?? heroChoices[0]?.imagePath ?? null;
  const heroInGallery = heroChoices.some((c) => c.imagePath === heroCurrent);

  const nav = [
    ...(canSettings ? SETTINGS_SECTIONS.map((s) => ({ id: s.id, title: s.title })) : []),
    { id: "pages", title: "Pages" },
    { id: "gallery", title: "Gallery" },
    { id: "events", title: "Events" },
  ];

  return (
    <div className="site-editor">
      <h1>Website</h1>
      <p className="muted">
        Settings and public content for {lodge.name} No. {lodge.number}. Every
        save goes live right away and is logged.
      </p>
      <StickyHeaderOffset />
      {savedTitle && !(canSettings && SETTINGS_SECTIONS.some((s) => s.id === saved)) ? (
        <PortalFlash kind="ok">{savedTitle} saved. The public site is updated.</PortalFlash>
      ) : null}
      {error && !(canSettings && SETTINGS_SECTIONS.some((s) => s.id === errorSection)) ? (
        <PortalFlash kind="err">{error}</PortalFlash>
      ) : null}

      <nav className="site-jump" aria-label="Website sections">
        {nav.map((n) => (
          <a key={n.id} href={`#${n.id}`}>
            {n.title}
          </a>
        ))}
      </nav>

      {hasAdminPowers(officer.role) ? (
        <p className="tiny">
          <a href="/api/portal/export">Download lodge archive</a>{" "}
          <span className="muted">(settings, content, and media — no passwords or API keys)</span>
        </p>
      ) : null}

      {!canSettings ? (
        <p className="card muted">
          Website settings can be changed by the Worshipful Master, the
          Secretary, an admin, or the webmaster. You can still edit pages and the gallery
          below.
        </p>
      ) : null}

      {canSettings
        ? SETTINGS_SECTIONS.map((sec) => {
            const values = currentValues(sec.id, tenant, row, effective);
            return (
              <section key={sec.id} id={sec.id} className="site-section">
                <h2>{sec.title}</h2>
                <p className="muted tiny">{SECTION_INTRO[sec.id]}</p>
                {saved === sec.id ? (
                  <PortalFlash kind="ok">{sec.title} saved. The public site is updated.</PortalFlash>
                ) : null}
                {error && errorSection === sec.id ? (
                  <PortalFlash kind="err">{error}</PortalFlash>
                ) : null}

                {sec.id === "home" ? (
                  <div className="hero-current card">
                    {heroPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={heroPreview} alt="" />
                    ) : null}
                    <p className="tiny muted" style={{ margin: 0 }}>
                      {heroCurrent
                        ? "Current main picture."
                        : heroPreview
                          ? "Automatic: the newest gallery photo is shown."
                          : "No picture yet."}
                    </p>
                  </div>
                ) : null}

                <form className="stack card" action={saveSiteSettings}>
                  <input type="hidden" name="section" value={sec.id} />
                  {sec.id === "home" ? (
                    <label htmlFor="f-heroImage">
                      Main picture
                      <select id="f-heroImage" name="heroImage" defaultValue={heroCurrent}>
                        <option value="">Automatic (newest gallery photo)</option>
                        {heroCurrent && !heroInGallery ? (
                          <option value={heroCurrent}>Current uploaded picture</option>
                        ) : null}
                        {heroChoices.map((c) => (
                          <option key={c.imagePath} value={c.imagePath}>
                            Gallery: {c.title.slice(0, 80)}
                          </option>
                        ))}
                      </select>
                      <span className="field-help">Or upload a new picture below.</span>
                    </label>
                  ) : null}
                  {SECTION_FIELDS[sec.id].map((def) => (
                    <SettingsField
                      key={def.name}
                      def={def}
                      value={values[def.name]}
                      placeholder={placeholders[def.name]}
                    />
                  ))}
                  <button type="submit">Save {sec.title.toLowerCase()}</button>
                </form>

                {sec.id === "home" ? (
                  <form className="stack card" action={uploadHeroImage}>
                    <h3 style={{ margin: 0 }}>Upload a new main picture</h3>
                    <label htmlFor="hero-file">
                      Image (JPEG, PNG, WebP, or GIF, up to 8 MB)
                      <input id="hero-file" type="file" name="file" accept="image/jpeg,image/png,image/webp,image/gif" required />
                    </label>
                    <label htmlFor="hero-alt">
                      Description (alt text)
                      <input id="hero-alt" name="heroImageAlt" placeholder="Optional; keeps the current description if blank" />
                    </label>
                    <button type="submit">Upload and use as main picture</button>
                  </form>
                ) : null}

                {sec.id === "identity" ? (
                  <>
                    <h3>State, style, and Grand Lodge</h3>
                    <AffiliationForm
                      state={tenant.state || lodge.state}
                      affiliation={tenant.affiliation}
                      style={tenant.style}
                      returnTo="/portal/site?saved=identity#identity"
                      submitLabel="Save style and Grand Lodge"
                    />
                  </>
                ) : null}
              </section>
            );
          })
        : null}

      <section id="pages" className="site-section">
        <h2>Pages</h2>
        <p className="muted tiny">
          Markdown is supported (headings, lists, links, bold, italic). Use
          Preview to check it before saving. HTML is escaped and will not run.
        </p>
        {PUBLIC_PAGE_SLUGS.map((slug) => {
          const page = bySlug.get(slug);
          return (
            <PublicPageEditor
              key={slug}
              slug={slug}
              label={PAGE_LABELS[slug] ?? slug}
              defaultTitle={page?.title ?? PAGE_LABELS[slug] ?? slug}
              defaultBody={page?.body ?? ""}
              publicHref={`/${slug}`}
              lastUpdated={page?.updatedAt ? page.updatedAt.toLocaleString() : undefined}
              action={savePublicPage}
            />
          );
        })}

        <div id="custom-pages" className="custom-pages">
          <h3>Custom pages</h3>
          <p className="muted tiny">
            Extra public pages, for example Officers, Scholarships, or Hall rental.
            Visible pages appear in the site&rsquo;s top menu in this order (three or more go under &ldquo;More&rdquo;); hidden
            pages can only be opened by officers. Markdown works here too.
          </p>
          {flashFor("custom-pages")}
          {custom.length === 0 ? <p className="muted tiny">No custom pages yet.</p> : null}
          {custom.map((cp, i) => (
            <article key={cp.id} id={`cp-${cp.id}`} className="card custom-page">
              {flashFor(`cp-${cp.id}`)}
              <div className="custom-page-head">
                <strong className="wrap-anywhere">{cp.title}</strong>
                {cp.published ? null : <span className="badge">Hidden</span>}
                <a className="tiny" href={`/p/${cp.slug}`} target="_blank" rel="noreferrer">
                  /p/{cp.slug}
                </a>
              </div>
              <div className="row-actions">
                <form action={moveCustomPage}>
                  <input type="hidden" name="id" value={cp.id} />
                  <input type="hidden" name="dir" value="up" />
                  <button type="submit" className="link-button" disabled={i === 0}>Move up</button>
                </form>
                <form action={moveCustomPage}>
                  <input type="hidden" name="id" value={cp.id} />
                  <input type="hidden" name="dir" value="down" />
                  <button type="submit" className="link-button" disabled={i === custom.length - 1}>Move down</button>
                </form>
                <form action={setCustomPageVisible}>
                  <input type="hidden" name="id" value={cp.id} />
                  <input type="hidden" name="published" value={cp.published ? "0" : "1"} />
                  <button type="submit" className="link-button">{cp.published ? "Hide" : "Show"}</button>
                </form>
                <form action={deleteCustomPage}>
                  <input type="hidden" name="id" value={cp.id} />
                  <ConfirmButton className="link-button" message={`Delete the page “${cp.title}”? It disappears from the site right away. Its text is kept in the change log.`}>
                    Delete
                  </ConfirmButton>
                </form>
              </div>
              <details className="edit-details">
                <summary>Edit</summary>
                <form className="stack" action={saveCustomPage}>
                  <input type="hidden" name="id" value={cp.id} />
                  <label>
                    Title
                    <input name="title" required maxLength={200} defaultValue={cp.title} />
                  </label>
                  <label>
                    Page address
                    <input name="slug" maxLength={60} defaultValue={cp.slug} />
                    <span className="field-help">Letters, numbers, and dashes. Changing it breaks old links.</span>
                  </label>
                  <label>
                    Body
                    <textarea name="body" rows={10} defaultValue={cp.body} />
                  </label>
                  <label className="check-row">
                    <input type="checkbox" name="published" defaultChecked={cp.published} /> Visible on the public site
                  </label>
                  <button type="submit">Save page</button>
                </form>
              </details>
            </article>
          ))}
          {custom.length < CUSTOM_PAGE_MAX ? (
            <details className="edit-details card" id="add-page">
              <summary>Add a page</summary>
              <form className="stack" action={addCustomPage}>
                <label>
                  Title
                  <input name="title" required maxLength={200} placeholder="Hall rental" />
                </label>
                <label>
                  Page address (optional)
                  <input name="slug" maxLength={60} placeholder="made from the title, e.g. hall-rental" />
                </label>
                <label>
                  Body
                  <textarea name="body" rows={8} />
                </label>
                <label className="check-row">
                  <input type="checkbox" name="published" defaultChecked /> Visible on the public site
                </label>
                <button type="submit">Add page</button>
              </form>
            </details>
          ) : (
            <p className="muted tiny">The limit of {CUSTOM_PAGE_MAX} custom pages is reached.</p>
          )}
        </div>
      </section>

      <section id="gallery" className="site-section">
        <h2>Gallery</h2>
        <p className="muted tiny">
          {galleryTotal} photo{galleryTotal === 1 ? "" : "s"}, newest first, as on the{" "}
          <a href="/gallery" target="_blank" rel="noreferrer">public gallery</a>.
        </p>
        <datalist id="album-list">
          {albums.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
        <form className="stack card" action={addGalleryItem}>
          <h3 style={{ margin: 0 }}>Add photo</h3>
          <label>
            Image (JPEG, PNG, WebP, or GIF, up to 8 MB)
            <input type="file" name="file" accept="image/jpeg,image/png,image/webp,image/gif" required />
          </label>
          <label>
            Title
            <input name="title" required />
          </label>
          <label>
            Caption
            <textarea name="caption" rows={2} />
          </label>
          <label>
            Attribution
            <input name="attribution" />
          </label>
          <button type="submit">Upload photo</button>
        </form>
        {gallery.length === 0 ? (
          <p className="muted">No gallery photos yet.</p>
        ) : (
          gallery.map((item) => (
            <div key={item.id} className="card gallery-edit">
              <div className="grid-2" style={{ alignItems: "start" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.imagePath} alt={item.title} className="gallery-edit-img" loading="lazy" />
                <form className="stack" action={saveGalleryItem}>
                  <input type="hidden" name="id" value={item.id} />
                  <label>
                    Title
                    <input name="title" required defaultValue={item.title} />
                  </label>
                  <label>
                    Caption
                    <textarea name="caption" rows={2} defaultValue={item.caption ?? ""} />
                  </label>
                  <label>
                    Attribution
                    <input name="attribution" defaultValue={item.attribution ?? ""} />
                  </label>
                  <label>
                    Album
                    <input name="album" list="album-list" defaultValue={item.album ?? ""} />
                  </label>
                  <label>
                    Date taken
                    <input
                      name="takenAt"
                      type="date"
                      defaultValue={item.takenAt ? item.takenAt.toISOString().slice(0, 10) : ""}
                    />
                  </label>
                  <input type="hidden" name="sortOrder" value={item.sortOrder} />
                  <button type="submit">Save photo details</button>
                </form>
              </div>
              <form action={removeGalleryItem} className="danger-row">
                <input type="hidden" name="id" value={item.id} />
                <ConfirmButton message={`Delete the photo "${item.title}"? This removes it from the public gallery and cannot be undone.`}>
                  Delete photo
                </ConfirmButton>
              </form>
            </div>
          ))
        )}
        {galleryPages > 1 ? (
          <nav className="pager" aria-label="Gallery pages">
            {gp > 1 ? <Link href={`/portal/site?gp=${gp - 1}#gallery`}>← Newer</Link> : <span />}
            <span className="tiny muted">
              Page {gp} of {galleryPages}
            </span>
            {gp < galleryPages ? <Link href={`/portal/site?gp=${gp + 1}#gallery`}>Older →</Link> : <span />}
          </nav>
        ) : null}
      </section>

      <section id="events" className="site-section">
        <h2>Events</h2>
        <p className="card">
          Events are edited on the <Link href="/portal/calendar">Calendar page</Link>{" "}
          ({eventCount} event{eventCount === 1 ? "" : "s"}).
        </p>
      </section>
    </div>
  );
}
