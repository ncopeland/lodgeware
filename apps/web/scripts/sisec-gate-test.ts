/**
 * Server-side gate test: a SISec proposal must not change live content
 * until the same officer confirms it. Cancel discards the change.
 *
 * Usage (from apps/web, with the instance env loaded):
 *   npx tsx scripts/sisec-gate-test.ts
 */
import { prisma } from "../src/lib/db";
import { getLodge } from "../src/lib/tenant";
import {
  cancelPending,
  confirmPending,
  proposePageUpdate,
} from "../src/lib/sisec";
import type { OfficerContext } from "../src/lib/officer-auth";
import { applyPageUpdate } from "../src/lib/public-content";
import { OFFICER_LOOKUP_ROLES } from "../src/lib/roles";

async function main() {
  const lodge = await getLodge();
  const officerUser = await prisma.user.findFirst({
    where: { lodgeId: lodge.id, role: { in: [...OFFICER_LOOKUP_ROLES] }, active: true },
  });
  if (!officerUser) throw new Error("No officer user in this lodge to test with");
  const ctx: OfficerContext = {
    userId: officerUser.id,
    email: officerUser.email,
    role: officerUser.role,
    lodgeId: lodge.id,
  };

  const page = await prisma.contentPage.findUnique({
    where: { lodgeId_slug: { lodgeId: lodge.id, slug: "history" } },
  });
  if (!page) throw new Error("history page missing");
  const original = { title: page.title, body: page.body };
  const marker = `SISEC_GATE_TEST_${Date.now()}`;

  const proposal = await proposePageUpdate(
    ctx,
    "history",
    `${original.title} (${marker})`,
    `${original.body}\n\n${marker}`,
  );
  if (proposal.status !== "pending") throw new Error("proposal was not pending");

  const afterPropose = await prisma.contentPage.findUnique({
    where: { lodgeId_slug: { lodgeId: lodge.id, slug: "history" } },
  });
  if (!afterPropose) throw new Error("history missing after propose");
  if (afterPropose.title !== original.title || afterPropose.body !== original.body) {
    throw new Error("FAIL: unconfirmed proposal changed live history");
  }
  if ((afterPropose.body || "").includes(marker) || afterPropose.title.includes(marker)) {
    throw new Error("FAIL: marker leaked to live page before confirm");
  }
  console.log("PASS: propose left live history unchanged");

  const cancelled = await cancelPending(ctx, proposal.id);
  if (cancelled.status !== "cancelled") throw new Error("cancel did not mark cancelled");
  const afterCancel = await prisma.contentPage.findUnique({
    where: { lodgeId_slug: { lodgeId: lodge.id, slug: "history" } },
  });
  if (afterCancel!.title !== original.title || afterCancel!.body !== original.body) {
    throw new Error("FAIL: cancelled proposal changed live history");
  }
  console.log("PASS: cancel left live history unchanged");

  const proposal2 = await proposePageUpdate(
    ctx,
    "history",
    `${original.title} (${marker})`,
    `${original.body}\n\n${marker}`,
  );
  const liveBeforeConfirm = await prisma.contentPage.findUnique({
    where: { lodgeId_slug: { lodgeId: lodge.id, slug: "history" } },
  });
  if (liveBeforeConfirm!.title !== original.title) {
    throw new Error("FAIL: second proposal changed live history");
  }
  console.log("PASS: second proposal still not live");

  const published = await confirmPending(ctx, proposal2.id);
  if (published.status !== "confirmed") throw new Error("confirm did not mark confirmed");
  const afterConfirm = await prisma.contentPage.findUnique({
    where: { lodgeId_slug: { lodgeId: lodge.id, slug: "history" } },
  });
  if (!afterConfirm?.title.includes(marker) || !afterConfirm.body.includes(marker)) {
    throw new Error("FAIL: confirmed proposal did not publish");
  }
  console.log("PASS: confirm published the change");

  // Confirming again must fail and not duplicate-write
  let rejected = false;
  try {
    await confirmPending(ctx, proposal2.id);
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("FAIL: second confirm of the same proposal succeeded");
  console.log("PASS: double-confirm rejected");

  // Restore original content (officer editor path, not SISec)
  await applyPageUpdate(ctx, "history", original.title, original.body, "editor");
  const restored = await prisma.contentPage.findUnique({
    where: { lodgeId_slug: { lodgeId: lodge.id, slug: "history" } },
  });
  if (restored!.title !== original.title || restored!.body !== original.body) {
    throw new Error("failed to restore original history");
  }
  console.log("PASS: original history restored");
  console.log("SISEC_GATE_TEST_OK");
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
