import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { canManageDues } from "@/lib/roles";
import { requireModule } from "@/lib/modules";
import { getPublicCopy } from "@/lib/public-copy";
import {
  createDuesYear,
  generateDuesCharges,
  recordDuesPayment,
  recordGlRemittance,
} from "@/lib/actions";
import { payNowStatus, remainingCents } from "@/lib/dues-ledger";
import { PayNowButton } from "@/components/PayNowButton";
import { ConfirmButton } from "@/components/ConfirmButton";
import { PortalFlash } from "@/components/PortalFlash";
import {
  markLedgerEntryInError,
  recordDuesRefund,
  restoreDuesCharge,
  undoLedgerCorrection,
  voidDuesCharge,
} from "@/lib/records-actions";
import {
  VOID_REASON_MAX,
  duesTotals,
  flashFrom,
  formatDay,
  isVoidCharge,
  netPaidCents,
} from "@/lib/record-rules";

function dollars(cents: number) {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
}

export default async function DuesPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModule('dues');
  const flash = flashFrom((await searchParams) || {});
  const session = await getSession();
  const lodge = await getLodge();
  const canEdit = canManageDues(session?.user?.role);
  const payStatus = await payNowStatus();
  const myEmail = (session?.user?.email || "").toLowerCase();
  const years = await prisma.duesYear.findMany({
    where: { lodgeId: lodge.id },
    orderBy: { year: "desc" },
  });
  const charges = await prisma.duesCharge.findMany({
    where: { lodgeId: lodge.id },
    include: { member: true, year: true, payments: { orderBy: { paidAt: "asc" } } },
    orderBy: [{ year: { year: "desc" } }, { member: { name: "asc" } }],
  });
  const remits = await prisma.glRemittance.findMany({
    where: { lodgeId: lodge.id },
    orderBy: { createdAt: "desc" },
  });

  // Void charges are kept for the record but excluded from every total.
  const active = charges.filter((c) => !isVoidCharge(c));
  const voided = charges.filter((c) => isVoidCharge(c));
  const totals = duesTotals(charges);
  const flashFor = (anchor: string) =>
    flash.at === anchor && (flash.ok || flash.err) ? (
      <PortalFlash kind={flash.err ? "err" : "ok"}>{flash.err || flash.ok}</PortalFlash>
    ) : null;
  const anchored = charges.some((c) => flash.at === `c-${c.id}`) || flash.at === "voided";
  const topFlash = (flash.ok || flash.err) && !anchored;

  return (
    <>
      <h1>Dues</h1>
      <p className="muted">
        Lodge-owned ledger. Brothers pay the lodge; Treasurer remits Grand Lodge
        per-capita / assessments separately. Grand View is not the SoT here.
      </p>
      {payStatus === "unconfigured" ? (
        <article className="card" style={{ marginTop: "1rem" }}>
          <p style={{ margin: 0 }}>
            Online card payment is turned on, but this lodge has not added its
            own Stripe keys. Set <code>STRIPE_SECRET_KEY</code>,{" "}
            <code>STRIPE_PUBLISHABLE_KEY</code>, and{" "}
            <code>STRIPE_WEBHOOK_SECRET</code> in the instance .env (or the
            env names in the tenant payments config) and restart. LodgeWare
            does not use a shared Stripe account. Officers can still record
            cash or check payments below. See docs/self-hosting.md.
          </p>
        </article>
      ) : null}
      {topFlash ? <PortalFlash kind={flash.err ? "err" : "ok"}>{flash.err || flash.ok}</PortalFlash> : null}
      <div className="grid-2" style={{ marginTop: "1rem" }}>
        <article className="card">
          <h3>Collected (all years)</h3>
          <p style={{ fontSize: "1.6rem", margin: 0 }}>{dollars(totals.collectedCents)}</p>
        </article>
        <article className="card">
          <h3>Outstanding</h3>
          <p style={{ fontSize: "1.6rem", margin: 0 }}>{dollars(totals.outstandingCents)}</p>
          <p className="tiny muted" style={{ margin: 0 }}>
            {totals.openCount} open / partial charge{totals.openCount === 1 ? "" : "s"}
            {totals.voidCount ? ` · ${totals.voidCount} void (not counted)` : ""}
          </p>
        </article>
      </div>

      {canEdit && (
        <>
          <form className="stack card" action={createDuesYear} style={{ marginTop: "1rem" }}>
            <h3 style={{ margin: 0 }}>Dues year</h3>
            <label>
              Year
              <input name="year" type="number" defaultValue={new Date().getFullYear()} required />
            </label>
            <label>
              Lodge dues amount ($)
              <input name="amount" type="number" step="0.01" required placeholder="75.00" />
            </label>
            <label>
              GL per-capita portion ($)
              <input name="glPerCapita" type="number" step="0.01" defaultValue="0" />
            </label>
            <button type="submit">Save year</button>
          </form>

          {years[0] && (
            <form className="stack card" action={generateDuesCharges} style={{ marginTop: "1rem" }}>
              <h3 style={{ margin: 0 }}>Generate charges</h3>
              <p className="tiny muted">
                Creates an open charge for every active roster member for the selected year.
              </p>
              <label>
                Year
                <select name="year" defaultValue={years[0].year}>
                  {years.map((y) => (
                    <option key={y.id} value={y.year}>
                      {y.year} — {dollars(y.amountCents)}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit">Generate / refresh charges</button>
            </form>
          )}
        </>
      )}

      <h2 style={{ marginTop: "1.5rem" }}>Charges</h2>
      <div className="table-wrap"><table className="table">
        <thead>
          <tr>
            <th>Year</th>
            <th>Member</th>
            <th>Amount</th>
            <th>Paid</th>
            <th>Status</th>
            {canEdit && <th>Record payment</th>}
            {canEdit && <th>Void / refund</th>}
            {payStatus === "ready" && <th>Pay Now</th>}
          </tr>
        </thead>
        <tbody>
          {active.map((c) => {
            const paid = netPaidCents(c.payments);
            return (
              <tr key={c.id} id={`c-${c.id}`}>
                <td>{c.year.year}</td>
                <td>{c.member.name}</td>
                <td>{dollars(c.amountCents)}</td>
                <td>{dollars(paid)}</td>
                <td>
                  <span className="badge">{c.status}</span>
                </td>
                {canEdit && (
                  <td>
                    {c.status !== "paid" && c.status !== "waived" && (
                      <form action={recordDuesPayment} className="stack" style={{ gap: "0.35rem" }}>
                        <input type="hidden" name="chargeId" value={c.id} />
                        <input
                          name="amount"
                          type="number"
                          step="0.01"
                          required
                          placeholder="Amount"
                          style={{ maxWidth: "6rem" }}
                        />
                        <select name="method" defaultValue="check">
                          <option value="cash">Cash</option>
                          <option value="check">Check</option>
                          <option value="card">Card</option>
                          <option value="online">Online</option>
                          <option value="other">Other</option>
                        </select>
                        <input name="reference" placeholder="Check # / ref" />
                        <button type="submit">Pay</button>
                      </form>
                    )}
                  </td>
                )}
                {canEdit && (
                  <td>
                    {flashFor(`c-${c.id}`)}
                    {paid > 0 ? null : (
                      <details className="edit-details">
                        <summary>Void…</summary>
                        <form action={voidDuesCharge} className="stack" style={{ gap: "0.35rem" }}>
                          <input type="hidden" name="id" value={c.id} />
                          <label>
                            Reason (required)
                            <textarea name="reason" rows={2} required minLength={3} maxLength={VOID_REASON_MAX} placeholder="e.g. Charged in error; brother demitted in January" />
                          </label>
                          <ConfirmButton message={`Void the ${c.year.year} dues charge for ${c.member.name} (${dollars(c.amountCents)})? It stays on record but no longer counts toward balances.`}>
                            Void charge
                          </ConfirmButton>
                        </form>
                      </details>
                    )}
                    {c.payments.length ? (
                      <details className="edit-details ledger">
                        <summary>Refund or correct…</summary>
                        <p className="tiny muted" style={{ margin: "0.35rem 0" }}>
                          Ledger entries only. Recording a refund doesn&rsquo;t send money; pay it back outside LodgeWare.
                        </p>
                        <ul className="ledger-list">
                          {c.payments.map((e) => {
                            const refund = e.kind === "refund";
                            const amt = `${refund ? "−" : ""}${dollars(Math.abs(e.amountCents))}`;
                            return (
                              <li key={e.id} id={`e-${e.id}`} className={e.voidedAt ? "ledger-error" : undefined}>
                                <div>
                                  <strong>{refund ? "Refund" : "Payment"}</strong>{" "}
                                  {e.voidedAt ? <s>{amt}</s> : amt} · {formatDay(e.paidAt)} · {e.method}
                                  {e.reference ? ` · ${e.reference}` : ""}
                                  {e.recordedBy ? <span className="tiny muted"> · by {e.recordedBy}</span> : null}
                                </div>
                                {e.reason ? <div className="tiny wrap-anywhere">Reason: {e.reason}</div> : null}
                                {e.voidedAt ? (
                                  <div className="tiny wrap-anywhere">
                                    Entered in error ({formatDay(e.voidedAt)}{e.voidedBy ? `, ${e.voidedBy}` : ""}): {e.voidReason}
                                    <form action={undoLedgerCorrection} style={{ display: "inline" }}>
                                      <input type="hidden" name="chargeId" value={c.id} />
                                      <input type="hidden" name="entryId" value={e.id} />{" "}
                                      <ConfirmButton className="link-button" message={`Undo the correction? The ${amt} ${refund ? "refund" : "payment"} will count again.`}>
                                        Undo
                                      </ConfirmButton>
                                    </form>
                                  </div>
                                ) : (
                                  <details className="edit-details">
                                    <summary className="tiny">Entered in error…</summary>
                                    <form action={markLedgerEntryInError} className="stack" style={{ gap: "0.35rem" }}>
                                      <input type="hidden" name="chargeId" value={c.id} />
                                      <input type="hidden" name="entryId" value={e.id} />
                                      <label>
                                        Reason (required)
                                        <textarea name="reason" rows={2} required minLength={3} maxLength={VOID_REASON_MAX} placeholder="e.g. Typed $100 instead of $10" />
                                      </label>
                                      <ConfirmButton message={`Mark this ${amt} ${refund ? "refund" : "payment"} as entered in error? It stays in the ledger, crossed out, and stops counting.`}>
                                        Mark as error
                                      </ConfirmButton>
                                    </form>
                                  </details>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                        {paid > 0 && !isVoidCharge(c) ? (
                          <form action={recordDuesRefund} className="stack" style={{ gap: "0.35rem" }}>
                            <input type="hidden" name="chargeId" value={c.id} />
                            <strong className="tiny">Record a refund (up to {dollars(paid)})</strong>
                            <label>
                              Amount ($)
                              <input name="amount" type="number" step="0.01" min="0.01" max={(paid / 100).toFixed(2)} required />
                            </label>
                            <label>
                              Paid back by
                              <select name="method" defaultValue="check">
                                <option value="cash">Cash</option>
                                <option value="check">Check</option>
                                <option value="card">Card (refunded outside LodgeWare)</option>
                                <option value="other">Other</option>
                              </select>
                            </label>
                            <input name="reference" placeholder="Check # / ref (optional)" maxLength={120} />
                            <label>
                              Reason (required)
                              <textarea name="reason" rows={2} required minLength={3} maxLength={VOID_REASON_MAX} placeholder="e.g. Paid twice; refunded one" />
                            </label>
                            <ConfirmButton message={`Record a refund to ${c.member.name}? This only updates the ledger; no money is sent.`}>
                              Record refund
                            </ConfirmButton>
                          </form>
                        ) : null}
                      </details>
                    ) : null}
                  </td>
                )}
                {payStatus === "ready" && (
                  <td>
                    {remainingCents(c) > 0 &&
                    (canEdit || (c.member.email || "").toLowerCase() === myEmail) ? (
                      <PayNowButton chargeId={c.id} />
                    ) : null}
                  </td>
                )}
              </tr>
            );
          })}
          {!active.length && (
            <tr>
              <td colSpan={6} className="muted">
                No charges yet — add roster members, create a dues year, then generate.
              </td>
            </tr>
          )}
        </tbody>
      </table></div>

      {voided.length || flash.at === "voided" ? (
        <section id="voided" style={{ marginTop: "1.5rem" }}>
          <h2>Voided charges</h2>
          <p className="muted tiny">
            Kept for the record. Void charges are not counted in the totals above
            and can&rsquo;t be paid. Every void and undo is in the change log.
          </p>
          {flashFor("voided")}
          <div className="table-wrap"><table className="table">
            <thead>
              <tr>
                <th>Year</th>
                <th>Member</th>
                <th>Amount</th>
                <th>Voided</th>
                <th>Reason</th>
                {canEdit && <th>Undo</th>}
              </tr>
            </thead>
            <tbody>
              {voided.map((c) => (
                <tr key={c.id} id={`c-${c.id}`}>
                  <td>{c.year.year}</td>
                  <td>{c.member.name}</td>
                  <td><s>{dollars(c.amountCents)}</s></td>
                  <td className="tiny">
                    {c.voidedAt ? formatDay(c.voidedAt) : "—"}
                    {c.voidedBy ? <><br />by {c.voidedBy}</> : null}
                  </td>
                  <td className="wrap-anywhere">{c.voidReason || "—"}</td>
                  {canEdit && (
                    <td>
                      {flashFor(`c-${c.id}`)}
                      <form action={restoreDuesCharge}>
                        <input type="hidden" name="id" value={c.id} />
                        <ConfirmButton className="btn btn-secondary" message={`Undo the void? The ${c.year.year} charge for ${c.member.name} will count toward balances again.`}>
                          Undo void
                        </ConfirmButton>
                      </form>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>
      ) : null}

      <h2 style={{ marginTop: "1.5rem" }}>Grand Lodge remittances</h2>
      <p className="muted tiny">
        {getPublicCopy().remittanceHelp ?? "Track what the lodge remitted to the Grand Lodge (per-capita, etc.). This is the lodge-to-GL interface ledger — not member dues collection."}
      </p>
      {canEdit && (
        <form className="stack card" action={recordGlRemittance} style={{ margin: "1rem 0" }}>
          <label>
            Label
            <input name="label" required placeholder="2026 per-capita remittance" />
          </label>
          <label>
            Year
            <input name="year" type="number" defaultValue={new Date().getFullYear()} />
          </label>
          <label>
            Amount ($)
            <input name="amount" type="number" step="0.01" required />
          </label>
          <label>
            Paid date
            <input name="paidAt" type="date" />
          </label>
          <label>
            Reference
            <input name="reference" placeholder="Check # / GL receipt" />
          </label>
          <button type="submit">Record remittance</button>
        </form>
      )}
      <div className="table-wrap"><table className="table">
        <thead>
          <tr>
            <th>Label</th>
            <th>Year</th>
            <th>Amount</th>
            <th>Paid</th>
            <th>Ref</th>
          </tr>
        </thead>
        <tbody>
          {remits.map((r) => (
            <tr key={r.id}>
              <td>{r.label}</td>
              <td>{r.year ?? "—"}</td>
              <td>{dollars(r.amountCents)}</td>
              <td>{r.paidAt ? r.paidAt.toLocaleDateString() : "—"}</td>
              <td>{r.reference}</td>
            </tr>
          ))}
          {!remits.length && (
            <tr>
              <td colSpan={5} className="muted">
                No remittances recorded.
              </td>
            </tr>
          )}
        </tbody>
      </table></div>
    </>
  );
}
