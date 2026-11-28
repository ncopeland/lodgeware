import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import type { Metadata } from "next";
import { SafeMarkdown } from "@/components/SafeMarkdown";

export const metadata: Metadata = { title: "History" };
export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  const lodge = await getLodge();
  const page = await prisma.contentPage.findUnique({
    where: { lodgeId_slug: { lodgeId: lodge.id, slug: "history" } },
  });

  return (
    <div className="wrap section">
      <h1>{page?.title ?? "History"}</h1>
      {page?.body ? <SafeMarkdown source={page.body} /> : null}
    </div>
  );
}
