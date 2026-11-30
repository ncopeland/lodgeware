/**
 * Lemur Ledger, stored in Prisma.
 *
 * The live Lemur Ledger app uses python3-gnucash. That library is not a
 * dependency of LodgeWare: lodges that leave the module off do not need it,
 * and the Docker image does not install it. This module keeps the same
 * accounting shape: an account tree, double-entry transactions whose splits
 * sum to zero cents, registers, a summary, spending by category, and
 * CSV/OFX/QIF import with dry-run default and import-id dedupe.
 *
 * It is not a GnuCash book file. Dues stay a separate feature.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { OfficerContext } from "@/lib/officer-auth";
import { logContentChange } from "@/lib/content-log";
import {
  IMBALANCE_NAME,
  centsToMoney,
  detectStatementFormat,
  dollarsToCents,
  importIdFor,
  parseStatement,
  qifCategoryPostings,
  type AccountRef,
  type ParsedRow,
  type StatementFormat,
} from "@/lib/ledger-import";

export type Db = PrismaClient;

export class LedgerError extends Error {
  status: number;
  constructor(message: string, status = 422) {
    super(message);
    this.status = status;
  }
}

export const ACCOUNT_TYPES = [
  "BANK",
  "CASH",
  "ASSET",
  "CREDIT",
  "LIABILITY",
  "STOCK",
  "MUTUAL",
  "INCOME",
  "EXPENSE",
  "EQUITY",
  "RECEIVABLE",
  "PAYABLE",
] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

const CREDIT_NORMAL = new Set(["CREDIT", "LIABILITY", "INCOME", "EQUITY", "PAYABLE"]);
const ASSET_TYPES = new Set(["BANK", "CASH", "ASSET", "STOCK", "MUTUAL", "RECEIVABLE"]);
const LIAB_TYPES = new Set(["CREDIT", "LIABILITY", "PAYABLE"]);

function signOf(type: string): number {
  return CREDIT_NORMAL.has(type) ? -1 : 1;
}

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function dateAtNoon(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new LedgerError("invalid date");
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
}

type Acct = {
  id: string;
  lodgeId: string;
  parentId: string | null;
  name: string;
  fullName: string;
  type: string;
  description: string;
  code: string;
  placeholder: boolean;
};

const CHART: { name: string; type: AccountType; placeholder: boolean; parent?: string }[] = [
  { name: "Assets", type: "ASSET", placeholder: true },
  { name: "Liabilities", type: "LIABILITY", placeholder: true },
  { name: "Income", type: "INCOME", placeholder: true },
  { name: "Expenses", type: "EXPENSE", placeholder: true },
  { name: "Equity", type: "EQUITY", placeholder: true },
  { name: "Opening Balances", type: "EQUITY", placeholder: false, parent: "Equity" },
];

/** Empty generic chart. No bank names and no balances. */
export async function ensureChart(lodgeId: string, client: Db = prisma): Promise<void> {
  const count = await client.ledgerAccount.count({ where: { lodgeId } });
  if (count > 0) return;
  const ids = new Map<string, string>();
  for (const row of CHART) {
    const parentId = row.parent ? ids.get(row.parent) ?? null : null;
    const parentFull = row.parent ?? "";
    const fullName = parentFull ? `${parentFull}:${row.name}` : row.name;
    const created = await client.ledgerAccount.create({
      data: {
        lodgeId,
        parentId,
        name: row.name,
        fullName,
        type: row.type,
        placeholder: row.placeholder,
      },
    });
    ids.set(row.name, created.id);
  }
}

async function accountsOf(lodgeId: string, client: Db): Promise<Acct[]> {
  return client.ledgerAccount.findMany({ where: { lodgeId }, orderBy: { fullName: "asc" } });
}

async function rawBalances(lodgeId: string, client: Db): Promise<Map<string, number>> {
  const grouped = await client.ledgerSplit.groupBy({
    by: ["accountId"],
    where: { lodgeId },
    _sum: { valueCents: true },
  });
  const map = new Map<string, number>();
  for (const g of grouped) map.set(g.accountId, g._sum.valueCents ?? 0);
  return map;
}

