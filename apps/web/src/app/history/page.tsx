import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import type { Metadata } from "next";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { MasonryEditor } from "@/components/MasonryEditor";
import { WhenEditing } from "@/components/EditMode";
import { MasonryView } from "@/components/MasonryView";
import { listGallery } from "@/lib/public-content";
import { safePublicImageSrc } from "@/lib/public-copy";
import { masonryDocumentFromStored, parseMasonryDoc } from "@/lib/masonry-document";
import { getOpenDraft, pageEditState } from "@/lib/site-draft-store";

export const metadata: Metadata = { title: "History" };
export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  const lodge = await getLodge();
  const page = await prisma.contentPage.findUnique({
    where: { lodgeId_slug: { lodgeId: lodge.id, slug: "history" } },
  });
  const edit = await pageEditState();
  const draft = edit.canEdit ? await getOpenDraft(lodge.id, "page:history") : null;
  const title = edit.mode === "preview" && draft?.title ? draft.title : (page?.title ?? "History");
  const body = edit.mode === "preview" && draft ? draft.body : (page?.body ?? "");
  const doc = parseMasonryDoc(body);
  const gallery = edit.canEdit
    ? (await listGallery(lodge.id)).flatMap((item) => {
        const src = safePublicImageSrc(item.imagePath);
        return src ? [{ src, label: item.title }] : [];
      })
    : [];
  const viewing = (
    <>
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
              title={draft?.title || page?.title || "History"}
              baseTitle={page?.title ?? "History"}
              baseBody={page?.body ?? ""}
              doc={masonryDocumentFromStored(draft?.body ?? page?.body ?? "", { markdown: draft?.body ?? page?.body ?? "" })}
              gallery={gallery}
              draftId={draft?.id}
              regionKey="page:history"
              returnTo="/history"
            />
          }
          viewing={viewing}
        />
      ) : viewing}
    </div>
  );
}
