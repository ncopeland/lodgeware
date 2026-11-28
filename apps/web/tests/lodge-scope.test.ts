import { test } from "node:test";
import assert from "node:assert/strict";
import { lodgeSeed, withTempPrisma } from "./temp-db.ts";

test("content and dues queries stay inside the requested lodge", async () => {
  await withTempPrisma(async (prisma) => {
    const a = await prisma.lodge.create({ data: lodgeSeed("alpha", "Alpha Lodge") });
    const b = await prisma.lodge.create({ data: lodgeSeed("beta", "Beta Lodge") });
    await prisma.contentPage.create({
      data: { lodgeId: a.id, slug: "history", title: "Alpha history", body: "A" },
    });
    await prisma.contentPage.create({
      data: { lodgeId: b.id, slug: "history", title: "Beta history", body: "B" },
    });
    const aPages = await prisma.contentPage.findMany({ where: { lodgeId: a.id } });
    assert.equal(aPages.length, 1);
    assert.equal(aPages[0].title, "Alpha history");
    assert.equal(
      await prisma.contentPage.count({
        where: { lodgeId: a.id, title: "Beta history" },
      }),
      0,
    );

    const yearA = await prisma.duesYear.create({
      data: { lodgeId: a.id, year: 2026, amountCents: 1000 },
    });
    const yearB = await prisma.duesYear.create({
      data: { lodgeId: b.id, year: 2026, amountCents: 9999 },
    });
    const memA = await prisma.rosterMember.create({
      data: { lodgeId: a.id, name: "Ann", email: "ann@a.example", active: true },
    });
    const memB = await prisma.rosterMember.create({
      data: { lodgeId: b.id, name: "Bob", email: "bob@b.example", active: true },
    });
    await prisma.duesCharge.create({
      data: {
        lodgeId: a.id,
        duesYearId: yearA.id,
        memberId: memA.id,
        amountCents: 1000,
        status: "open",
      },
    });
    await prisma.duesCharge.create({
      data: {
        lodgeId: b.id,
        duesYearId: yearB.id,
        memberId: memB.id,
        amountCents: 9999,
        status: "open",
      },
    });
    const aCharges = await prisma.duesCharge.findMany({ where: { lodgeId: a.id } });
    assert.equal(aCharges.length, 1);
    assert.equal(aCharges[0].amountCents, 1000);
    // A naïve lookup by id only would be a bug; lodge-scoped findFirst must miss the other lodge.
    const leak = await prisma.duesCharge.findFirst({
      where: { id: aCharges[0].id, lodgeId: b.id },
    });
    assert.equal(leak, null);
  });
});
