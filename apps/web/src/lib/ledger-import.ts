/**
 * Statement parsers for Lemur Ledger.
 * CSV and OFX follow the Lemur Ledger engine. QIF is added here.
 * Nothing in this file posts a transaction or touches a lodge.
 */
import { createHash } from "crypto";

export type StatementFormat = "csv" | "ofx" | "qif";

export type ParsedSplit = {
  category: string;
  memo: string;
  amountCents: number;
};

export type ParsedRow = {
  date: string;
  description: string;
  /** Signed cents on the account the file is imported into. Positive is money in. */
  amountCents: number;
  fitid: string;
  memo: string;
  num: string;
  category: string | null;
  splits: ParsedSplit[];
};

export class ImportParseError extends Error {}

const CENT = 100;

export function detectStatementFormat(content: string, filename?: string): StatementFormat {
  const name = (filename || "").toLowerCase();
  if (name.endsWith(".qif")) return "qif";
  if (name.endsWith(".ofx") || name.endsWith(".qfx")) return "ofx";
  if (name.endsWith(".csv")) return "csv";
  if (/^\s*!/m.test(content) && /!Type:/i.test(content)) return "qif";
  if (/<OFX>|OFXHEADER/i.test(content)) return "ofx";
  return "csv";
}

export function centsToMoney(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const body = `${Math.floor(abs / CENT)}.${String(abs % CENT).padStart(2, "0")}`;
  return neg ? `-${body}` : body;
}

/** Dollars text or number to integer cents. Half-up on the third decimal. */
export function dollarsToCents(input: string | number | null | undefined): number | null {
  if (input == null) return null;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) throw new ImportParseError(`unrecognized amount '${input}'`);
    return dollarsToCents(input.toFixed(4));
  }
  let s = input.trim().replace(/[$\s]/g, "").replace(/,/g, "");
  if (!s) return null;
  let neg = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    neg = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith("+")) s = s.slice(1);
  if (s.startsWith("-")) {
    neg = !neg;
    s = s.slice(1);
  }
  if (!/^\d+(\.\d+)?$/.test(s)) {
    throw new ImportParseError(`unrecognized amount '${input}'`);
  }
  const [whole, frac = ""] = s.split(".");
  const padded = (frac + "000").slice(0, 3);
  let cents = Number(whole) * 100 + Number(padded.slice(0, 2));
  if (padded[2] >= "5") cents += 1;
  return neg ? -cents : cents;
}

export function parseStatementDate(raw: string): string {
  const original = raw.trim();
  if (!original) throw new ImportParseError("missing date");
  const s = original.replace(/'/g, "/").replace(/\./g, "/");
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(original);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const ymd = /^(\d{4})(\d{2})(\d{2})/.exec(s);
  if (ymd && !s.includes("/") && !s.includes("-")) {
    return checkYmd(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]), original);
  }
  const slash = /^(\d{1,4})\/(\d{1,2})\/(\d{1,4})$/.exec(s);
  if (slash) {
    const a = Number(slash[1]);
    const b = Number(slash[2]);
    const c = Number(slash[3]);
    if (slash[1].length === 4) return checkYmd(a, b, c, original);
    const year = c < 100 ? (c >= 70 ? 1900 + c : 2000 + c) : c;
    return checkYmd(year, a, b, original);
  }
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const mon = /^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{2,4})$/.exec(original) ||
    /^([A-Za-z]{3})\s+(\d{1,2}),?\s+(\d{4})$/.exec(original);
  if (mon) {
    if (/^\d/.test(mon[1])) {
      const month = months.indexOf(mon[2].toLowerCase()) + 1;
      const year = mon[3].length === 2 ? (Number(mon[3]) >= 70 ? 1900 + Number(mon[3]) : 2000 + Number(mon[3])) : Number(mon[3]);
      return checkYmd(year, month, Number(mon[1]), original);
    }
    const month = months.indexOf(mon[1].toLowerCase()) + 1;
    return checkYmd(Number(mon[3]), month, Number(mon[2]), original);
  }
  throw new ImportParseError(`unrecognized date '${original}'`);
}

