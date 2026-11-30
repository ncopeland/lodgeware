import { prisma } from "@/lib/db";
import {
  nextRosterRole,
  roleForOfficeCode,
  type LodgeRole,
} from "@/lib/roles";

/** Map a current officer seat to a portal role. No seat → member. */
export async function roleForLodgeEmail(
  lodgeId: string,
  email: string,
): Promise<LodgeRole> {
  const seats = await prisma.officerSeat.findMany({
    where: { lodgeId },
  });
  const needle = email.toLowerCase();
  const seat = seats.find(
    (s) => s.holderEmail?.trim().toLowerCase() === needle,
  );
  if (seat?.office) {
    const role = roleForOfficeCode(seat.office);
    if (role) return role;
  }
  return "member";
}

/** Ensure a User row exists for a roster email so they can set a password & log in. */
export async function ensureRosterUser(opts: {
  lodgeId: string;
  email: string;
  name?: string | null;
}): Promise<{ id: string; email: string; role: string }> {
  const email = opts.email.trim().toLowerCase();
  const seatRole = await roleForLodgeEmail(opts.lodgeId, email);
  const existing = await prisma.user.findUnique({
    where: { lodgeId_email: { lodgeId: opts.lodgeId, email } },
  });
  // No current chair must not demote PM, admin, or any other existing login to member.
  // lodgeName is left alone.
  const role = nextRosterRole(existing?.role, seatRole);
  const name = opts.name?.trim() || undefined;
  return prisma.user.upsert({
    where: { lodgeId_email: { lodgeId: opts.lodgeId, email } },
    create: {
      lodgeId: opts.lodgeId,
      email,
      name: name || email.split("@")[0],
      role,
      active: true,
    },
    update: {
      name,
      role,
      active: true,
    },
  });
}