export type AccountNode = {
  id: string;
  name: string;
  full_name: string;
  type: string;
  parent: string | null;
  placeholder: boolean;
  description: string;
  code: string;
  balance: string;
  total: string;
  children: AccountNode[];
};

export async function listAccounts(lodgeId: string, flat = false, client: Db = prisma) {
  await ensureChart(lodgeId, client);
  const rows = await accountsOf(lodgeId, client);
  const raw = await rawBalances(lodgeId, client);
  const byParent = new Map<string | null, Acct[]>();
  for (const a of rows) {
    const key = a.parentId;
    const list = byParent.get(key) ?? [];
    list.push(a);
    byParent.set(key, list);
  }
  for (const list of byParent.values()) list.sort((a, b) => a.name.localeCompare(b.name));

  function node(a: Acct): AccountNode & { _raw: number } {
    const kids = (byParent.get(a.id) ?? []).map(node);
    const own = raw.get(a.id) ?? 0;
    const totalRaw = own + kids.reduce((s, k) => s + k._raw, 0);
    const sg = signOf(a.type);
    return {
      id: a.id,
      name: a.name,
      full_name: a.fullName,
      type: a.type,
      parent: a.parentId,
      placeholder: a.placeholder,
      description: a.description,
      code: a.code,
      balance: centsToMoney(own * sg),
      total: centsToMoney(totalRaw * sg),
      children: kids,
      _raw: totalRaw,
    };
  }
  const tree = (byParent.get(null) ?? []).map(node);
  if (!flat) {
    const strip = (n: AccountNode & { _raw?: number }): AccountNode => {
      const { _raw: _drop, ...rest } = n;
      void _drop;
      return { ...rest, children: rest.children.map((c) => strip(c as AccountNode & { _raw: number })) };
    };
    return tree.map(strip);
  }
  const flatList: Omit<AccountNode, "children">[] = [];
  const walk = (n: AccountNode) => {
    const { children, ...rest } = n;
    flatList.push(rest);
    children.forEach(walk);
  };
  tree.forEach((n) => walk(n));
  return flatList;
}

export async function getAccount(lodgeId: string, id: string, client: Db = prisma) {
  await ensureChart(lodgeId, client);
  const a = await client.ledgerAccount.findFirst({ where: { id, lodgeId } });
  if (!a) throw new LedgerError("account not found", 404);
  const raw = await rawBalances(lodgeId, client);
  const own = raw.get(a.id) ?? 0;
  const [splitCount, childCount] = await Promise.all([
    client.ledgerSplit.count({ where: { lodgeId, accountId: a.id } }),
    client.ledgerAccount.count({ where: { lodgeId, parentId: a.id } }),
  ]);
  return {
    id: a.id,
    name: a.name,
    full_name: a.fullName,
    type: a.type,
    parent: a.parentId,
    placeholder: a.placeholder,
    description: a.description,
    code: a.code,
    balance: centsToMoney(own * signOf(a.type)),
    split_count: splitCount,
    child_count: childCount,
  };
}

function checkType(type: string): AccountType {
  if (!(ACCOUNT_TYPES as readonly string[]).includes(type)) {
    throw new LedgerError(`type must be one of ${ACCOUNT_TYPES.join(", ")}`);
  }
  return type as AccountType;
}

function checkName(name: string) {
  const n = name.trim();
  if (!n) throw new LedgerError("account name is required");
  if (n.length > 200) throw new LedgerError("account name is too long");
  if (n.includes(":")) throw new LedgerError("account names cannot contain ':'");
  return n;
}

export async function createAccount(
  lodgeId: string,
  body: {
    name: string;
    type: string;
    parent?: string | null;
    description?: string;
    code?: string;
    placeholder?: boolean;
  },
  client: Db = prisma,
) {
  await ensureChart(lodgeId, client);
  const type = checkType(body.type);
  const name = checkName(body.name);
  const parentId = !body.parent || body.parent === "root" ? null : body.parent;
  let parentFull = "";
  if (parentId) {
    const parent = await client.ledgerAccount.findFirst({ where: { id: parentId, lodgeId } });
    if (!parent) throw new LedgerError("account not found", 404);
    parentFull = parent.fullName;
  }
  const clash = await client.ledgerAccount.findFirst({
    where: { lodgeId, parentId, name },
  });
  if (clash) throw new LedgerError(`an account named '${name}' already exists there`, 409);
  const fullName = parentFull ? `${parentFull}:${name}` : name;
  const row = await client.ledgerAccount.create({
    data: {
      lodgeId,
      parentId,
      name,
      fullName,
      type,
      description: (body.description || "").slice(0, 500),
      code: (body.code || "").slice(0, 40),
      placeholder: Boolean(body.placeholder),
    },
  });
  return getAccount(lodgeId, row.id, client);
}

