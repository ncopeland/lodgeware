"use client";

import { useCallback, useEffect, useState } from "react";

type Acct = {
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
};

type Summary = {
  assets: string;
  liabilities: string;
  net_worth: string;
  accounts: { id: string; full_name: string; type: string; balance: string }[];
};

const TYPES = ["BANK", "CASH", "ASSET", "CREDIT", "LIABILITY", "INCOME", "EXPENSE", "EQUITY", "RECEIVABLE", "PAYABLE", "STOCK", "MUTUAL"];

async function api(path: string, opts?: { method?: string; body?: unknown }) {
  const res = await fetch(`/api/portal/ledger${path}`, {
    method: opts?.method || "GET",
    headers: opts?.body ? { "Content-Type": "application/json" } : undefined,
    body: opts?.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

function moneyClass(v: string) {
  return v.startsWith("-") ? "lemur-neg" : "";
}

export function LemurLedger() {
  const [hash, setHash] = useState("#/");
  const [error, setError] = useState("");

  useEffect(() => {
    const read = () => setHash(window.location.hash || "#/");
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const raw = hash.replace(/^#/, "") || "/";
  const [path, query = ""] = raw.split("?");
  const q = new URLSearchParams(query);
  const parts = path.split("/").filter(Boolean);

  return (
    <div className="lemur">
      <h1>Lemur Ledger</h1>
      <p className="muted tiny">
        This lodge&apos;s books only. A new book starts at zero with Assets, Liabilities, Income,
        Expenses, Equity, and Opening Balances. No bank account is created for you. Dues stay a
        separate page.
      </p>
      <nav className="lemur-nav" aria-label="Lemur Ledger">
        <a href="#/">Dashboard</a>
        <a href="#/accounts">Accounts</a>
        <a href="#/tx/new">New</a>
        <a href="#/search">Search</a>
        <a href="#/import">Import</a>
      </nav>
      {error ? <p className="flash">{error}</p> : null}
      {parts.length === 0 ? <Dashboard onError={setError} /> : null}
      {parts[0] === "accounts" ? <Accounts onError={setError} /> : null}
      {parts[0] === "account" && parts[1] ? <Register id={decodeURIComponent(parts[1])} onError={setError} /> : null}
      {parts[0] === "tx" ? (
        <TxForm id={parts[1] === "new" ? "" : decodeURIComponent(parts[1] || "")} account={q.get("account") || ""} onError={setError} />
      ) : null}
      {parts[0] === "search" ? <Search q={q} onError={setError} /> : null}
      {parts[0] === "import" ? <ImportPage onError={setError} /> : null}
    </div>
  );
}

function Dashboard({ onError }: { onError: (s: string) => void }) {
  const [sum, setSum] = useState<Summary | null>(null);
  const [spend, setSpend] = useState<{ total: string; income: string; net: string; categories: { name: string; amount: string }[] } | null>(null);
  useEffect(() => {
    Promise.all([api("/summary"), api("/reports/spending")])
      .then(([s, r]) => {
        setSum(s);
        setSpend(r);
      })
      .catch((e) => onError(e.message));
  }, [onError]);
  if (!sum) return <p className="muted">Loading…</p>;
  return (
    <>
      <div className="lemur-stats">
        <p>Assets <strong>{sum.assets}</strong></p>
        <p>Liabilities <strong>{sum.liabilities}</strong></p>
        <p>Net worth <strong className={moneyClass(sum.net_worth)}>{sum.net_worth}</strong></p>
      </div>
      <h2>Spending this month</h2>
      {spend ? (
        <>
          <p className="tiny muted">Spent {spend.total} · income {spend.income} · net {spend.net}</p>
          <ul className="lemur-list">
            {spend.categories.map((c) => (
              <li key={c.name}>
                <span>{c.name}</span>
                <span>{c.amount}</span>
              </li>
            ))}
            {spend.categories.length === 0 ? <li>No expenses in this month.</li> : null}
          </ul>
        </>
      ) : null}
      <h2>Balances</h2>
      <ul className="lemur-list">
        {sum.accounts.map((a) => (
          <li key={a.id}>
            <a href={`#/account/${a.id}`}>{a.full_name}</a>
            <span className={moneyClass(a.balance)}>{a.balance}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

function Accounts({ onError }: { onError: (s: string) => void }) {
  const [rows, setRows] = useState<Acct[] | null>(null);
  const load = useCallback(() => {
    api("/accounts?flat=1").then(setRows).catch((e) => onError(e.message));
  }, [onError]);
  useEffect(() => { load(); }, [load]);
  if (!rows) return <p className="muted">Loading…</p>;
  return (
    <>
      <p><a href="#/account/new">New account</a></p>
      <ul className="lemur-list">
        {rows.map((a) => (
          <li key={a.id} style={{ paddingLeft: `${a.full_name.split(":").length * 0.6}rem` }}>
            <a href={`#/account/${a.id}`}>{a.placeholder ? a.name : a.full_name}</a>
            <span className="tiny muted">{a.type}{a.placeholder ? " · placeholder" : ""}</span>
            <span className={moneyClass(a.balance)}>{a.balance}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

function AccountForm({ id, onError }: { id?: string; onError: (s: string) => void }) {
  const [acct, setAcct] = useState<Acct | null>(null);
  const [parents, setParents] = useState<Acct[]>([]);
  useEffect(() => {
    api("/accounts?flat=1").then(setParents).catch((e) => onError(e.message));
    if (id) api(`/accounts/${id}`).then(setAcct).catch((e) => onError(e.message));
  }, [id, onError]);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const body = {
      name: String(fd.get("name") || ""),
      type: String(fd.get("type") || ""),
      parent: String(fd.get("parent") || "root"),
      description: String(fd.get("description") || ""),
      code: String(fd.get("code") || ""),
      placeholder: fd.get("placeholder") === "on",
    };
    try {
      const saved = id
        ? await api(`/accounts/${id}`, { method: "PATCH", body })
        : await api("/accounts", { method: "POST", body });
      window.location.hash = `#/account/${saved.id}`;
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save");
    }
  }
  if (id && !acct) return <p className="muted">Loading…</p>;
  return (
    <form className="stack card" onSubmit={onSubmit}>
      <h2>{id ? "Edit account" : "New account"}</h2>
      <label>Name<input name="name" required maxLength={200} defaultValue={acct?.name || ""} /></label>
      <label>
        Type
        <select name="type" defaultValue={acct?.type || "EXPENSE"}>
          {TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
      </label>
      <label>
        Parent
        <select name="parent" defaultValue={acct?.parent || "root"}>
          <option value="root">Top level</option>
          {parents.filter((p) => p.id !== id).map((p) => (
            <option key={p.id} value={p.id}>{p.full_name}</option>
          ))}
        </select>
      </label>
      <label>Description<input name="description" defaultValue={acct?.description || ""} /></label>
      <label>Code<input name="code" defaultValue={acct?.code || ""} /></label>
      <label className="check-row">
        <input type="checkbox" name="placeholder" defaultChecked={acct?.placeholder || false} /> Placeholder (no transactions)
      </label>
      <button type="submit">Save account</button>
    </form>
  );
}

function Register({ id, onError }: { id: string; onError: (s: string) => void }) {
  const [data, setData] = useState<{ account: Acct & { balance: string }; rows: { id: string; date: string; description: string; transfer: string; amount: string; balance: string }[] } | null>(null);
  useEffect(() => {
    if (id === "new") return;
    api(`/accounts/${id}/register`).then(setData).catch((e) => onError(e.message));
  }, [id, onError]);
  if (id === "new") return <AccountForm onError={onError} />;
  if (!data) return <p className="muted">Loading…</p>;
  return (
    <>
      <h2>{data.account.full_name}</h2>
      <p>{data.account.type} · {data.account.balance}</p>
      <p>
        <a href={`#/tx/new?account=${id}`}>Add transaction</a>
      </p>
      <AccountEditor id={id} onError={onError} />
      <ul className="lemur-list">
        {data.rows.map((r) => (
          <li key={r.id}>
            <a href={`#/tx/${r.id}?account=${id}`}>
              <span>{r.date} {r.description}</span>
              <span className="tiny muted">{r.transfer}</span>
            </a>
            <span className={moneyClass(r.amount)}>{r.amount}</span>
          </li>
        ))}
        {data.rows.length === 0 ? <li>No transactions.</li> : null}
      </ul>
    </>
  );
}

function AccountEditor({ id, onError }: { id: string; onError: (s: string) => void }) {
  return (
    <details>
      <summary>Edit or delete this account</summary>
      <AccountForm id={id} onError={onError} />
      <button
        type="button"
        className="danger"
        onClick={async () => {
          if (!window.confirm("Delete this empty account?")) return;
          try {
            await api(`/accounts/${id}`, { method: "DELETE" });
            window.location.hash = "#/accounts";
          } catch (e) {
            onError(e instanceof Error ? e.message : "Could not delete");
          }
        }}
      >
        Delete empty account
      </button>
    </details>
  );
}

function TxForm({ id, account, onError }: { id: string; account: string; onError: (s: string) => void }) {
  const [accounts, setAccounts] = useState<Acct[]>([]);
  const [tx, setTx] = useState<{ date: string; description: string; num: string; notes: string; splits: { account: string; value: string; memo: string }[] } | null>(id ? null : {
    date: new Date().toISOString().slice(0, 10),
    description: "",
    num: "",
    notes: "",
    splits: [],
  });
  const [lines, setLines] = useState<{ account: string; cents: string; memo: string }[]>([{ account: "", cents: "", memo: "" }]);
  const [main, setMain] = useState(account);
  const [flow, setFlow] = useState<"out" | "in">("out");

  useEffect(() => {
    api("/accounts?flat=1").then((rows: Acct[]) => {
      setAccounts(rows);
      const usable = rows.filter((a) => !a.placeholder);
      if (!account) setMain((usable.find((a) => a.type === "BANK") || usable[0] || { id: "" }).id);
    }).catch((e) => onError(e.message));
  }, [account, onError]);

  useEffect(() => {
    if (!id) return;
    api(`/transactions/${id}`).then((t) => {
      setTx({ date: t.date, description: t.description, num: t.num, notes: t.notes, splits: t.splits });
      const mainId = t.splits[0]?.account || "";
      setMain(mainId);
      const mainCents = t.splits.filter((s: { account: string; value: string }) => s.account === mainId).reduce((n: number, s: { value: string }) => n + Math.round(Number(s.value) * 100), 0);
      setFlow(mainCents > 0 ? "in" : "out");
      const sgn = mainCents > 0 ? -1 : 1;
      const rest = t.splits.filter((s: { account: string }) => s.account !== mainId).map((s: { account: string; value: string; memo: string }) => ({
        account: s.account,
        cents: (Math.round(Number(s.value) * 100) * sgn / 100).toFixed(2),
        memo: s.memo || "",
      }));
      setLines(rest.length ? rest : [{ account: "", cents: "", memo: "" }]);
    }).catch((e) => onError(e.message));
  }, [id, onError]);

  const usable = accounts.filter((a) => !a.placeholder);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const sgn = flow === "out" ? 1 : -1;
    const splits: { account: string; value: string; memo: string }[] = [];
    let sum = 0;
    for (const line of lines) {
      const cents = Math.round(Number(line.cents) * 100);
      if (!line.account || !cents) {
        onError("Choose an account and an amount for every line.");
        return;
      }
      splits.push({ account: line.account, value: ((cents * sgn) / 100).toFixed(2), memo: line.memo });
      sum += cents * sgn;
    }
    splits.unshift({ account: main, value: ((-sum) / 100).toFixed(2), memo: "" });
    const body = {
      date: String(fd.get("date") || ""),
      description: String(fd.get("description") || ""),
      num: String(fd.get("num") || ""),
      notes: String(fd.get("notes") || ""),
      splits,
    };
    try {
      if (id) await api(`/transactions/${id}`, { method: "PUT", body });
      else await api("/transactions", { method: "POST", body });
      window.location.hash = `#/account/${main}`;
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save");
    }
  }
  if (id && !tx) return <p className="muted">Loading…</p>;
  return (
    <form className="stack card" onSubmit={onSubmit}>
      <h2>{id ? "Edit transaction" : "New transaction"}</h2>
      <div className="lemur-seg">
        <label><input type="radio" checked={flow === "out"} onChange={() => setFlow("out")} /> Money out</label>
        <label><input type="radio" checked={flow === "in"} onChange={() => setFlow("in")} /> Money in</label>
      </div>
      <label>Date<input name="date" type="date" required defaultValue={tx?.date} /></label>
      <label>Description<input name="description" required maxLength={500} defaultValue={tx?.description} /></label>
      <label>
        {flow === "out" ? "Paid from" : "Deposited to"}
        <select value={main} onChange={(e) => setMain(e.target.value)}>
          {usable.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
        </select>
      </label>
      <p className="tiny muted">{flow === "out" ? "Spent on" : "Came from"}</p>
      {lines.map((line, i) => (
        <div className="lemur-line" key={i}>
          <select value={line.account} onChange={(e) => setLines((rows) => rows.map((r, j) => j === i ? { ...r, account: e.target.value } : r))}>
            <option value="">Choose account…</option>
            {usable.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
          </select>
          <input inputMode="decimal" placeholder="0.00" value={line.cents} onChange={(e) => setLines((rows) => rows.map((r, j) => j === i ? { ...r, cents: e.target.value } : r))} />
          <input placeholder="Memo" value={line.memo} onChange={(e) => setLines((rows) => rows.map((r, j) => j === i ? { ...r, memo: e.target.value } : r))} />
          <button type="button" disabled={lines.length < 2} onClick={() => setLines((rows) => rows.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      <button type="button" onClick={() => setLines((rows) => [...rows, { account: "", cents: "", memo: "" }])}>+ Split</button>
      <label>Number<input name="num" defaultValue={tx?.num} /></label>
      <label>Notes<textarea name="notes" rows={2} defaultValue={tx?.notes} /></label>
      <button type="submit">Save</button>
      {id ? (
        <button
          type="button"
          className="danger"
          onClick={async () => {
            if (!window.confirm("Delete this transaction?")) return;
            try {
              await api(`/transactions/${id}`, { method: "DELETE" });
              window.location.hash = account ? `#/account/${account}` : "#/";
            } catch (e) {
              onError(e instanceof Error ? e.message : "Could not delete");
            }
          }}
        >
          Delete transaction
        </button>
      ) : null}
    </form>
  );
}

function Search({ q, onError }: { q: URLSearchParams; onError: (s: string) => void }) {
  const [rows, setRows] = useState<{ id: string; date: string; description: string; total: string; splits: { account_name: string }[] }[] | null>(null);
  useEffect(() => {
    if (![q.get("q"), q.get("start"), q.get("end")].some(Boolean)) return;
    const p = new URLSearchParams();
    for (const k of ["q", "start", "end"]) if (q.get(k)) p.set(k, q.get(k)!);
    api(`/transactions?${p}`).then((r) => setRows(r.results)).catch((e) => onError(e.message));
  }, [q, onError]); // q is a fresh URLSearchParams each parent render; the query string is what matters
  return (
    <form
      className="stack card"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const p = new URLSearchParams();
        for (const k of ["q", "start", "end"]) {
          const v = String(fd.get(k) || "");
          if (v) p.set(k, v);
        }
        window.location.hash = `#/search?${p}`;
      }}
    >
      <h2>Search</h2>
      <input name="q" type="search" placeholder="Description, memo, account, or amount" defaultValue={q.get("q") || ""} />
      <div className="lemur-line">
        <label>From<input name="start" type="date" defaultValue={q.get("start") || ""} /></label>
        <label>To<input name="end" type="date" defaultValue={q.get("end") || ""} /></label>
      </div>
      <button type="submit">Search</button>
      {rows ? (
        <ul className="lemur-list">
          {rows.map((t) => (
            <li key={t.id}>
              <a href={`#/tx/${t.id}`}>{t.date} {t.description}</a>
              <span>{t.total}</span>
            </li>
          ))}
          {rows.length === 0 ? <li>Nothing found.</li> : null}
        </ul>
      ) : null}
    </form>
  );
}

function ImportPage({ onError }: { onError: (s: string) => void }) {
  const [accounts, setAccounts] = useState<Acct[]>([]);
  const [preview, setPreview] = useState<{ dry_run: boolean; parsed: number; created: number; duplicates: number; rows: { date: string; description: string; amount: string; duplicate: boolean; suggested_account: string }[] } | null>(null);
  useEffect(() => {
    api("/accounts?flat=1").then(setAccounts).catch((e) => onError(e.message));
  }, [onError]);
  const usable = accounts.filter((a) => !a.placeholder);
  async function run(dry: boolean, form: HTMLFormElement) {
    const fd = new FormData(form);
    const file = fd.get("file");
    let content = String(fd.get("content") || "");
    let filename = "";
    if (file instanceof File && file.size) {
      content = await file.text();
      filename = file.name;
    }
    if (!content.trim()) {
      onError("Choose a file or paste CSV, OFX, or QIF text.");
      return;
    }
    const lower = filename.toLowerCase();
    const format = lower.endsWith(".qif") || /^\s*!Type:/m.test(content) ? "qif" : /<OFX>|OFXHEADER/i.test(content) || lower.endsWith(".ofx") || lower.endsWith(".qfx") ? "ofx" : "csv";
    const result = await api("/import", {
      method: "POST",
      body: {
        account: String(fd.get("account") || ""),
        format,
        filename,
        content,
        counter_out: String(fd.get("counter_out") || "") || null,
        counter_in: String(fd.get("counter_in") || "") || null,
        invert: fd.get("invert") === "on",
        dry_run: dry,
      },
    });
    setPreview(result);
  }
  return (
    <form
      className="stack card"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!window.confirm("Post these transactions into the book?")) return;
        try { await run(false, e.currentTarget); } catch (err) { onError(err instanceof Error ? err.message : "Import failed"); }
      }}
    >
      <h2>Import QIF, CSV, or OFX</h2>
      <label>
        Into account
        <select name="account" defaultValue={(usable.find((a) => a.type === "BANK") || usable[0])?.id}>
          {usable.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
        </select>
      </label>
      <label>
        File
        <input name="file" type="file" accept=".csv,.ofx,.qfx,.qif,text/csv,text/plain" />
      </label>
      <label>Or paste<textarea name="content" rows={5} placeholder="Date,Description,Amount" /></label>
      <label>
        Money out goes to
        <select name="counter_out" defaultValue="">
          <option value="">Imbalance-USD (categorize later)</option>
          {usable.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
        </select>
      </label>
      <label>
        Money in comes from
        <select name="counter_in" defaultValue="">
          <option value="">Imbalance-USD (categorize later)</option>
          {usable.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
        </select>
      </label>
      <label className="check-row">
        <input type="checkbox" name="invert" /> Flip signs (if purchases show as positive)
      </label>
      <p className="tiny muted">QIF categories match an existing account by name. Anything else is previewed as Imbalance-USD. Preview does not post.</p>
      <div className="lemur-seg">
        <button
          type="button"
          onClick={(e) => {
            const form = (e.target as HTMLButtonElement).form;
            if (!form) return;
            run(true, form).catch((err) => onError(err instanceof Error ? err.message : "Preview failed"));
          }}
        >
          Preview
        </button>
        <button type="submit">Import</button>
      </div>
      {preview ? (
        <>
          <p>{preview.dry_run ? "Preview" : "Imported"}: {preview.parsed} parsed, {preview.dry_run ? preview.rows.filter((r) => !r.duplicate).length : preview.created} new, {preview.duplicates} duplicates.</p>
          <ul className="lemur-list">
            {preview.rows.map((r, i) => (
              <li key={i}>
                <span>{r.date} {r.description}{r.duplicate ? " (duplicate)" : ""} <span className="tiny muted">{r.suggested_account}</span></span>
                <span className={moneyClass(r.amount)}>{r.amount}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </form>
  );
}
