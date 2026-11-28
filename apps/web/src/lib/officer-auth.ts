import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isOfficer } from "@/lib/roles";
import { getLodge } from "@/lib/tenant";

export type OfficerContext = {
  userId: string;
  email: string;
  role: string;
  lodgeId: string;
};

/**
 * Server-side gate for the officer website editor and SISec tools.
 * Always scopes work to this instance's lodge (getLodge()), never a client-supplied id.
 */
export async function requireOfficer(): Promise<OfficerContext> {
  const session = await getSession();
  const email = session?.user?.email?.toLowerCase().trim();
  if (!session?.user || !email || !isOfficer(session.user.role)) {
    throw new Error("Forbidden");
  }
  const lodge = await getLodge();
  if (session.user.lodgeId && session.user.lodgeId !== lodge.id) {
    throw new Error("Forbidden");
  }
  const user = await prisma.user.findUnique({
    where: { lodgeId_email: { lodgeId: lodge.id, email } },
  });
  if (!user?.active || !isOfficer(user.role)) {
    throw new Error("Forbidden");
  }
  return {
    userId: user.id,
    email: user.email,
    role: user.role,
    lodgeId: lodge.id,
  };
}

export async function getOfficerOrNull(): Promise<OfficerContext | null> {
  try {
    return await requireOfficer();
  } catch {
    return null;
  }
}