export async function updateAccount(
  lodgeId: string,
  id: string,
  body: {
    name?: string;
    type?: string;
    parent?: string | null;
    description?: string;
    code?: string;
    placeholder?: boolean;
  },
  client: Db = prisma,
) {
  await ensureChart(lodgeId, client);
  const all = await accountsOf(lodgeId, client);
  const a = all.find((x) => x.id === id);
  if (!a) throw new LedgerError("account not found", 404);
  let parentId = a.parentId;
  if (body.parent !== undefined) {
    if (!body.parent || body.parent === "root") parentId = null;
    else {
      if (body.parent === id) throw new LedgerError("cannot move an account under itself");
      let cur: string | null = body.parent;
      const byId = new Map(all.map((x) => [x.id, x]));
      while (cur) {
        if (cur === id) throw new LedgerError("cannot move an account under itself");
        cur = byId.get(cur)?.parentId ?? null;
      }
      if (!byId.has(body.parent)) throw new LedgerError("account not found", 404);
      parentId = body.parent;
    }
  }
  const name = body.name !== undefined ? checkName(body.name) : a.name;
  const type = body.type !== undefined ? checkType(body.type) : a.type;
  const sibling = all.find((x) => x.id !== id && x.parentId === parentId && x.name === name);
  if (sibling) throw new LedgerError(`an account named '${name}' already exists there`, 409);
  const parentFull = parentId ? all.find((x) => x.id === parentId)?.fullName ?? "" : "";
  const fullName = parentFull ? `${parentFull}:${name}` : name;
  await client.$transaction(async (tx) => {
    await tx.ledgerAccount.update({
      where: { id },
      data: {
        name,
        type,
        parentId,
        fullName,
        description: body.description !== undefined ? body.description.slice(0, 500) : a.description,
        code: body.code !== undefined ? body.code.slice(0, 40) : a.code,
        placeholder: body.placeholder !== undefined ? body.placeholder : a.placeholder,
      },
    });
    if (fullName !== a.fullName) {
      const kids = all
        .filter((x) => x.fullName.startsWith(a.fullName + ":"))
        .sort((x, y) => x.fullName.length - y.fullName.length);
      for (const kid of kids) {
        const next = fullName + kid.fullName.slice(a.fullName.length);
        await tx.ledgerAccount.update({ where: { id: kid.id }, data: { fullName: next } });
      }
    }
  });
  return getAccount(lodgeId, id, client);
}

export async function deleteAccount(lodgeId: string, id: string, client: Db = prisma) {
  const a = await client.ledgerAccount.findFirst({ where: { id, lodgeId } });
  if (!a) throw new LedgerError("account not found", 404);
  const [splits, kids] = await Promise.all([
    client.ledgerSplit.count({ where: { lodgeId, accountId: id } }),
    client.ledgerAccount.count({ where: { lodgeId, parentId: id } }),
  ]);
  if (splits || kids) {
    throw new LedgerError("only empty accounts (no transactions, no subaccounts) can be deleted", 409);
  }
  await client.ledgerAccount.delete({ where: { id } });
  return { deleted: id };
}

type TxRow = {
  id: string;
  postedOn: Date;
  num: string;
  description: string;
  notes: string;
  enteredAt: Date;
  splits: { id: string; accountId: string; valueCents: number; memo: string }[];
};

