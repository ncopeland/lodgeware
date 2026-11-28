import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { canAccessOfficerChat } from "@/lib/roles";

export async function ensureDefaultChatChannels() {
  const lodge = await getLodge();
  const defaults = [
    {
      slug: "lodge",
      name: "Lodge",
      description: "All members",
      visibility: "all",
    },
    {
      slug: "officers",
      name: "Officers",
      description: "Line officers only",
      visibility: "officers",
    },
  ] as const;
  for (const d of defaults) {
    await prisma.chatChannel.upsert({
      where: { lodgeId_slug: { lodgeId: lodge.id, slug: d.slug } },
      create: { lodgeId: lodge.id, ...d },
      update: {},
    });
  }
}

export async function markChannelRead(opts: {
  lodgeId: string;
  channelId: string;
  userEmail: string;
}) {
  const email = opts.userEmail.trim().toLowerCase();
  await prisma.chatChannelRead.upsert({
    where: {
      channelId_userEmail: {
        channelId: opts.channelId,
        userEmail: email,
      },
    },
    create: {
      lodgeId: opts.lodgeId,
      channelId: opts.channelId,
      userEmail: email,
      lastReadAt: new Date(),
    },
    update: { lastReadAt: new Date() },
  });
}

/** Unread = messages from others after last visit to that channel (or after account created). */
export async function countUnreadChatMessages(opts: {
  lodgeId: string;
  userEmail: string;
  role?: string | null;
}): Promise<number> {
  const email = opts.userEmail.trim().toLowerCase();
  await ensureDefaultChatChannels();

  const channels = await prisma.chatChannel.findMany({
    where: {
      lodgeId: opts.lodgeId,
      ...(canAccessOfficerChat(opts.role)
        ? {}
        : { visibility: { not: "officers" } }),
    },
    select: { id: true },
  });
  if (!channels.length) return 0;

  const user = await prisma.user.findUnique({
    where: {
      lodgeId_email: { lodgeId: opts.lodgeId, email },
    },
    select: { createdAt: true },
  });
  const fallback = user?.createdAt ?? new Date(0);

  const reads = await prisma.chatChannelRead.findMany({
    where: {
      lodgeId: opts.lodgeId,
      userEmail: email,
      channelId: { in: channels.map((c) => c.id) },
    },
  });
  const readByChannel = new Map(reads.map((r) => [r.channelId, r.lastReadAt]));

  let total = 0;
  for (const ch of channels) {
    const since = readByChannel.get(ch.id) ?? fallback;
    total += await prisma.chatMessage.count({
      where: {
        channelId: ch.id,
        createdAt: { gt: since },
        NOT: { authorId: email },
      },
    });
  }
  return total;
}
