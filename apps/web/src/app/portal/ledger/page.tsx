import { notFound } from "next/navigation";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { canUseLedger } from "@/lib/roles";
import { requireModule } from "@/lib/modules";
import { LemurLedger } from "@/components/LemurLedger";

export const dynamic = "force-dynamic";

export default async function LedgerPage() {
  await requireModule("ledger");
  const officer = await getOfficerOrNull();
  if (!officer || !canUseLedger(officer.role)) notFound();
  return <LemurLedger />;
}