function txJson(t: TxRow, byId: Map<string, Acct>) {
  const splits = t.splits.map((s) => {
    const a = byId.get(s.accountId);
    return {
      id: s.id,
      account: s.accountId,
      account_name: a?.fullName ?? "?",
      account_type: a?.type ?? "",
      value: centsToMoney(s.valueCents),
      memo: s.memo,
    };
  });
  const total = splits.reduce((sum, s) => {
    const c = dollarsToCents(s.value) ?? 0;
    return c > 0 ? sum + c : sum;
  }, 0);
  return {
    id: t.id,
    date: isoDate(t.postedOn),
    num: t.num,
    description: t.description,
    notes: t.notes,
    total: centsToMoney(total),
    splits,
  };
}

async function loadTx(lodgeId: string, id: string, client: Db): Promise<TxRow> {
  const t = await client.ledgerTransaction.findFirst({
    where: { id, lodgeId },
    include: { splits: true },
  });
  if (!t) throw new LedgerError("transaction not found", 404);
  return t;
}

export type SplitIn = { account: string; value: string | number; memo?: string };

export type TxIn = {
  date: string;
  description: string;
  num?: string;
  notes?: string;
  splits: SplitIn[];
};

function validateSplits(rows: Acct[], body: TxIn): { accountId: string; valueCents: number; memo: string }[] {
  if (!body.splits || body.splits.length < 2) throw new LedgerError("a transaction needs at least two splits");
  const byId = new Map(rows.map((a) => [a.id, a]));
  let total = 0;
  const out: { accountId: string; valueCents: number; memo: string }[] = [];
  for (const s of body.splits) {
    const info = byId.get(s.account);
    if (!info) throw new LedgerError("account not found", 404);
    if (info.placeholder) throw new LedgerError(`'${info.fullName}' is a placeholder account; pick a subaccount`);
    const cents = dollarsToCents(s.value);
    if (cents == null) throw new LedgerError("unrecognized amount");
    total += cents;
    out.push({ accountId: info.id, valueCents: cents, memo: (s.memo || "").slice(0, 300) });
  }
  if (total !== 0) throw new LedgerError(`splits must balance to 0.00 (off by ${centsToMoney(total)})`);
  if (out.every((s) => s.valueCents === 0)) throw new LedgerError("transaction has no amount");
  const description = body.description.trim();
  if (!description) throw new LedgerError("description is required");
  if (description.length > 500) throw new LedgerError("description is too long");
  return out;
}

export async function createTransaction(lodgeId: string, body: TxIn, client: Db = prisma) {
  await ensureChart(lodgeId, client);
  const rows = await accountsOf(lodgeId, client);
  const splits = validateSplits(rows, body);
  const t = await client.ledgerTransaction.create({
    data: {
      lodgeId,
      postedOn: dateAtNoon(body.date),
      description: body.description.trim().slice(0, 500),
      num: (body.num || "").slice(0, 40),
      notes: (body.notes || "").slice(0, 2000),
      splits: { create: splits.map((s) => ({ lodgeId, ...s })) },
    },
    include: { splits: true },
  });
  return txJson(t, new Map(rows.map((a) => [a.id, a])));
}

export async function getTransaction(lodgeId: string, id: string, client: Db = prisma) {
  const rows = await accountsOf(lodgeId, client);
  const t = await loadTx(lodgeId, id, client);
  return txJson(t, new Map(rows.map((a) => [a.id, a])));
}

export async function updateTransaction(lodgeId: string, id: string, body: TxIn, client: Db = prisma) {
  await loadTx(lodgeId, id, client);
  const rows = await accountsOf(lodgeId, client);
  const splits = validateSplits(rows, body);
  await client.$transaction(async (tx) => {
    await tx.ledgerSplit.deleteMany({ where: { transactionId: id, lodgeId } });
    await tx.ledgerTransaction.update({
      where: { id },
      data: {
        postedOn: dateAtNoon(body.date),
        description: body.description.trim().slice(0, 500),
        num: (body.num || "").slice(0, 40),
        notes: (body.notes || "").slice(0, 2000),
        splits: { create: splits.map((s) => ({ lodgeId, ...s })) },
      },
    });
  });
  return getTransaction(lodgeId, id, client);
}

export async function deleteTransaction(lodgeId: string, id: string, client: Db = prisma) {
  await loadTx(lodgeId, id, client);
  await client.ledgerTransaction.delete({ where: { id } });
  return { deleted: id };
}

