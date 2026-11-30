import { test } from "node:test";
import assert from "node:assert/strict";
import { lodgeSeed, withTempPrisma } from "./temp-db.ts";
import {
  createAccount,
  ensureChart,
  importStatement,
  listAccounts,
  summary,
} from "../src/lib/ledger.ts";

test("new ledger chart is generic and zero, import previews then dedupes", async () => {
  await withTempPrisma(async (prisma) => {
    const a = await prisma.lodge.create({
      data: { ...lodgeSeed("alpha", "Alpha"), moduleLedger: true },
    });
    const b = await prisma.lodge.create({
      data: { ...lodgeSeed("beta", "Beta"), moduleLedger: true },
    });
    await ensureChart(a.id, prisma);
    await ensureChart(b.id, prisma);
    const flat = (await listAccounts(a.id, true, prisma)) as { id: string; full_name: string; placeholder: boolean }[];
    const names = flat.map((row) => row.full_name).sort();
    assert.deepEqual(names, [
      "Assets",
      "Equity",
      "Equity:Opening Balances",
      "Expenses",
      "Income",
      "Liabilities",
    ]);
    const sum = await summary(a.id, prisma);
    assert.equal(sum.assets, "0.00");
    assert.equal(sum.liabilities, "0.00");
    assert.equal(sum.net_worth, "0.00");

    const expenses = flat.find((row) => row.full_name === "Expenses")!;
    const bank = await createAccount(a.id, { name: "Checking", type: "BANK" }, prisma);
    const groceries = await createAccount(
      a.id,
      { name: "Groceries", type: "EXPENSE", parent: expenses.id },
      prisma,
    );
    const csv = "Date,Description,Amount\n2024-01-15,Market,-12.50\n";
    const preview = await importStatement(
      a.id,
      { account: bank.id, format: "csv", content: csv, dry_run: true, counter_out: groceries.id },
      prisma,
    );
    assert.equal(preview.dry_run, true);
    assert.equal(preview.created, 0);
    assert.equal(preview.rows[0].duplicate, false);
    assert.equal(await prisma.ledgerTransaction.count({ where: { lodgeId: a.id } }), 0);

    const posted = await importStatement(
      a.id,
      { account: bank.id, format: "csv", content: csv, dry_run: false, counter_out: groceries.id },
      prisma,
    );
    assert.equal(posted.created, 1);
    const again = await importStatement(
      a.id,
      { account: bank.id, format: "csv", content: csv, dry_run: false, counter_out: groceries.id },
      prisma,
    );
    assert.equal(again.created, 0);
    assert.equal(again.duplicates, 1);
    assert.equal(await prisma.ledgerTransaction.count({ where: { lodgeId: a.id } }), 1);
    assert.equal(await prisma.ledgerTransaction.count({ where: { lodgeId: b.id } }), 0);

    const qif = `!Type:Bank
D01/20/2024
T-9.00
PCafe
LGroceries
^
D01/21/2024
T-3.00
PMystery
LUnknown Category
^
`;
    const qifPreview = await importStatement(
      a.id,
      { account: bank.id, format: "qif", filename: "book.qif", content: qif, dry_run: true },
      prisma,
    );
    assert.equal(qifPreview.created, 0);
    assert.match(qifPreview.rows[0].suggested_account, /Groceries/);
    assert.match(qifPreview.rows[1].suggested_account, /Imbalance-USD/);
    assert.equal(qifPreview.rows[1].uncategorized, true);
    const namesAfter = ((await listAccounts(a.id, true, prisma)) as { full_name: string }[]).map((row) => row.full_name);
    assert.equal(namesAfter.includes("Unknown Category"), false);
  });
});
