# Lemur Ledger

Lemur Ledger is an optional officer book for one lodge. The members portal label is **Lemur Ledger**. Members and the public do not see it. Another lodge’s database does not contain this book.

`modules.ledger` is off by default, including the sample tenants in this repository. Turn it on in that lodge’s `tenant.json` (`"ledger": true` under `modules`) and restart so the seed or the next request can see the flag. You can also set the lodge row’s `moduleLedger` column. Do not enable it for a sample tenant you commit.

## What an officer gets

Phone-sized pages under `/portal/ledger` (hash routes on that page):

- `#/` dashboard: balances and spending by category
- `#/accounts` account tree
- `#/account/<id>` register, edit, delete if the account is empty
- `#/tx/new` and `#/tx/<id>` transactions with splits
- `#/search`
- `#/import` QIF, CSV, and OFX. The file picker accepts `.qif`

A newly enabled lodge gets an empty generic chart: Assets, Liabilities, Income, Expenses, Equity (placeholders), Opening Balances, all at zero. Imbalance-USD is created only when an import needs an uncategorized counter. No bank name or balance is invented.

Placeholder accounts are allowed. Only empty accounts (no splits, no subaccounts) can be deleted. Splits on a transaction are signed cents and must sum to zero.

Import defaults to a preview (`dry_run`). Duplicates are skipped when a transaction note already contains `import-id: …` (a FITID, or a hash of the account, date, amount, and description). CSV and OFX can name money-in and money-out accounts; otherwise the other side is Imbalance-USD. QIF `L` categories and `S` / `E` / `$` splits map onto an existing account when the name matches. Unmatched names stay uncategorized. They do not create a pile of accounts. Signs can be flipped.

## Storage

The original Lemur Ledger engine is Python `python3-gnucash` over a GnuCash SQLite book. LodgeWare does not install that library and does not require it for lodges that leave the module off. The same account, split, transaction, and import behavior is stored in Prisma (SQLite): an account tree, double-entry splits that sum to zero, registers, a summary, spending by category, and import-id dedupe. These rows are not a GnuCash file you can open in GnuCash. Dues stay a separate feature. SISec cannot change dues.

## SISec

With `modules.ai_assistant` and `modules.ledger` both on, and an officer signed in, SISec may read this lodge’s ledger and stage `propose_ledger_import`. Confirm posts the preview. Cancel discards it. Previews expire after two hours. SISec cannot post by itself, delete transactions, or change the module flag.

## Try it locally with samples still off

```bash
cd apps/web
# point DATABASE_URL and TENANT_SLUG at a lodge that is not a committed sample,
# set modules.ledger to true in that lodge's tenant file, then:
npm run dev
```

Sign in as an officer and open `/portal/ledger`. The sample files `tenants/example.json` and `tenants/testlodge.json` keep `"ledger": false`.