export async function searchTransactions(
  lodgeId: string,
  query: { q?: string; account?: string; start?: string; end?: string; limit?: number },
  client: Db = prisma,
) {
  const rows = await accountsOf(lodgeId, client);
  const byId = new Map(rows.map((a) => [a.id, a]));
  const terms = (query.q || "").toLowerCase().split(/\s+/).filter(Boolean);
  const limit = Math.min(2000, Math.max(1, query.limit ?? 200));
  const txs = await client.ledgerTransaction.findMany({
    where: { lodgeId },
    include: { splits: true },
    orderBy: [{ postedOn: "desc" }, { enteredAt: "desc" }],
  });
  const out = [];
  for (const t of txs) {
    const d = isoDate(t.postedOn);
    if (query.start && d < query.start) continue;
    if (query.end && d > query.end) continue;
    if (query.account && !t.splits.some((s) => s.accountId === query.account)) continue;
    if (terms.length) {
      const hay = [t.description, t.num, t.notes];
      for (const s of t.splits) {
        hay.push(s.memo, byId.get(s.accountId)?.fullName ?? "", centsToMoney(Math.abs(s.valueCents)));
      }
      const h = hay.join(" ").toLowerCase();
      if (!terms.every((w) => h.includes(w))) continue;
    }
    out.push(txJson(t, byId));
    if (out.length >= limit) break;
  }
  return { count: out.length, results: out };
}

export async function register(lodgeId: string, id: string, limit = 500, client: Db = prisma) {
  await ensureChart(lodgeId, client);
  const rows = await accountsOf(lodgeId, client);
  const info = rows.find((a) => a.id === id);
  if (!info) throw new LedgerError("account not found", 404);
  const byId = new Map(rows.map((a) => [a.id, a]));
  const splits = await client.ledgerSplit.findMany({
    where: { lodgeId, accountId: id },
    include: { transaction: { include: { splits: true } } },
  });
  const grouped = new Map<
    string,
    { id: string; date: string; entered: Date; num: string; description: string; memo: string; transfer: string; raw: number }
  >();
  for (const sp of splits) {
    const t = sp.transaction;
    let r = grouped.get(t.id);
    if (!r) {
      const others: string[] = [];
      for (const o of t.splits) {
        if (o.accountId !== id && !others.includes(o.accountId)) others.push(o.accountId);
      }
      const transfer =
        others.length === 1
          ? byId.get(others[0])?.fullName ?? "?"
          : others.length
            ? "-- Split Transaction --"
            : "";
      r = {
        id: t.id,
        date: isoDate(t.postedOn),
        entered: t.enteredAt,
        num: t.num,
        description: t.description,
        memo: sp.memo,
        transfer,
        raw: 0,
      };
      grouped.set(t.id, r);
    }
    r.raw += sp.valueCents;
  }
  const ordered = [...grouped.values()].sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : a.entered.getTime() - b.entered.getTime() || a.num.localeCompare(b.num),
  );
  let running = 0;
  const sg = signOf(info.type);
  const lines = ordered.map((r) => {
    running += r.raw;
    return {
      id: r.id,
      date: r.date,
      num: r.num,
      description: r.description,
      memo: r.memo,
      transfer: r.transfer,
      amount: centsToMoney(r.raw * sg),
      balance: centsToMoney(running * sg),
    };
  });
  lines.reverse();
  const cap = Math.min(5000, Math.max(1, limit));
  return {
    account: {
      id: info.id,
      full_name: info.fullName,
      type: info.type,
      placeholder: info.placeholder,
      balance: centsToMoney(running * sg),
    },
    count: lines.length,
    rows: lines.slice(0, cap),
  };
}

function monthBounds(start?: string, end?: string) {
  const today = new Date();
  const iso = start || today.toISOString().slice(0, 10).replace(/-\d{2}$/, "-01");
  const endIso =
    end ||
    (() => {
      const [y, m] = iso.split("-").map(Number);
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
    })();
  return { start: iso, end: endIso };
}

