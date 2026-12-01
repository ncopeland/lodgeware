import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import type { Metadata } from "next";
import { MasonryEditor } from "@/components/MasonryEditor";
import { WhenEditing } from "@/components/EditMode";
import { MasonryView } from "@/components/MasonryView";
import { safeHref } from "@/lib/content-sanitize";
import { masonryDocumentFromStored, type MasonrySeed } from "@/lib/masonry-document";
import { listGallery } from "@/lib/public-content";
import { getPublicCopy, lodgeDisplayName, safePublicImageSrc } from "@/lib/public-copy";
import { getOpenDraft, pageEditState } from "@/lib/site-draft-store";

export const metadata: Metadata = { title: "What is Masonry?" };
export const dynamic = "force-dynamic";

// No bundled portraits ship with LodgeWare. A lodge can add its own
// photos through the gallery; this page is text-first by default.
const MASONRY_TILES: { src: string; width: number; height: number }[] = [];

function masonrySeed(markdown: string): MasonrySeed {
  const copy = getPublicCopy();
  const jurisdictionHref = safeHref(copy.jurisdictionPathUrl ?? "");
  return {
    markdown,
    tiles: MASONRY_TILES.map((tile) => ({ src: tile.src })),
    petition: {
      before: "Ready to take the next step?",
      label: `Petition ${lodgeDisplayName()}`,
      href: "/join",
    },
    jurisdiction: jurisdictionHref
      ? {
          before: "Learn more from the",
          label: copy.whatIsMasonryJurisdictionText || copy.jurisdictionLinkText || "Grand Lodge",
          href: jurisdictionHref,
        }
      : null,
  };
}

export default async function WhatIsPage() {
  const lodge = await getLodge();
  const page = await prisma.contentPage.findUnique({
    where: {
      lodgeId_slug: { lodgeId: lodge.id, slug: "what-is-masonry" },
    },
  });
  const edit = await pageEditState();
  const draft = edit.canEdit ? await getOpenDraft(lodge.id, "page:what-is-masonry") : null;
  const publishedBody = page?.body ?? "";
  const publishedTitle = page?.title ?? "What is Masonry?";
  const showingDraft = edit.mode === "preview" && draft;
  const sourceBody = showingDraft ? draft.body : publishedBody;
  const doc = masonryDocumentFromStored(sourceBody, masonrySeed(sourceBody));
  const title = showingDraft && draft.title ? draft.title : publishedTitle;

  const editingBody = draft?.body ?? publishedBody;
  const gallery = edit.canEdit
    ? (await listGallery(lodge.id)).flatMap((item) => {
        const src = safePublicImageSrc(item.imagePath);
        return src ? [{ src, label: item.title }] : [];
      })
    : [];
  const viewing = (
    <>
      <h1>{title}</h1>
      <MasonryView doc={doc} draftId={showingDraft ? draft.id : undefined} />
    </>
  );
  return (
    <div className="wrap section">
      {edit.canEdit ? (
        <WhenEditing
          editing={
            <MasonryEditor
              title={draft?.title || publishedTitle}
              baseTitle={publishedTitle}
              baseBody={publishedBody}
              doc={masonryDocumentFromStored(editingBody, masonrySeed(editingBody))}
              draftId={draft?.id}
              gallery={gallery}
            />
          }
          viewing={viewing}
        />
      ) : viewing}
    </div>
  );
}
