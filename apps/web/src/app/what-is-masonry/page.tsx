import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import type { Metadata } from "next";
import Link from "next/link";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { JoinGallery } from "@/components/JoinGallery";
import { EditableRegion } from "@/components/EditableRegion";
import { getPublicCopy, lodgeDisplayName } from "@/lib/public-copy";
import { getOpenDraft, pageEditState } from "@/lib/site-draft-store";

export const metadata: Metadata = { title: "What is Masonry?" };
export const dynamic = "force-dynamic";

// No bundled portraits ship with LodgeWare. A lodge can add its own
// photos through the gallery; this page is text-first by default.
const MASONRY_TILES: { src: string; width: number; height: number }[] = [];

export default async function WhatIsPage() {
  const lodge = await getLodge();
  const copy = getPublicCopy();
  const page = await prisma.contentPage.findUnique({
    where: {
      lodgeId_slug: { lodgeId: lodge.id, slug: "what-is-masonry" },
    },
  });
  const edit = await pageEditState();
  const draft = edit.canEdit ? await getOpenDraft(lodge.id, "page:what-is-masonry") : null;
  const title = edit.mode === "preview" && draft?.title ? draft.title : (page?.title ?? "What is Masonry?");
  const body = edit.mode === "preview" && draft ? draft.body : (page?.body ?? "");

  return (
    <div className="wrap section">
      <EditableRegion
        regionKey="page:what-is-masonry"
        label="What is Masonry"
        canEdit={edit.mode === "edit"}
        kind="page"
        title={draft?.title || page?.title || "What is Masonry?"}
        body={draft?.body ?? page?.body ?? ""}
        baseTitle={page?.title ?? "What is Masonry?"}
        baseBody={page?.body ?? ""}
      >
        <h1>{title}</h1>
        {body ? <SafeMarkdown source={body} /> : null}
      </EditableRegion>
      <JoinGallery tiles={MASONRY_TILES} />
      <p className="muted" style={{ marginTop: "1.5rem" }}>
        Ready to take the next step?{" "}
        <Link href="/join">Petition {lodgeDisplayName()}</Link>
        {copy.jurisdictionPathUrl ? (
          <>
            {" · "}
            Learn more from the{" "}
            <a
              href={copy.jurisdictionPathUrl}
              target="_blank"
              rel="noreferrer"
            >
              {copy.whatIsMasonryJurisdictionText ??
                copy.jurisdictionLinkText ??
                "Grand Lodge"}
            </a>
          </>
        ) : null}
        .
      </p>
    </div>
  );
}
