import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { lodgeSeed, withTempPrisma } from "./temp-db.ts";

const FOOTER = "Ashlar Lodge No. 111 A.F. & A.M. · Fort Dodge, Iowa";

test("footer copyright is staged, then confirm writes only footerLine", async () => {
  await withTempPrisma(async (prisma, dir, dbUrl) => {
    const lodge = await prisma.lodge.create({
      data: {
        ...lodgeSeed("ashlar-footer", "Ashlar Lodge"),
        number: "111",
        city: "Fort Dodge",
        state: "Iowa",
        moduleAiAssistant: true,
      },
    });
    const wm = await prisma.user.create({
      data: {
        lodgeId: lodge.id,
        email: "wm@ashlar-footer.example",
        name: "Worshipful Master",
        role: "wm",
        active: true,
      },
    });
    const officer = await prisma.user.create({
      data: {
        lodgeId: lodge.id,
        email: "officer@ashlar-footer.example",
        name: "Officer",
        role: "officer",
        active: true,
      },
    });
    const tenant = {
      slug: "ashlar-footer",
      name: "Ashlar Lodge",
      number: "111",
      jurisdiction: "Grand Lodge of Iowa, A.F. & A.M.",
      city: "Fort Dodge",
      state: "Iowa",
      timezone: "America/Chicago",
      style: "A.F. & A.M.",
      jurisdictionAuto: false,
      branding: { primary: "#1a2744", accent: "#b8973a", bg: "#f4f1e8", ink: "#1c1917" },
      modules: { ai_assistant: true, ledger: false },
      meeting: { stated: "Second Thursday", time: "7:30 PM" },
      address: { street: "1 Main", city: "Fort Dodge", state: "Iowa", zip: "50501" },
      mailing: { street: "", city: "Fort Dodge", state: "Iowa", zip: "50501" },
      contact: { phone: "", email: "lodge@example.com" },
      authentikGroups: {},
    };
    const tenantFile = path.join(dir, "tenant.json");
    await writeFile(tenantFile, JSON.stringify(tenant));
    process.env.DATABASE_URL = dbUrl;
    process.env.TENANT_SLUG = "ashlar-footer";
    process.env.TENANT_FILE = tenantFile;
    process.env.LODGEWARE_DATA = dir;

    const sisec = await import("../src/lib/sisec.ts");
    const wmCtx = { userId: wm.id, email: wm.email, role: wm.role, lodgeId: lodge.id };
    const officerCtx = { userId: officer.id, email: officer.email, role: officer.role, lodgeId: lodge.id };

    const listed = await sisec.listReadablePages(wmCtx);
    assert.equal(listed.chrome?.footerLine, FOOTER);
    assert.equal(listed.chrome?.footerSource, "automatic");
    assert.equal(listed.chrome?.footerLineStored, "");

    const proposedLine = `© 2026 ${FOOTER}`;
    await assert.rejects(
      () => sisec.proposeHomeCopy(officerCtx, { footerLine: proposedLine }),
      /Worshipful Master, Secretary, or an admin/,
    );
    const beforePropose = JSON.parse(await readFile(tenantFile, "utf8"));
    assert.equal(beforePropose.publicCopy, undefined);

    const proposal = await sisec.proposeHomeCopy(wmCtx, { footerLine: proposedLine });
    assert.equal(proposal.status, "pending");
    assert.equal(proposal.before.footerLine, FOOTER);
    assert.equal(proposal.after.footerLine, proposedLine);
    assert.match(proposal.previewHtml || "", /Current/);
    assert.match(proposal.previewHtml || "", /Proposed/);
    assert.match(proposal.previewHtml || "", /Nothing is live until you confirm/);
    const stagedFile = JSON.parse(await readFile(tenantFile, "utf8"));
    assert.equal(stagedFile.publicCopy, undefined);
    assert.equal(stagedFile.name, "Ashlar Lodge");
    assert.equal(stagedFile.number, "111");

    const pending = await prisma.sisecPendingChange.create({
      data: {
        lodgeId: lodge.id,
        userId: officer.id,
        userEmail: officer.email,
        kind: "home_copy",
        targetId: "chrome",
        action: "update_home_copy",
        beforeJson: JSON.stringify({ footerLine: FOOTER }),
        afterJson: JSON.stringify({ footerLine: proposedLine }),
        previewHtml: "<p>preview</p>",
        summary: "Propose footer",
        status: "pending",
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    await assert.rejects(() => sisec.confirmPending(officerCtx, pending.id), /Worshipful Master/);
    const still = JSON.parse(await readFile(tenantFile, "utf8"));
    assert.equal(still.publicCopy, undefined);
    assert.equal((await prisma.sisecPendingChange.findUnique({ where: { id: pending.id } }))?.status, "pending");

    const published = await sisec.confirmPending(wmCtx, proposal.id);
    assert.equal(published.status, "confirmed");
    const saved = JSON.parse(await readFile(tenantFile, "utf8"));
    assert.equal(saved.publicCopy.footerLine, proposedLine);
    assert.equal(saved.publicCopy.headerLine, undefined);
    assert.equal(Object.keys(saved.publicCopy).join(","), "footerLine");
    assert.equal(saved.name, "Ashlar Lodge");
    assert.equal(saved.number, "111");
    assert.equal(saved.city, "Fort Dodge");
    assert.equal(saved.state, "Iowa");
    assert.equal(saved.style, "A.F. & A.M.");
    assert.equal(saved.modules.ledger, false);
    assert.doesNotMatch(saved.publicCopy.footerLine, /Automatic:/);
    const row = await prisma.lodge.findUnique({ where: { id: lodge.id } });
    assert.equal(row?.name, "Ashlar Lodge");
    assert.equal(row?.number, "111");
  });
});