function checkYmd(year: number, month: number, day: number, original: string): string {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2200) {
    throw new ImportParseError(`unrecognized date '${original}'`);
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    throw new ImportParseError(`unrecognized date '${original}'`);
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseCsv(content: string): ParsedRow[] {
  const text = content.replace(/^\uFEFF/, "");
  const rows = parseCsvRecords(text);
  if (rows.length < 2) throw new ImportParseError("CSV has no header row");
  const header = rows[0].map((c) => c.trim());
  if (header.every((c) => !c)) throw new ImportParseError("CSV has no header row");
  const cols = header.map((c) => c.toLowerCase());
  const pick = (...names: string[]) => {
    for (const n of names) {
      const i = cols.findIndex((c) => c === n || c.startsWith(n));
      if (i >= 0) return i;
    }
    return -1;
  };
  const cDate = pick("date", "posted", "transaction date");
  const cDesc = pick("description", "name", "payee", "merchant", "memo", "note");
  const cAmt = pick("amount", "amount (total)", "total");
  const cDebit = pick("debit", "withdrawal");
  const cCredit = pick("credit", "deposit");
  const cId = pick("id", "transaction id", "reference");
  if (cDate < 0 || (cAmt < 0 && cDebit < 0 && cCredit < 0)) {
    throw new ImportParseError(
      `need a date column and an amount (or debit/credit) column; found ${header.join(", ")}`,
    );
  }
  const out: ParsedRow[] = [];
  for (const r of rows.slice(1)) {
    if (!r.some((c) => c.trim())) continue;
    const dateRaw = (r[cDate] || "").trim();
    if (!dateRaw) continue;
    let cents: number | null;
    if (cAmt >= 0) {
      cents = dollarsToCents(r[cAmt] || "");
    } else {
      const credit = dollarsToCents(r[cCredit] || "") ?? 0;
      const debit = dollarsToCents(r[cDebit] || "") ?? 0;
      cents = credit - Math.abs(debit);
    }
    if (cents == null) continue;
    out.push({
      date: parseStatementDate(dateRaw),
      description: ((cDesc >= 0 ? r[cDesc] : "") || "").trim() || "(no description)",
      amountCents: cents,
      fitid: cId >= 0 ? (r[cId] || "").trim() : "",
      memo: "",
      num: "",
      category: null,
      splits: [],
    });
  }
  return out;
}

function parseCsvRecords(text: string): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quote = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quote = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') {
      quote = true;
      continue;
    }
    if (ch === ",") {
      row.push(cell);
      cell = "";
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      records.push(row);
      row = [];
      continue;
    }
    cell += ch;
  }
  if (cell.length || row.length) {
    row.push(cell);
    records.push(row);
  }
  return records;
}

export function parseOfx(content: string): ParsedRow[] {
  const rows: ParsedRow[] = [];
  const blocks = content.match(/<STMTTRN>([\s\S]*?)(?:<\/STMTTRN>|(?=<STMTTRN>)|(?=<\/BANKTRANLIST>))/gi) || [];
  for (const block of blocks) {
    const tag = (name: string) => {
      const m = new RegExp(`<${name}>([^<\\r\\n]*)`, "i").exec(block);
      return m ? m[1].trim() : "";
    };
    const dt = tag("DTPOSTED");
    if (!dt) continue;
    const name = tag("NAME");
    const memo = tag("MEMO");
    const amt = dollarsToCents(tag("TRNAMT"));
    if (amt == null) continue;
    rows.push({
      date: parseStatementDate(dt.slice(0, 8)),
      description: name || memo || "(no description)",
      amountCents: amt,
      fitid: tag("FITID"),
      memo,
      num: tag("CHECKNUM") || tag("REFNUM"),
      category: null,
      splits: [],
    });
  }
  return rows;
}

const NON_TXN_TYPES = /^(cat|class|memorized|prices|invitem|security|template)$/i;

/**
 * Common Quicken QIF: !Type:Bank / CCard / Cash / etc.,
 * D/T/P/M/N/C/L and split S/E/$ lines, ^ ends a record.
 */
export function parseQif(content: string): ParsedRow[] {
  const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/);
  let inTxn = false;
  let skip = false;
  const out: ParsedRow[] = [];
  let rec: {
    date: string;
    amount: string;
    payee: string;
    memo: string;
    num: string;
    category: string;
    splits: { category: string; memo: string; amount: string }[];
  } | null = null;
  let split: { category: string; memo: string; amount: string } | null = null;

  const flushSplit = () => {
    if (split && rec) rec.splits.push(split);
    split = null;
  };
  const flush = () => {
    flushSplit();
    if (!rec || skip) {
      rec = null;
      return;
    }
    if (!rec.date && !rec.amount && !rec.payee) {
      rec = null;
      return;
    }
    if (!rec.date) throw new ImportParseError("QIF record is missing a date (D)");
    if (!rec.amount.trim()) {
      rec = null;
      return;
    }
    const amountCents = dollarsToCents(rec.amount);
    if (amountCents == null) throw new ImportParseError(`unrecognized amount '${rec.amount}'`);
    const splits: ParsedSplit[] = [];
    for (const s of rec.splits) {
      const cents = s.amount.trim() ? dollarsToCents(s.amount) : null;
      splits.push({
        category: s.category.trim(),
        memo: s.memo.trim(),
        amountCents: cents ?? 0,
      });
    }
    out.push({
      date: parseStatementDate(rec.date),
      description: rec.payee.trim() || rec.memo.trim() || "(no description)",
      amountCents,
      fitid: "",
      memo: rec.memo.trim(),
      num: rec.num.trim(),
      category: rec.category.trim() || null,
      splits,
    });
    rec = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, "");
    if (!line.trim()) continue;
    if (line.startsWith("!")) {
      flush();
      const type = /^!Type:\s*(.+)$/i.exec(line);
      if (type) {
        skip = NON_TXN_TYPES.test(type[1].trim());
        inTxn = !skip;
      } else if (/^!Account/i.test(line) || /^!Option/i.test(line)) {
        skip = true;
        inTxn = false;
      }
      continue;
    }
    if (!inTxn || skip) continue;
    if (line.startsWith("^")) {
      flush();
      continue;
    }
    if (!rec) {
      rec = { date: "", amount: "", payee: "", memo: "", num: "", category: "", splits: [] };
    }
    const code = line[0];
    const value = line.slice(1);
    if (code === "S") {
      flushSplit();
      split = { category: value, memo: "", amount: "" };
      continue;
    }
    if (code === "E" && split) {
      split.memo = value;
      continue;
    }
    if (code === "$" && split) {
      split.amount = value;
      continue;
    }
    if (code === "D") rec.date = value.trim();
    else if (code === "T" || code === "U") rec.amount = value.trim();
    else if (code === "P") rec.payee = value.trim();
    else if (code === "M") rec.memo = value.trim();
    else if (code === "N") rec.num = value.trim();
    else if (code === "L") rec.category = value.trim();
  }
  flush();
  return out;
}

