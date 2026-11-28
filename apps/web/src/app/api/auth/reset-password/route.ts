import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { hashPassword, hashResetToken } from "@/lib/passwords";
import { ensureRosterUser } from "@/lib/roster-users";
import { clientIpFrom, rateLimitPasswordReset } from "@/lib/auth-rate-limit";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const limit = rateLimitPasswordReset(clientIpFrom(req.headers));
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: "Too many attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }
  const body = (await req.json().catch(() => ({}))) as {
    token?: string;
    password?: string;
  };
  const token = String(body.token || "").trim();
  const password = String(body.password || "");
  if (!token || password.length < 8) {
    return NextResponse.json(
      { ok: false, error: "Token and password (8+ chars) required" },
      { status: 400 },
    );
  }

  const lodge = await getLodge();
  const tokenHash = hashResetToken(token);
  const row = await prisma.passwordResetToken.findFirst({
    where: {
      lodgeId: lodge.id,
      tokenHash,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!row) {
    return NextResponse.json(
      { ok: false, error: "Link expired or invalid — ask an officer to send a new one" },
      { status: 400 },
    );
  }

  const roster = await prisma.rosterMember.findFirst({
    where: { lodgeId: lodge.id, email: row.email, active: true },
  });
  if (!roster) {
    return NextResponse.json(
      { ok: false, error: "Email is not on the lodge roster" },
      { status: 403 },
    );
  }

  await ensureRosterUser({
    lodgeId: lodge.id,
    email: row.email,
    name: roster.name,
  });

  await prisma.user.update({
    where: {
      lodgeId_email: { lodgeId: lodge.id, email: row.email },
    },
    data: {
      passwordHash: hashPassword(password),
      active: true,
      name: roster.name,
    },
  });

  await prisma.passwordResetToken.update({
    where: { id: row.id },
    data: { usedAt: new Date() },
  });

  return NextResponse.json({ ok: true, email: row.email });
}
