"use client";

import { MasonryEditor } from "@/components/MasonryEditor";
import { useEditChrome } from "@/components/EditMode";
import { MasonryView } from "@/components/MasonryView";
import { emptyMasonryDoc, parseMasonryDoc } from "@/lib/masonry-document";

export function PageBlocks({
  regionKey,
  returnTo,
  published,
  draftBody,
  canEdit,
  preview,
  gallery,
  draftId,
}: {
  regionKey: string;
  returnTo: string;
  published: string;
  draftBody?: string | null;
  canEdit: boolean;
  preview: boolean;
  gallery: { src: string; label: string }[];
  draftId?: string;
}) {
  const chrome = useEditChrome();
  const source = preview && draftBody != null ? draftBody : published;
  const parsed = source ? parseMasonryDoc(source) : null;
  const doc = parsed ?? emptyMasonryDoc();
  if (canEdit && chrome && !preview) {
    const editing = draftBody ? parseMasonryDoc(draftBody) ?? doc : doc;
    return (
      <MasonryEditor
        blocksOnly
        title="Blocks"
        baseTitle="Blocks"
        baseBody={published}
        doc={editing}
        gallery={gallery}
        draftId={draftId}
        regionKey={regionKey}
        returnTo={returnTo}
      />
    );
  }
  if (!doc.blocks.length) return null;
  return <MasonryView doc={doc} draftId={preview ? draftId : undefined} />;
}
