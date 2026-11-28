import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { siteBaseUrl } from "@/lib/site-url";
import { mailConfigured, mailUnconfiguredMessage, sendPasswordResetMail } from "@/lib/mail";
import { createResetToken } from "@/lib/passwords";
import { ensureRosterUser } from "@/lib/roster-users";

export async function issuePasswordReset(opts: {
  email: string;
  name?: string | null;
  requestedBy?: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const lodge = await getLodge();
  const email = opts.email.trim().toLowerCase();
  if (!email.includes("@")) {
    return { ok: false, error: "Invalid email" };
  }

  await ensureRosterUser({
    lodgeId: lodge.id,
    email,
    name: opts.name,
  });

  const { raw, hash } = createResetToken();
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

  await prisma.passwordResetToken.create({
    data: {
      lodgeId: lodge.id,
      email,
      tokenHash: hash,
      expiresAt,
      requestedBy: opts.requestedBy ?? null,
    },
  });

  const resetUrl = `${siteBaseUrl()}/reset-password?token=${raw}`;
  if (!mailConfigured()) {
    return { ok: false, error: mailUnconfiguredMessage() };
  }
  try {
    await sendPasswordResetMail({
      to: email,
      lodgeName: lodge.name,
      lodgeNumber: lodge.number,
      resetUrl,
    });
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Failed to send email",
    };
  }
  return { ok: true };
}
