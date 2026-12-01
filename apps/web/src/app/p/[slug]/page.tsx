import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { EditableRegion } from "@/components/EditableRegion";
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
  return (
    <div className="wrap section">
      {page.published ? null : (
        <p className="flash flash-error" role="status">
          This page is hidden. Only officers can see it. Show it from Website → Pages.
        </p>
      )}
      <EditableRegion
        regionKey={`page:${page.slug}`}
        label={page.title}
        canEdit={edit.mode === "edit"}
        kind="page"
        title={draft?.title || page.title}
        body={draft?.body ?? page.body}
        baseTitle={page.title}
        baseBody={page.body}
      >
        <h1>{title}</h1>
        {body ? <SafeMarkdown source={body} /> : null}
      </EditableRegion>
    </div>
  );
}
