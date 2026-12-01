import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import type { Metadata } from "next";
import { getPublicCopy } from "@/lib/public-copy";
import { EditableRegion } from "@/components/EditableRegion";
import { EditOnly } from "@/components/EditMode";
import { PageBlocks } from "@/components/PageBlocks";
import { saveRegionDraft } from "@/lib/site-draft-actions";
import { listOpenDrafts, pageEditState } from "@/lib/site-draft-store";
import { creditHref, galleryCreditLine } from "@/lib/site-regions";
import {
  arrangeAlbumOptions,
  DEFAULT_PER_PAGE,
  galleryHref,
  galleryNewestFirst,
  galleryThumbSrc,
  pageWindow,
  parseGalleryQuery,
  PER_PAGE_OPTIONS,
  uniqueAlbumSlugs,
  albumSlug,
} from "@/lib/gallery";

export const metadata: Metadata = { title: "Gallery" };
export const dynamic = "force-dynamic";

export default async function GalleryPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const lodge = await getLodge();
  const copy = getPublicCopy();
  const edit = await pageEditState();
  const drafts = edit.canEdit ? await listOpenDrafts(lodge.id) : [];
  const draftByRegion = new Map(drafts.map((draft) => [draft.regionKey, draft]));
  const query = parseGalleryQuery((await searchParams) || {});

  const grouped = await prisma.galleryItem.groupBy({
    by: ["album"],
    where: { lodgeId: lodge.id, album: { not: null } },
    _count: { _all: true },
    _min: { sortOrder: true },
  });
  const slugs = uniqueAlbumSlugs(
    grouped.map((g) => g.album).filter((n): n is string => Boolean(n)),
  );
  const albums = arrangeAlbumOptions(
    grouped
      .filter((g): g is typeof g & { album: string } => Boolean(g.album))
      .map((g) => ({
        name: g.album as string,
        slug: slugs.get(g.album as string) || albumSlug(g.album as string),
        count: g._count._all,
        sort: g._min.sortOrder ?? 0,
      })),
  );
  const selected = query.albumSlug
    ? albums.find((a) => a.slug === query.albumSlug)
    : undefined;
  const unknownAlbum = Boolean(query.albumSlug) && !selected;
  const where = {
    lodgeId: lodge.id,
    ...(selected ? { album: selected.name } : {}),
  };
  const total = unknownAlbum
    ? 0
    : await prisma.galleryItem.count({ where });
  const totalAll = selected
    ? await prisma.galleryItem.count({ where: { lodgeId: lodge.id } })
    : total;
  const totalPages = Math.max(1, Math.ceil(total / query.per));
  const page = Math.min(Math.max(1, query.page), totalPages);
  const items =
    total === 0
      ? []
      : await prisma.galleryItem.findMany({
          where,
          orderBy: galleryNewestFirst,
          skip: (page - 1) * query.per,
          take: query.per,
        });

  const from = total === 0 ? 0 : (page - 1) * query.per + 1;
  const to = Math.min(page * query.per, total);
  const href = (opts: { page?: number; per?: number; album?: string | null }) =>
    galleryHref({
      page: opts.page ?? page,
      per: opts.per ?? query.per,
      album: opts.album === undefined ? selected?.slug ?? null : opts.album,
    });

  const preview = edit.mode === "preview";
  const titleDraft = draftByRegion.get("galleryPage:title");
  const introDraft = draftByRegion.get("galleryPage:intro");
  const allDraft = draftByRegion.get("galleryPage:allLabel");
  const creditDraft = draftByRegion.get("galleryPage:credit");
  const galleryTitle = (preview && titleDraft ? titleDraft.body : copy.galleryTitle) || "Gallery";
  const galleryIntro =
    (preview && introDraft ? introDraft.body : copy.galleryIntro) || "Photographs from the lodge.";
  const allLabel = (preview && allDraft?.body ? allDraft.body : copy.galleryAllLabel) || "All photos";
  let creditExtra: { url?: string; after?: string } = {};
  try {
    creditExtra = JSON.parse(creditDraft?.extraJson || "{}") as { url?: string; after?: string };
  } catch {
    creditExtra = {};
  }
  const credit = galleryCreditLine(
    preview && creditDraft
      ? {
          before: creditDraft.body,
          linkText: creditDraft.title,
          url: creditExtra.url,
          after: creditExtra.after,
        }
      : {
          before: copy.galleryCreditBefore,
          linkText: copy.galleryCreditLinkText,
          url: copy.galleryCreditUrl,
          after: copy.galleryCreditAfter,
          plain: copy.galleryCredit,
        },
  );

  return (
    <div className="wrap section">
      <EditableRegion
        regionKey="galleryPage:title"
        label="gallery heading"
        canEdit={edit.canEdit}
        kind="text"
        body={titleDraft?.body ?? copy.galleryTitle ?? "Gallery"}
        baseBody={copy.galleryTitle ?? "Gallery"}
      >
        <h1>{galleryTitle}</h1>
      </EditableRegion>
      <EditableRegion
        regionKey="galleryPage:intro"
        label="gallery intro"
        canEdit={edit.canEdit}
        kind="text"
        body={introDraft?.body ?? copy.galleryIntro ?? "Photographs from the lodge."}
        baseBody={copy.galleryIntro ?? "Photographs from the lodge."}
      >
        <p className="muted" style={{ maxWidth: "40rem" }}>
          {galleryIntro}
        </p>
      </EditableRegion>

      {albums.length > 0 ? (
        <nav className="gallery-albums" aria-label="Album filters">
          <EditableRegion
            regionKey="galleryPage:allLabel"
            label="all-photos label"
            canEdit={edit.canEdit}
            kind="text"
            body={allDraft?.body ?? copy.galleryAllLabel ?? "All photos"}
            baseBody={copy.galleryAllLabel ?? "All photos"}
          >
            <a
              href={galleryHref({ per: query.per })}
              className={!query.albumSlug ? "is-active" : undefined}
              aria-current={!query.albumSlug ? "page" : undefined}
            >
              {allLabel}
              <span className="tiny muted"> ({totalAll})</span>
            </a>
          </EditableRegion>
          {albums.map((album) => {
            const albumDraft = draftByRegion.get(`album:${album.slug}`);
            const albumName = preview && albumDraft?.body ? albumDraft.body : album.name;
            return (
              <EditableRegion
                key={album.slug}
                regionKey={`album:${album.slug}`}
                label={`album ${album.name}`}
                canEdit={edit.canEdit}
                kind="text"
                body={albumDraft?.body ?? album.name}
                baseBody={album.name}
              >
                <a
                  href={galleryHref({ per: query.per, album: album.slug })}
                  className={selected?.slug === album.slug ? "is-active" : undefined}
                  aria-current={selected?.slug === album.slug ? "page" : undefined}
                >
                  {albumName}
                  <span className="tiny muted"> ({album.count})</span>
                </a>
              </EditableRegion>
            );
          })}
        </nav>
      ) : null}

      <div className="gallery-toolbar">
        <p className="gallery-count muted">
          {unknownAlbum
            ? "No album by that name."
            : total === 0
              ? "No photographs yet."
              : selected
                ? `Showing ${from}–${to} of ${total} in ${selected.name}`
                : `Showing ${from}–${to} of ${total} photos`}
        </p>
        {total > 0 || query.per !== DEFAULT_PER_PAGE ? (
          <form className="gallery-per" method="get" action="/gallery">
            {selected ? (
              <input type="hidden" name="album" value={selected.slug} />
            ) : null}
            <label>
              Per page{" "}
              <select name="per" defaultValue={String(query.per)}>
                {PER_PAGE_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="btn btn-secondary">
              Update
            </button>
          </form>
        ) : null}
      </div>

      {totalPages > 1 ? (
        <Pager
          page={page}
          totalPages={totalPages}
          href={href}
        />
      ) : null}

      <div className="gallery-grid" style={{ marginTop: "1.5rem" }}>
        {items.map((item) => (
          <figure key={item.id}>
            <a href={item.imagePath} target="_blank" rel="noopener">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={galleryThumbSrc(item.imagePath)}
                alt={item.title}
                loading="lazy"
                decoding="async"
              />
            </a>
            <figcaption>
              <GalleryFigure
                item={item}
                canEdit={edit.canEdit}
                preview={edit.mode === "preview"}
                draft={draftByRegion.get(`gallery:${item.id}`) ?? null}
              />
              {edit.canEdit ? (
                <EditOnly>
                <form action={saveRegionDraft}>
                  <input type="hidden" name="regionKey" value={`gallery:${item.id}`} />
                  <input type="hidden" name="returnTo" value="/gallery" />
                  <input type="hidden" name="baseBody" value={item.caption ?? ""} />
                  <input type="hidden" name="body" value={item.caption ?? ""} />
                  <input type="hidden" name="title" value={item.title} />
                  <input type="hidden" name="remove" value="yes" />
                  <button type="submit">Remove photo</button>
                </form>
                </EditOnly>
              ) : null}
            </figcaption>
          </figure>
        ))}
      </div>

      {totalPages > 1 ? (
        <Pager
          page={page}
          totalPages={totalPages}
          href={href}
        />
      ) : null}

      {edit.canEdit ? (
        <EditOnly>
        <form className="stack" action={saveRegionDraft}>
          <input type="hidden" name="regionKey" value="gallery:new" />
          <input type="hidden" name="returnTo" value="/gallery" />
          <h2>Add a photo</h2>
          <label>
            Title
            <input name="title" required />
          </label>
          <label>
            Caption
            <input name="body" />
          </label>
          <label>
            Image
            <input name="file" type="file" accept="image/jpeg,image/png,image/webp,image/gif" required />
          </label>
          <button type="submit">Save new photo as draft</button>
        </form>
        </EditOnly>
      ) : null}
      <PageBlocks
        regionKey="blocks:gallery"
        returnTo="/gallery"
        published={copy.galleryBlocks ?? ""}
        draftBody={draftByRegion.get("blocks:gallery")?.body}
        canEdit={edit.canEdit}
        preview={edit.mode === "preview"}
        gallery={[]}
        draftId={draftByRegion.get("blocks:gallery")?.id}
      />
      <EditableRegion
        regionKey="galleryPage:credit"
        label="gallery credit"
        canEdit={edit.canEdit}
        kind="credit"
        title={creditDraft?.title ?? copy.galleryCreditLinkText ?? ""}
        body={creditDraft?.body ?? copy.galleryCreditBefore ?? copy.galleryCredit ?? ""}
        baseTitle={copy.galleryCreditLinkText ?? ""}
        baseBody={copy.galleryCreditBefore ?? copy.galleryCredit ?? ""}
        sourceUrl={creditExtra.url || copy.galleryCreditUrl || ""}
        creditAfter={creditExtra.after || copy.galleryCreditAfter || ""}
      >
        {credit.visible ? (
          <p className="tiny muted" style={{ marginTop: "1.5rem" }}>
            {credit.href && credit.linkText ? (
              <>
                {credit.before ? `${credit.before} ` : null}
                <a href={credit.href} target="_blank" rel="noreferrer">
                  {credit.linkText}
                </a>
                {credit.after ? ` ${credit.after}` : null}
              </>
            ) : (
              credit.visible
            )}
          </p>
        ) : null}
      </EditableRegion>
    </div>
  );
}

