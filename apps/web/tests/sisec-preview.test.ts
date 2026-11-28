import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { lodgeSeed, withTempPrisma } from "./temp-db.ts";

test("SISec propose does not publish until the same officer confirms", async () => {
  await withTempPrisma(async (prisma, dir, dbUrl) => {
    const lodge = await prisma.lodge.create({
      data: { ...lodgeSeed("sisec-test", "SISec Test Lodge"), moduleAiAssistant: true },
    });
    const officer = await prisma.user.create({
      data: {
        lodgeId: lodge.id,
        email: "sec@sisec-test.example",
        name: "Secretary",
        role: "secretary",
        active: true,
      },
    });
    await prisma.contentPage.create({
      data: {
        lodgeId: lodge.id,
        slug: "history",
        title: "Original history",
        body: "Original body",
      },
    });
    const tenant = {
      slug: "sisec-test",
      name: "SISec Test Lodge",
      modules: { ai_assistant: true },
    };
    const tenantFile = path.join(dir, "tenant.json");
    await writeFile(tenantFile, JSON.stringify(tenant));
    process.env.DATABASE_URL = dbUrl;
    process.env.TENANT_SLUG = "sisec-test";
    process.env.TENANT_FILE = tenantFile;
    process.env.LODGEWARE_DATA = dir;

    const {
      proposePageUpdate,
      confirmPending,
      cancelPending,
    } = await import("../src/lib/sisec.ts");
    const ctx = {
      userId: officer.id,
      email: officer.email,
      role: officer.role,
      lodgeId: lodge.id,
    };
    const proposal = await proposePageUpdate(
      ctx,
      "history",
      "Proposed title",
      "Proposed body",
    );
    assert.equal(proposal.status, "pending");
    const afterPropose = await prisma.contentPage.findUnique({
      where: { lodgeId_slug: { lodgeId: lodge.id, slug: "history" } },
    });
    assert.equal(afterPropose?.title, "Original history");
    assert.equal(afterPropose?.body, "Original body");

    await cancelPending(ctx, proposal.id);
    const afterCancel = await prisma.contentPage.findUnique({
      where: { lodgeId_slug: { lodgeId: lodge.id, slug: "history" } },
    });
    assert.equal(afterCancel?.title, "Original history");

    const proposal2 = await proposePageUpdate(
      ctx,
      "history",
      "Published title",
      "Published body",
    );
    const published = await confirmPending(ctx, proposal2.id);
    assert.equal(published.status, "confirmed");
    const live = await prisma.contentPage.findUnique({
      where: { lodgeId_slug: { lodgeId: lodge.id, slug: "history" } },
    });
    assert.equal(live?.title, "Published title");
    assert.equal(live?.body, "Published body");

    await assert.rejects(() => confirmPending(ctx, proposal2.id));
  });
});
