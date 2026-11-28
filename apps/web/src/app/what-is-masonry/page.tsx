import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import type { Metadata } from "next";
import Link from "next/link";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { JoinGallery } from "@/components/JoinGallery";
import { getPublicCopy, lodgeDisplayName } from "@/lib/public-copy";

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

  return (
    <div className="wrap section">
      <h1>{page?.title ?? "What is Masonry?"}</h1>
      {page?.body ? <SafeMarkdown source={page.body} /> : null}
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
