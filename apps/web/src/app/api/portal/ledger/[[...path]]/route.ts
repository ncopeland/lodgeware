import { NextResponse } from "next/server";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { getLodge, getModules } from "@/lib/tenant";
import { canUseLedger } from "@/lib/roles";
import { LedgerError } from "@/lib/ledger";
import * as ledger from "@/lib/ledger";

export const dynamic = "force-dynamic";

async function gate() {
  const officer = await getOfficerOrNull();
  if (!officer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const lodge = await getLodge();
  if (officer.lodgeId !== lodge.id || !canUseLedger(officer.role) || !getModules(lodge).ledger) {
    return NextResponse.json({ error: "Lemur Ledger is not available" }, { status: 404 });
  }
  return lodge.id;
}

function fail(e: unknown) {
  const status = e instanceof LedgerError ? e.status : 400;
  return NextResponse.json(
    { error: e instanceof Error ? e.message : "Request failed" },
    { status },
  );
}

async function readJson(req: Request) {
  return (await req.json().catch(() => null)) as Record<string, unknown> | null;
}

export async function GET(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  const lodgeId = await gate();
  if (lodgeId instanceof NextResponse) return lodgeId;
  const { path = [] } = await ctx.params;
  const url = new URL(req.url);
  try {
    if (path[0] === "accounts" && path.length === 1) {
      return NextResponse.json(await ledger.listAccounts(lodgeId, url.searchParams.get("flat") === "1"));
    }
    if (path[0] === "accounts" && path[2] === "register") {
      return NextResponse.json(
        await ledger.register(lodgeId, path[1], Number(url.searchParams.get("limit") || 500)),
      );
    }
    if (path[0] === "accounts" && path.length === 2) {
      return NextResponse.json(await ledger.getAccount(lodgeId, path[1]));
    }
    if (path[0] === "summary") return NextResponse.json(await ledger.summary(lodgeId));
    if (path[0] === "reports" && path[1] === "spending") {
      return NextResponse.json(
        await ledger.spendingReport(
          lodgeId,
          url.searchParams.get("start") || undefined,
          url.searchParams.get("end") || undefined,
        ),
      );
    }
    if (path[0] === "transactions" && path.length === 1) {
      return NextResponse.json(
        await ledger.searchTransactions(lodgeId, {
          q: url.searchParams.get("q") || "",
          account: url.searchParams.get("account") || undefined,
          start: url.searchParams.get("start") || undefined,
          end: url.searchParams.get("end") || undefined,
        }),
      );
    }
    if (path[0] === "transactions" && path[1]) {
      return NextResponse.json(await ledger.getTransaction(lodgeId, path[1]));
    }
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  const lodgeId = await gate();
  if (lodgeId instanceof NextResponse) return lodgeId;
  const { path = [] } = await ctx.params;
  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: "Expected JSON" }, { status: 400 });
  try {
    if (path[0] === "accounts" && path.length === 1) {
      return NextResponse.json(
        await ledger.createAccount(lodgeId, body as never),
        { status: 201 },
      );
    }
    if (path[0] === "transactions" && path.length === 1) {
      return NextResponse.json(await ledger.createTransaction(lodgeId, body as never), { status: 201 });
    }
    if (path[0] === "import") {
      return NextResponse.json(await ledger.importStatement(lodgeId, body as never));
    }
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (e) {
    return fail(e);
  }
}

export async function PATCH(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  const lodgeId = await gate();
  if (lodgeId instanceof NextResponse) return lodgeId;
  const { path = [] } = await ctx.params;
  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: "Expected JSON" }, { status: 400 });
  try {
    if (path[0] === "accounts" && path[1]) {
      return NextResponse.json(await ledger.updateAccount(lodgeId, path[1], body as never));
    }
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (e) {
    return fail(e);
  }
}

export async function PUT(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  const lodgeId = await gate();
  if (lodgeId instanceof NextResponse) return lodgeId;
  const { path = [] } = await ctx.params;
  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: "Expected JSON" }, { status: 400 });
  try {
    if (path[0] === "transactions" && path[1]) {
      return NextResponse.json(await ledger.updateTransaction(lodgeId, path[1], body as never));
    }
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  const lodgeId = await gate();
  if (lodgeId instanceof NextResponse) return lodgeId;
  const { path = [] } = await ctx.params;
  try {
    if (path[0] === "accounts" && path[1]) {
      return NextResponse.json(await ledger.deleteAccount(lodgeId, path[1]));
    }
    if (path[0] === "transactions" && path[1]) {
      return NextResponse.json(await ledger.deleteTransaction(lodgeId, path[1]));
    }
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (e) {
    return fail(e);
  }
}
