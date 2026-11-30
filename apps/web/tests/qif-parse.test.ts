import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseQif, parseStatementDate, qifCategoryPostings } from "../src/lib/ledger-import.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

test("QIF dates, payee, and splits", () => {
  const rows = parseQif(`!Type:Bank
D1/5'24
T-80.00
PCorner Store
SGroceries
Efood
$-50.00
SHousehold
Epaper
$-30.00
^
D01/16/2024
T100.00
PPaycheck
LIncome:Salary
^
`);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].date, "2024-01-05");
  assert.equal(rows[0].amountCents, -8000);
  assert.equal(rows[0].description, "Corner Store");
  assert.equal(rows[0].splits.length, 2);
  assert.equal(rows[0].splits[0].amountCents, -5000);
  assert.equal(rows[0].splits[1].memo, "paper");
  assert.equal(rows[1].date, "2024-01-16");
  assert.equal(rows[1].category, "Income:Salary");
  assert.equal(parseStatementDate("20240115"), "2024-01-15");
});

test("QIF categories match an existing account or stay uncategorized", () => {
  const rows = parseQif(`!Type:CCard
D02/01/2024
T-12.00
PMarket
LGroceries
^
D02/02/2024
T-4.00
PCafe
LNot A Real Account
^
`);
  const accounts = [
    { id: "g", name: "Groceries", fullName: "Expenses:Groceries", placeholder: false },
    { id: "e", name: "Expenses", fullName: "Expenses", placeholder: true },
  ];
  const matched = qifCategoryPostings(rows[0], accounts);
  assert.equal(matched[0].accountId, "g");
  assert.equal(matched[0].uncategorized, false);
  assert.equal(matched[0].valueCents, 1200);
  const missed = qifCategoryPostings(rows[1], accounts);
  assert.equal(missed[0].accountId, null);
  assert.equal(missed[0].uncategorized, true);
});

test("committed sample tenants keep the ledger off", () => {
  for (const name of ["example.json", "testlodge.json"]) {
    const tenant = JSON.parse(readFileSync(path.join(root, "tenants", name), "utf8"));
    assert.notEqual(tenant.modules?.ledger, true);
  }
});