export async function spendingReport(lodgeId: string, start?: string, end?: string, client: Db = prisma) {
  await ensureChart(lodgeId, client);
  const bounds = monthBounds(start, end);
  const rows = await accountsOf(lodgeId, client);
  const byId = new Map(rows.map((a) => [a.id, a]));
  const txs = await client.ledgerTransaction.findMany({
    where: { lodgeId },
    include: { splits: true },
  });
  const sums = new Map<string, number>();
  for (const t of txs) {
    const d = isoDate(t.postedOn);
    if (d < bounds.start || d > bounds.end) continue;
    for (const s of t.splits) {
      const type = byId.get(s.accountId)?.type;
      if (type !== "EXPENSE" && type !== "INCOME") continue;
      sums.set(s.accountId, (sums.get(s.accountId) ?? 0) + s.valueCents);
    }
  }
  const cats = new Map<string, { name: string; raw: number; accounts: { id: string; full_name: string; amount: string }[] }>();
  let income = 0;
  for (const [id, raw] of sums) {
    const info = byId.get(id);
    if (!info || !raw) continue;
    if (info.type === "INCOME") {
      income += -raw;
      continue;
    }
    const parts = info.fullName.split(":");
    const name = parts[1] || parts[0];
    const c = cats.get(name) ?? { name, raw: 0, accounts: [] };
    c.raw += raw;
    c.accounts.push({ id, full_name: info.fullName, amount: centsToMoney(raw) });
    cats.set(name, c);
  }
  const list = [...cats.values()].sort((a, b) => b.raw - a.raw);
  const total = list.reduce((s, c) => s + c.raw, 0);
  return {
    start: bounds.start,
    end: bounds.end,
    total: centsToMoney(total),
    income: centsToMoney(income),
    net: centsToMoney(income - total),
    categories: list.map((c) => ({ name: c.name, amount: centsToMoney(c.raw), accounts: c.accounts })),
  };
}

export async function summary(lodgeId: string, client: Db = prisma) {
  await ensureChart(lodgeId, client);
  const rows = await accountsOf(lodgeId, client);
  const raw = await rawBalances(lodgeId, client);
  let assets = 0;
  let liabs = 0;
  const accts = [];
  for (const a of rows) {
    const own = raw.get(a.id) ?? 0;
    if (ASSET_TYPES.has(a.type)) assets += own;
    else if (LIAB_TYPES.has(a.type)) liabs += own;
    else continue;
    if (!a.placeholder) {
      accts.push({
        id: a.id,
        full_name: a.fullName,
        type: a.type,
        balance: centsToMoney(own * signOf(a.type)),
      });
    }
  }
  return {
    assets: centsToMoney(assets),
    liabilities: centsToMoney(-liabs),
    net_worth: centsToMoney(assets + liabs),
    accounts: accts,
  };
}

async function ensureImbalance(lodgeId: string, client: Db | Prisma.TransactionClient): Promise<string> {
  const existing = await client.ledgerAccount.findFirst({
    where: { lodgeId, fullName: IMBALANCE_NAME },
  });
  if (existing) return existing.id;
  const created = await client.ledgerAccount.create({
    data: {
      lodgeId,
      name: IMBALANCE_NAME,
      fullName: IMBALANCE_NAME,
      type: "BANK",
      placeholder: false,
      description: "Uncategorized amounts from imports",
    },
  });
  return created.id;
}

export type ImportBody = {
  account: string;
  format?: string;
  content: string;
  filename?: string;
  counter_out?: string | null;
  counter_in?: string | null;
  invert?: boolean;
  dry_run?: boolean;
};

export type ImportPreviewRow = {
  date: string;
  description: string;
  amount: string;
  duplicate: boolean;
  import_id: string;
  suggested_account: string;
  category_label: string;
  uncategorized: boolean;
};

export type StagedPosting = {
  date: string;
  description: string;
  notes: string;
  skip: boolean;
  splits: { accountId: string; valueCents: number; memo: string }[];
};

const IMPORT_ID_RE = /import-id: (\S+)/g;

async function existingImportIds(lodgeId: string, client: Db): Promise<Set<string>> {
  const notes = await client.ledgerTransaction.findMany({
    where: { lodgeId, notes: { contains: "import-id:" } },
    select: { notes: true },
  });
  const ids = new Set<string>();
  for (const n of notes) {
    for (const m of n.notes.matchAll(IMPORT_ID_RE)) ids.add(m[1]);
  }
  return ids;
}

