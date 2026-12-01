import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import type { Metadata } from "next";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { EditableRegion } from "@/components/EditableRegion";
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

  return (
    <div className="wrap section">
      <EditableRegion
        regionKey="page:history"
        label="History"
        canEdit={edit.mode === "edit"}
        kind="page"
        title={draft?.title || page?.title || "History"}
        body={draft?.body ?? page?.body ?? ""}
        baseTitle={page?.title ?? "History"}
        baseBody={page?.body ?? ""}
      >
        <h1>{title}</h1>
        {body ? <SafeMarkdown source={body} /> : null}
      </EditableRegion>
    </div>
  );
}
