import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import type { Metadata } from "next";
import { getPublicCopy } from "@/lib/public-copy";
import { EditableRegion } from "@/components/EditableRegion";
import { listOpenDrafts, pageEditState } from "@/lib/site-draft-store";
import { creditHref } from "@/lib/site-regions";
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

  return (
    <div className="wrap section">
      <h1>{copy.galleryTitle ?? "Gallery"}</h1>
      <p className="muted" style={{ maxWidth: "40rem" }}>
        {copy.galleryIntro ?? "Photographs from the lodge."}
      </p>

      {albums.length > 0 ? (
        <nav className="gallery-albums" aria-label="Album filters">
          <a
            href={galleryHref({ per: query.per })}
            className={!query.albumSlug ? "is-active" : undefined}
            aria-current={!query.albumSlug ? "page" : undefined}
          >
            All photos
            <span className="tiny muted"> ({totalAll})</span>
          </a>
          {albums.map((album) => (
            <a
              key={album.slug}
              href={galleryHref({ per: query.per, album: album.slug })}
              className={selected?.slug === album.slug ? "is-active" : undefined}
              aria-current={selected?.slug === album.slug ? "page" : undefined}
            >
              {album.name}
              <span className="tiny muted"> ({album.count})</span>
            </a>
          ))}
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
                canEdit={edit.mode === "edit"}
                preview={edit.mode === "preview"}
                draft={draftByRegion.get(`gallery:${item.id}`) ?? null}
              />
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

      {copy.galleryCreditUrl && copy.galleryCreditLinkText ? (
        <p className="tiny muted" style={{ marginTop: "1.5rem" }}>
          {copy.galleryCreditBefore ? `${copy.galleryCreditBefore} ` : null}
          <a href={copy.galleryCreditUrl} target="_blank" rel="noreferrer">
            {copy.galleryCreditLinkText}
          </a>
          {copy.galleryCreditAfter ?? ""}
        </p>
      ) : copy.galleryCredit ? (
        <p className="tiny muted" style={{ marginTop: "1.5rem" }}>
          {copy.galleryCredit}
        </p>
      ) : null}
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
