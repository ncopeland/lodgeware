import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { lodgeSeed, withTempPrisma } from "./temp-db.ts";

test("SISec stages site and ledger changes and cannot confirm them itself", async () => {
  await withTempPrisma(async (prisma, dir, dbUrl) => {
    const lodge = await prisma.lodge.create({
      data: { ...lodgeSeed("sisec-builder", "Builder Lodge"), moduleAiAssistant: true, moduleLedger: false },
    });
    const officer = await prisma.user.create({
      data: {
        lodgeId: lodge.id,
        email: "wm@builder.example",
        name: "WM",
        role: "wm",
        active: true,
      },
    });
    const tenantFile = path.join(dir, "tenant.json");
    await writeFile(
      tenantFile,
      JSON.stringify({
        slug: "sisec-builder",
        name: "Builder Lodge",
        number: "9",
        modules: { ai_assistant: true, ledger: false },
      }),
    );
    process.env.DATABASE_URL = dbUrl;
    process.env.TENANT_SLUG = "sisec-builder";
    process.env.TENANT_FILE = tenantFile;
    process.env.LODGEWARE_DATA = dir;

    const sisec = await import("../src/lib/sisec.ts");
    const names = sisec.SISEC_TOOLS.map((tool) => tool.function.name);
    assert.equal(names.some((name) => /confirm|publish|delete/i.test(name)), false);
    const ctx = { userId: officer.id, email: officer.email, role: officer.role, lodgeId: lodge.id };
    await assert.rejects(() => sisec.executeSisecTool(ctx, "confirm_pending", "{}"), /not allowed/i);

    const proposal = await sisec.proposeCustomPage(ctx, {
      title: "Hall rental",
      body: "The hall is available to rent.",
      slug: "hall-rental",
    });
    assert.equal(proposal.status, "pending");
    assert.equal(await prisma.contentPage.count({ where: { lodgeId: lodge.id, custom: true } }), 0);
    await sisec.confirmPending(ctx, proposal.id);
    const live = await prisma.contentPage.findFirst({ where: { lodgeId: lodge.id, custom: true } });
    assert.equal(live?.slug, "hall-rental");
    assert.equal(live?.published, true);

    await assert.rejects(
      () =>
        sisec.executeSisecTool(
          ctx,
          "propose_ledger_import",
          JSON.stringify({ account: "x", content: "Date,Description,Amount\n2024-01-01,Test,-1.00\n", format: "csv" }),
        ),
      /turned off/,
    );

    await prisma.lodge.update({ where: { id: lodge.id }, data: { moduleLedger: true } });
    const ledger = await import("../src/lib/ledger.ts");
    await ledger.ensureChart(lodge.id);
    const bank = await ledger.createAccount(lodge.id, { name: "Checking", type: "BANK" });
    const csv = "Date,Description,Amount\n2024-02-02,Coffee,-4.00\n";
    const staged = await sisec.proposeLedgerImport(ctx, {
      account: bank.id,
      content: csv,
      format: "csv",
    });
    assert.equal(staged.status, "pending");
    assert.match(staged.summary, /Not posted/);
    assert.equal(await prisma.ledgerTransaction.count({ where: { lodgeId: lodge.id } }), 0);
    await sisec.confirmPending(ctx, staged.id);
    assert.equal(await prisma.ledgerTransaction.count({ where: { lodgeId: lodge.id } }), 1);
    const other = await prisma.lodge.create({ data: lodgeSeed("other-lodge", "Other") });
    assert.equal(await prisma.ledgerTransaction.count({ where: { lodgeId: other.id } }), 0);
  });
});
