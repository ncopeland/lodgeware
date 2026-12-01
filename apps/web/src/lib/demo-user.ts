import { prisma } from "@/lib/db";
import { DEMO_SECRETARY_EMAIL, demoSecretaryRecord } from "@/lib/demo-mode";

/** Create the shared Demo Secretary, or refresh the same row. No password is stored. */
export async function ensureDemoSecretary(lodgeId: string) {
  const record = demoSecretaryRecord(lodgeId);
  const existing = await prisma.user.findUnique({
    where: { lodgeId_email: { lodgeId, email: DEMO_SECRETARY_EMAIL } },
  });
  if (!existing) {
    return prisma.user.create({
      data: { ...record, lastLoginAt: new Date() },
    });
  }
  return prisma.user.update({
    where: { id: existing.id },
    data: {
      name: record.name,
      role: record.role,
      passwordHash: null,
      active: true,
      lastLoginAt: new Date(),
    },
  });
}
