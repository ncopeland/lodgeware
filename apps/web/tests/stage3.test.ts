import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RecordError,
  chargeVoidBlocker,
  customPageSlug,
  duesTotals,
  isVoidCharge,
  movePage,
  statusFromPayments,
  voidReason,
} from "../src/lib/record-rules.ts";

test("void reason is required and trimmed", () => {
  assert.throws(() => voidReason(""), RecordError);
  assert.throws(() => voidReason("  a "), RecordError);
  assert.equal(voidReason("  Charged   in error \n"), "Charged in error");
  assert.throws(() => voidReason("x".repeat(501)), RecordError);
});

test("void blocker: already void, or payments recorded", () => {
  assert.equal(chargeVoidBlocker({ status: "open", paidCents: 0 }), null);
  assert.match(chargeVoidBlocker({ status: "void", paidCents: 0 })!, /already void/);
  assert.match(chargeVoidBlocker({ status: "open", voidedAt: new Date(), paidCents: 0 })!, /already void/);
  assert.match(chargeVoidBlocker({ status: "partial", paidCents: 500 })!, /payments recorded/);
});

test("isVoidCharge and statusFromPayments", () => {
  assert.equal(isVoidCharge({ status: "void" }), true);
  assert.equal(isVoidCharge({ status: "open", voidedAt: null }), false);
  assert.equal(statusFromPayments(7500, 0), "open");
  assert.equal(statusFromPayments(7500, 100), "partial");
  assert.equal(statusFromPayments(7500, 7500), "paid");
});

test("void charges are excluded from balances", () => {
  const t = duesTotals([
    { status: "open", amountCents: 7500, payments: [] },
    { status: "partial", amountCents: 7500, payments: [{ amountCents: 2500 }] },
    { status: "paid", amountCents: 7500, payments: [{ amountCents: 7500 }] },
    { status: "void", voidedAt: new Date(), amountCents: 7500, payments: [] },
    { status: "waived", amountCents: 7500, payments: [] },
  ]);
  assert.equal(t.outstandingCents, 7500 + 5000);
  assert.equal(t.collectedCents, 2500 + 7500);
  assert.equal(t.openCount, 2);
  assert.equal(t.voidCount, 1);
});

test("custom page slugs", () => {
  assert.equal(customPageSlug("", "Hall Rental & Events"), "hall-rental-and-events");
  assert.equal(customPageSlug("  Scholarship 2027 ", "x"), "scholarship-2027");
  assert.equal(customPageSlug("", "Café Nights"), "cafe-nights");
  assert.throws(() => customPageSlug("", "!"), RecordError);
  assert.throws(() => customPageSlug("history", "x"), RecordError);
  assert.throws(() => customPageSlug("Portal", "x"), RecordError);
  assert.equal(customPageSlug("", "a".repeat(80)).length, 60);
});

test("movePage swaps neighbours and clamps at the ends", () => {
  assert.deepEqual(movePage(["a", "b", "c"], "b", "up"), ["b", "a", "c"]);
  assert.deepEqual(movePage(["a", "b", "c"], "b", "down"), ["a", "c", "b"]);
  assert.deepEqual(movePage(["a", "b", "c"], "a", "up"), ["a", "b", "c"]);
  assert.deepEqual(movePage(["a", "b", "c"], "c", "down"), ["a", "b", "c"]);
  assert.throws(() => movePage(["a"], "z", "up"), RecordError);
});

import { REFUND_METHODS, ledgerToggleBlocker, netPaidCents, refundCents } from "../src/lib/record-rules.ts";

test("net paid: refunds subtract, entries in error don't count", () => {
  const d = new Date();
  assert.equal(netPaidCents([{ amountCents: 7500 }, { amountCents: -2500, kind: "refund" }]), 5000);
  assert.equal(netPaidCents([{ amountCents: 7500, voidedAt: d }, { amountCents: 1000 }]), 1000);
  const t = duesTotals([{ status: "paid", amountCents: 7500, payments: [{ amountCents: 7500 }, { amountCents: -7500, kind: "refund" }] }]);
  assert.equal(t.collectedCents, 0);
  assert.equal(t.outstandingCents, 7500);
});

test("refund amount is dollars, positive, and capped at net paid", () => {
  assert.equal(refundCents("25", 7500), 2500);
  assert.equal(refundCents("$75.00", 7500), 7500);
  assert.throws(() => refundCents("75.01", 7500), RecordError);
  assert.throws(() => refundCents("0", 7500), RecordError);
  assert.throws(() => refundCents("-5", 7500), RecordError);
  assert.throws(() => refundCents("abc", 7500), RecordError);
  assert.deepEqual([...REFUND_METHODS], ["cash", "check", "card", "other"]);
});

test("corrections can't push the ledger below zero", () => {
  const d = new Date();
  const L = [
    { id: "p1", amountCents: 7500 },
    { id: "r1", amountCents: -7500, kind: "refund" },
  ];
  assert.match(ledgerToggleBlocker(L, "p1", true)!, /refunds recorded/);
  assert.equal(ledgerToggleBlocker(L, "r1", true), null);
  const L2 = [{ id: "p1", amountCents: 7500, voidedAt: d }, { id: "r1", amountCents: -7500, kind: "refund", voidedAt: d }];
  assert.match(ledgerToggleBlocker(L2, "r1", false)!, /exceed/);
  assert.equal(ledgerToggleBlocker(L2, "p1", false), null);
  assert.match(ledgerToggleBlocker(L, "p1", false)!, /isn't marked/);
  assert.match(ledgerToggleBlocker(L, "zz", true)!, /no longer exists/);
});