export async function previewImport(lodgeId: string, body: ImportBody, client: Db = prisma) {
  await ensureChart(lodgeId, client);
  if (!body.content || !body.content.trim()) throw new LedgerError("Choose a file or paste statement text.");
  if (body.content.length > 1_500_000) throw new LedgerError("That file is too large to import.");
  const rows = await accountsOf(lodgeId, client);
  const target = rows.find((a) => a.id === body.account);
  if (!target) throw new LedgerError("account not found", 404);
  if (target.placeholder) throw new LedgerError("pick a non-placeholder account to import into");
  for (const c of [body.counter_in, body.counter_out]) {
    if (c && !rows.some((a) => a.id === c)) throw new LedgerError("account not found", 404);
  }
  const format = (body.format?.toLowerCase() as StatementFormat) || detectStatementFormat(body.content, body.filename);
  if (format !== "csv" && format !== "ofx" && format !== "qif") throw new LedgerError("format must be csv, ofx, or qif");
  let parsed: ParsedRow[];
  try {
    parsed = parseStatement(body.content, format);
  } catch (e) {
    throw new LedgerError(e instanceof Error ? e.message : "Could not parse that file");
  }
  const refs: AccountRef[] = rows.map((a) => ({
    id: a.id,
    name: a.name,
    fullName: a.fullName,
    placeholder: a.placeholder,
  }));
  const existing = await existingImportIds(lodgeId, client);
  const seen = new Map<string, number>();
  const preview: ImportPreviewRow[] = [];
  const postings: StagedPosting[] = [];
  let duplicates = 0;
  const invert = Boolean(body.invert);
  for (const row of parsed) {
    const amountCents = invert ? -row.amountCents : row.amountCents;
    const oriented: ParsedRow = invert
      ? {
          ...row,
          amountCents,
          splits: row.splits.map((s) => ({ ...s, amountCents: -s.amountCents })),
        }
      : { ...row, amountCents };
    const iid = importIdFor(target.id, oriented, seen);
    const dup = existing.has(iid);
    if (dup) duplicates += 1;
    const built = buildPosting(lodgeId, target.id, oriented, format, body, refs, iid, dup);
    preview.push(built.preview);
    postings.push(built.posting);
    if (preview.length >= 500) break;
  }
  return {
    dry_run: body.dry_run !== false,
    format,
    parsed: parsed.length,
    created: 0,
    duplicates,
    rows: preview,
    postings,
  };
}

function buildPosting(
  _lodgeId: string,
  accountId: string,
  row: ParsedRow,
  format: StatementFormat,
  body: ImportBody,
  refs: AccountRef[],
  iid: string,
  dup: boolean,
): { preview: ImportPreviewRow; posting: StagedPosting } {
  const splits: { accountId: string; valueCents: number; memo: string }[] = [
    { accountId, valueCents: row.amountCents, memo: "" },
  ];
  let suggested = IMBALANCE_NAME;
  let label = "";
  let uncategorized = false;
  if (format === "qif" && (row.category || row.splits.length)) {
    const parts = qifCategoryPostings(row, refs);
    label = parts.map((p) => p.label).filter(Boolean).join("; ");
    const names: string[] = [];
    for (const p of parts) {
      if (p.valueCents === 0) continue;
      if (p.accountId) {
        splits.push({ accountId: p.accountId, valueCents: p.valueCents, memo: p.memo });
        names.push(refs.find((a) => a.id === p.accountId)?.fullName ?? p.label);
      } else {
        uncategorized = true;
        splits.push({ accountId: "imbalance", valueCents: p.valueCents, memo: p.memo || p.label });
        names.push(p.label ? `${IMBALANCE_NAME} (${p.label})` : IMBALANCE_NAME);
      }
    }
    suggested = names.join("; ") || IMBALANCE_NAME;
    if (!parts.length || parts.every((p) => !p.accountId)) uncategorized = true;
  } else {
    const counter = row.amountCents > 0 ? body.counter_in : body.counter_out;
    const counterAcct = counter ? refs.find((a) => a.id === counter) : undefined;
    if (counterAcct && !counterAcct.placeholder) {
      splits.push({ accountId: counterAcct.id, valueCents: -row.amountCents, memo: "" });
      suggested = counterAcct.fullName;
    } else {
      uncategorized = true;
      splits.push({ accountId: "imbalance", valueCents: -row.amountCents, memo: "" });
      suggested = IMBALANCE_NAME;
    }
  }
  const sum = splits.reduce((s, x) => s + x.valueCents, 0);
  if (sum !== 0) {
    uncategorized = true;
    splits.push({ accountId: "imbalance", valueCents: -sum, memo: "rounding" });
  }
  return {
    preview: {
      date: row.date,
      description: row.description,
      amount: centsToMoney(row.amountCents),
      duplicate: dup,
      import_id: iid,
      suggested_account: suggested,
      category_label: label,
      uncategorized,
    },
    posting: {
      date: row.date,
      description: row.description.slice(0, 500),
      notes: `import-id: ${iid}`,
      skip: dup || row.amountCents === 0,
      splits: splits.filter((s) => s.valueCents !== 0),
    },
  };
}