function GalleryFigure({
  item,
  canEdit,
  preview,
  draft,
}: {
  item: { id: string; title: string; caption: string | null; attribution: string | null };
  canEdit: boolean;
  preview: boolean;
  draft: { id: string; title: string; body: string; extraJson: string } | null;
}) {
  let extra: { attribution?: string; pendingFile?: string } = {};
  try {
    extra = JSON.parse(draft?.extraJson || "{}") as { attribution?: string; pendingFile?: string };
  } catch {
    extra = {};
  }
  const title = preview && draft?.title ? draft.title : item.title;
  const caption = preview && draft ? draft.body : item.caption;
  const attribution = preview && extra.attribution ? extra.attribution : item.attribution;
  const href = creditHref(attribution);
  const source = (attribution ?? "").replace(/https?:\/\/\S+\s*$/i, "").replace(/[,\s]+$/g, "").trim();
  return (
    <EditableRegion
      regionKey={`gallery:${item.id}`}
      label="photo"
      canEdit={canEdit}
      kind="gallery"
      title={draft?.title || item.title}
      body={draft?.body ?? item.caption ?? ""}
      baseTitle={item.title}
      baseBody={item.caption ?? ""}
      sourceLabel={source}
      sourceUrl={href ?? ""}
    >
      <strong>{title}</strong>
      {caption ? (
        <>
          <br />
          {caption}
        </>
      ) : null}
      {source ? (
        <>
          <br />
          <span className="tiny muted">
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {source}
              </a>
            ) : (
              source
            )}
          </span>
        </>
      ) : null}
      {canEdit && extra.pendingFile ? (
        <span className="tiny"> A replacement image is staged until you confirm.</span>
      ) : null}
    </EditableRegion>
  );
}

function Pager({
  page,
  totalPages,
  href,
}: {
  page: number;
  totalPages: number;
  href: (opts: { page?: number }) => string;
}) {
  const pages = pageWindow(page, totalPages);
  return (
    <nav className="gallery-pager" aria-label="Gallery pages">
      {page > 1 ? (
        <a href={href({ page: page - 1 })} rel="prev">
          Previous
        </a>
      ) : (
        <span className="is-disabled">Previous</span>
      )}
      {pages.map((p, i) =>
        p === "ellipsis" ? (
          <span key={`e${i}`} className="gallery-ellipsis">
            …
          </span>
        ) : p === page ? (
          <span key={p} className="is-current" aria-current="page">
            {p}
          </span>
        ) : (
          <a key={p} href={href({ page: p })}>
            {p}
          </a>
        ),
      )}
      {page < totalPages ? (
        <a href={href({ page: page + 1 })} rel="next">
          Next
        </a>
      ) : (
        <span className="is-disabled">Next</span>
      )}
    </nav>
  );
}
