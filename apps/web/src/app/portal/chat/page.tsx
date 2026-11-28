import Link from "next/link";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { canAccessOfficerChat } from "@/lib/roles";
import { ensureDefaultChatChannels } from "@/lib/chat";
import { requireModule } from "@/lib/modules";

export default async function ChatIndexPage() {
  await requireModule('chat');
  const session = await getSession();
  const lodge = await getLodge();
  await ensureDefaultChatChannels();
  const channels = await prisma.chatChannel.findMany({
    where: { lodgeId: lodge.id },
    orderBy: { name: "asc" },
    include: {
      messages: { orderBy: { createdAt: "desc" }, take: 1 },
      _count: { select: { messages: true } },
    },
  });

  const visible = channels.filter(
    (c) =>
      c.visibility === "all" || canAccessOfficerChat(session?.user?.role)
  );

  return (
    <>
      <h1>Group chat</h1>
      <p className="muted">
        LodgeWare-only messaging — not synced to Grand View. Officers channel is
        line-only; Lodge is all members.
      </p>
      <div className="list" style={{ marginTop: "1rem" }}>
        {visible.map((c) => (
          <Link key={c.id} className="card tap-card" href={`/portal/chat/${c.slug}`}>
            <strong>{c.name}</strong>
            <span className="muted tiny">
              {c.description} · {c._count.messages} msgs
              {c.messages[0]
                ? ` · last ${c.messages[0].createdAt.toLocaleString()}`
                : ""}
            </span>
          </Link>
        ))}
      </div>
    </>
  );
}