export async function postStaged(
  lodgeId: string,
  postings: StagedPosting[],
  client: Db = prisma,
): Promise<{ created: number; duplicates: number }> {
  await ensureChart(lodgeId, client);
  const existing = await existingImportIds(lodgeId, client);
  let created = 0;
  let duplicates = 0;
  let imbalanceId: string | null = null;
  await client.$transaction(async (tx) => {
    for (const p of postings) {
      const idMatch = /import-id: (\S+)/.exec(p.notes);
      const iid = idMatch?.[1] ?? "";
      if (p.skip || (iid && existing.has(iid))) {
        duplicates += 1;
        continue;
      }
      const needsImbalance = p.splits.some((s) => s.accountId === "imbalance");
      if (needsImbalance && !imbalanceId) imbalanceId = await ensureImbalance(lodgeId, tx);
      const splits = p.splits.map((s) => ({
        lodgeId,
        accountId: s.accountId === "imbalance" ? imbalanceId! : s.accountId,
        valueCents: s.valueCents,
        memo: s.memo,
      }));
      const sum = splits.reduce((n, s) => n + s.valueCents, 0);
      if (sum !== 0) throw new LedgerError(`splits must balance to 0.00 (off by ${centsToMoney(sum)})`);
      const ids = new Set(splits.map((s) => s.accountId));
      const found = await tx.ledgerAccount.findMany({
        where: { lodgeId, id: { in: [...ids] } },
        select: { id: true, placeholder: true },
      });
      if (found.length !== ids.size) throw new LedgerError("An account in this preview no longer exists.");
      if (found.some((a) => a.placeholder)) throw new LedgerError("A preview account is a placeholder.");
      await tx.ledgerTransaction.create({
        data: {
          lodgeId,
          postedOn: dateAtNoon(p.date),
          description: p.description,
          notes: p.notes,
          splits: { create: splits },
        },
      });
      if (iid) existing.add(iid);
      created += 1;
    }
  });
  return { created, duplicates };
}

export async function importStatement(lodgeId: string, body: ImportBody, client: Db = prisma) {
  const preview = await previewImport(lodgeId, body, client);
  const dry = body.dry_run !== false;
  if (dry) return { ...preview, created: 0 };
  const posted = await postStaged(lodgeId, preview.postings, client);
  return { ...preview, dry_run: false, created: posted.created, duplicates: posted.duplicates };
}

/** Officer confirm of a SISec import proposal. Does not run unless called from confirm. */
export async function applyStagedLedgerImport(
  ctx: OfficerContext,
  after: { summary?: string; postings?: StagedPosting[] },
  client: Db = prisma,
) {
  const postings = after.postings;
  if (!Array.isArray(postings)) throw new LedgerError("This preview has no transactions to post.");
  const result = await postStaged(ctx.lodgeId, postings, client);
  await logContentChange({
    ctx,
    action: "import_ledger",
    targetType: "ledger",
    targetId: ctx.lodgeId,
    summary: `Lemur Ledger import posted ${result.created} transaction(s); ${result.duplicates} duplicate(s) skipped.`,
    after: { created: result.created, duplicates: result.duplicates },
    source: "ai_assistant",
    client,
  });
  return result;
}
