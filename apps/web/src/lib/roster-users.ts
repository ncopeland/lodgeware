import { prisma } from "@/lib/db";
import type { LodgeRole } from "@/lib/roles";

const OFFICE_TO_ROLE: Record<string, LodgeRole> = {
  WM: "wm",
  SW: "sw",
  JW: "jw",
  T: "treasurer",
  S: "secretary",
  SD: "sd",
  JD: "jd",
};

/** Map roster / officer email to a portal role (member default). */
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
  if (seat?.office && OFFICE_TO_ROLE[seat.office]) {
    return OFFICE_TO_ROLE[seat.office];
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
  const role = await roleForLodgeEmail(opts.lodgeId, email);
  const user = await prisma.user.upsert({
    where: { lodgeId_email: { lodgeId: opts.lodgeId, email } },
    create: {
      lodgeId: opts.lodgeId,
      email,
      name: opts.name?.trim() || email.split("@")[0],
      role,
      active: true,
    },
    update: {
      name: opts.name?.trim() || undefined,
      // Don't demote admins; otherwise refresh role from officer seats
      ...(role !== "member"
        ? { role }
        : {}),
      active: true,
    },
  });
  // If they were already admin, keep admin
  if (user.role === "admin") {
    return user;
  }
  if (role !== "member" && user.role !== role) {
    return prisma.user.update({
      where: { id: user.id },
      data: { role },
    });
  }
  return user;
}