export function parseStatement(content: string, format: StatementFormat): ParsedRow[] {
  if (format === "qif") return parseQif(content);
  if (format === "ofx") return parseOfx(content);
  return parseCsv(content);
}

export function importIdFor(
  accountId: string,
  row: Pick<ParsedRow, "date" | "amountCents" | "description" | "fitid" | "memo" | "num">,
  seen: Map<string, number>,
): string {
  if (row.fitid) {
    return "fitid-" + row.fitid.replace(/\W/g, "");
  }
  const key = `${row.date}|${row.amountCents}|${row.description}|${row.memo}|${row.num}`;
  const n = (seen.get(key) ?? 0) + 1;
  seen.set(key, n);
  return createHash("sha1").update(`${accountId}|${key}|${n}`).digest("hex").slice(0, 16);
}

export type AccountRef = {
  id: string;
  name: string;
  fullName: string;
  placeholder: boolean;
};

/** Match a QIF category or [Account] transfer onto an existing account. Never creates one. */
export function matchAccount(accounts: AccountRef[], raw: string | null | undefined): AccountRef | null {
  if (!raw) return null;
  let name = raw.trim();
  if (!name) return null;
  const bracket = /^\[([^\]]+)\](?:\/(.*))?$/.exec(name);
  if (bracket) name = bracket[1].trim();
  const lower = name.toLowerCase();
  const byFull = accounts.find((a) => a.fullName.toLowerCase() === lower);
  if (byFull && !byFull.placeholder) return byFull;
  const byName = accounts.filter((a) => a.name.toLowerCase() === lower && !a.placeholder);
  if (byName.length === 1) return byName[0];
  const byTail = accounts.filter(
    (a) => !a.placeholder && (a.fullName.toLowerCase() === lower || a.fullName.toLowerCase().endsWith(":" + lower)),
  );
  if (byTail.length === 1) return byTail[0];
  return null;
}

export const IMBALANCE_NAME = "Imbalance-USD";

export type CategoryPosting = {
  label: string;
  accountId: string | null;
  valueCents: number;
  memo: string;
  uncategorized: boolean;
};

/**
 * Category side of one QIF row. Amounts are the signed cents to post on the
 * category account (they should sum to the opposite of the bank amount).
 * Unmatched names stay uncategorized (Imbalance-USD) and are not created.
 */
export function qifCategoryPostings(row: ParsedRow, accounts: AccountRef[]): CategoryPosting[] {
  const bank = row.amountCents;
  let portions: { label: string; memo: string; cents: number }[];
  if (row.splits.length) {
    const sum = row.splits.reduce((s, x) => s + x.amountCents, 0);
    let factor = -1;
    if (sum !== 0 && Math.abs(sum - bank) <= row.splits.length) factor = -1;
    else if (sum !== 0 && Math.abs(sum + bank) <= row.splits.length) factor = 1;
    else if (sum !== 0 && Math.abs(Math.abs(sum) - Math.abs(bank)) <= row.splits.length) {
      factor = bank === 0 ? -1 : -Math.sign(bank) * Math.sign(sum);
    } else {
      const label = row.splits.map((s) => s.category).filter(Boolean).join("; ") || row.category || "";
      portions = [{ label, memo: row.memo, cents: -bank }];
      return portions.map((p) => toPosting(p, accounts));
    }
    portions = row.splits.map((s) => ({
      label: s.category,
      memo: s.memo,
      cents: s.amountCents * factor,
    }));
    const posted = portions.reduce((s, p) => s + p.cents, 0);
    const drift = -bank - posted;
    if (drift !== 0 && portions.length) portions[portions.length - 1].cents += drift;
  } else {
    portions = [{ label: row.category || "", memo: row.memo, cents: -bank }];
  }
  return portions.map((p) => toPosting(p, accounts));
}

function toPosting(
  p: { label: string; memo: string; cents: number },
  accounts: AccountRef[],
): CategoryPosting {
  const matched = matchAccount(accounts, p.label);
  return {
    label: p.label,
    accountId: matched?.id ?? null,
    valueCents: p.cents,
    memo: p.memo,
    uncategorized: !matched,
  };
}
