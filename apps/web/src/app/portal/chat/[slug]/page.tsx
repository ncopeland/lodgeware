import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { canAccessOfficerChat } from "@/lib/roles";
import { ensureDefaultChatChannels, markChannelRead } from "@/lib/chat";
import { postChatMessage } from "@/lib/actions";
import { ChatReadBeacon } from "@/components/ChatReadBeacon";
import { requireModule } from "@/lib/modules";
import { deleteChatMessage } from "@/lib/records-actions";
import { canDeleteChatMessage, flashFrom } from "@/lib/record-rules";
import { ConfirmButton } from "@/components/ConfirmButton";
import { PortalFlash } from "@/components/PortalFlash";

export default async function ChatChannelPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const flash = flashFrom((await searchParams) || {});
  await requireModule('chat');
  const { slug } = await params;
  const session = await getSession();
  const lodge = await getLodge();
  await ensureDefaultChatChannels();

  const channel = await prisma.chatChannel.findUnique({
    where: { lodgeId_slug: { lodgeId: lodge.id, slug } },
  });
  if (!channel) notFound();
  if (
    channel.visibility === "officers" &&
    !canAccessOfficerChat(session?.user?.role)
  ) {
    redirect("/portal/chat");
  }

  if (session?.user?.email) {
    await markChannelRead({
      lodgeId: lodge.id,
      channelId: channel.id,
      userEmail: session.user.email,
    });
  }

  const messages = await prisma.chatMessage.findMany({
    where: { channelId: channel.id },
    orderBy: { createdAt: "asc" },
    take: 200,
  });

  return (
    <>
      <ChatReadBeacon />
      <p className="tiny muted">
        <Link href="/portal/chat">← Channels</Link>
      </p>
      <h1>{channel.name}</h1>
      <p className="muted">{channel.description}</p>
      {flash.ok || flash.err ? (
        <PortalFlash kind={flash.err ? "err" : "ok"}>{flash.err || flash.ok}</PortalFlash>
      ) : null}

      <div className="chat-thread card" style={{ marginTop: "1rem" }}>
        {messages.map((m) => (
          <div key={m.id} className="chat-bubble">
            <div className="tiny muted chat-meta">
              <span>
                <strong>{m.authorLabel}</strong> · {m.createdAt.toLocaleString()}
              </span>
              {canDeleteChatMessage({ email: session?.user?.email, role: session?.user?.role }, m) ? (
                <form action={deleteChatMessage} className="chat-delete">
                  <input type="hidden" name="id" value={m.id} />
                  <input type="hidden" name="slug" value={channel.slug} />
                  <ConfirmButton className="link-button" message="Delete this message for everyone?">
                    Delete
                  </ConfirmButton>
                </form>
              ) : null}
            </div>
            <p style={{ margin: "0.25rem 0 0" }}>{m.body}</p>
          </div>
        ))}
        {!messages.length && (
          <p className="muted">No messages yet — say something.</p>
        )}
      </div>

      <form
        className="stack"
        action={postChatMessage}
        style={{ marginTop: "1rem" }}
      >
        <input type="hidden" name="channelId" value={channel.id} />
        <label>
          Message
          <textarea
            name="body"
            rows={3}
            required
            placeholder="Write to the lodge…"
          />
        </label>
        <button type="submit">Send</button>
      </form>
    </>
  );
}
