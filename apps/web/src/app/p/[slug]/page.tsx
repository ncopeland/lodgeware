import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { MasonryEditor } from "@/components/MasonryEditor";
import { WhenEditing } from "@/components/EditMode";
import { MasonryView } from "@/components/MasonryView";
import { listGallery } from "@/lib/public-content";
import { safePublicImageSrc } from "@/lib/public-copy";
import { masonryDocumentFromStored, parseMasonryDoc } from "@/lib/masonry-document";
import { getOpenDraft, pageEditState } from "@/lib/site-draft-store";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

async function findPage(slugRaw: string) {
  const slug = String(slugRaw || "").toLowerCase();
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) return null;
  const lodge = await getLodge();
  return prisma.contentPage.findFirst({ where: { lodgeId: lodge.id, slug, custom: true } });
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const page = await findPage((await params).slug);
  if (!page || !page.published) return { title: "Page not found", robots: { index: false } };
  return { title: page.title };
}

/** Officer-created public page. Hidden pages are visible to officers only. */
export default async function CustomPage({ params }: Params) {
  const page = await findPage((await params).slug);
  if (!page) notFound();
  if (!page.published) {
    const officer = await getOfficerOrNull();
    if (!officer) notFound();
  }
  const edit = await pageEditState();
  const draft = edit.canEdit ? await getOpenDraft(page.lodgeId, `page:${page.slug}`) : null;
  const title = edit.mode === "preview" && draft?.title ? draft.title : page.title;
  const body = edit.mode === "preview" && draft ? draft.body : page.body;
  const doc = parseMasonryDoc(body);
  const gallery = edit.canEdit
    ? (await listGallery(page.lodgeId)).flatMap((item) => {
        const src = safePublicImageSrc(item.imagePath);
        return src ? [{ src, label: item.title }] : [];
      })
    : [];
  const viewing = (
    <>
      {page.published ? null : (
        <p className="flash flash-error" role="status">
          This page is hidden. Only officers can see it. Show it from Website → Pages.
        </p>
      )}
      <h1>{title}</h1>
      {doc ? <MasonryView doc={doc} draftId={edit.mode === "preview" ? draft?.id : undefined} /> : body ? <SafeMarkdown source={body} /> : null}
    </>
  );
  return (
    <div className="wrap section">
      {edit.canEdit ? (
        <WhenEditing
          editing={
            <MasonryEditor
              title={draft?.title || page.title}
              baseTitle={page.title}
              baseBody={page.body}
              doc={masonryDocumentFromStored(draft?.body ?? page.body, { markdown: draft?.body ?? page.body })}
              gallery={gallery}
              draftId={draft?.id}
              regionKey={`page:${page.slug}`}
              returnTo={`/p/${page.slug}`}
            />
          }
          viewing={viewing}
        />
      ) : viewing}
    </div>
  );
}
