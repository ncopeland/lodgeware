import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  RecordError,
  canDeleteChatMessage,
  checkRecordFile,
  checkTerm,
  dateInputValue,
  flashFrom,
  flashUrl,
  formatDay,
  isPrincipalOffice,
  nextCurrentDocument,
  normalizeOfficeCode,
  oneOf,
  optionalEmail,
  optionalPhone,
  parseDateInput,
  requiredText,
  rosterDeleteBlocker,
  safeStoredName,
  sameDay,
  PIPELINE_STAGES,
} from "../src/lib/record-rules";

describe("officer seats", () => {
  it("protects the seven principal chairs", () => {
    for (const o of ["WM", "SW", "JW", "T", "S", "SD", "JD", "wm"]) assert.equal(isPrincipalOffice(o), true);
    for (const o of ["Chap", "SS", "JS", "Tyler", "Marshal"]) assert.equal(isPrincipalOffice(o), false);
  });
  it("validates seat codes", () => {
    assert.equal(normalizeOfficeCode(" Chap "), "Chap");
    assert.equal(normalizeOfficeCode("S.S"), "S.S");
    assert.throws(() => normalizeOfficeCode(""), RecordError);
    assert.throws(() => normalizeOfficeCode("1st"), RecordError);
    assert.throws(() => normalizeOfficeCode("ThisIsWayTooLong"), RecordError);
    assert.throws(() => normalizeOfficeCode("<b>"), RecordError);
  });
  it("checks term order", () => {
    const a = parseDateInput("2026-01-01", "x");
    const b = parseDateInput("2026-12-31", "x");
    assert.doesNotThrow(() => checkTerm(a, b));
    assert.doesNotThrow(() => checkTerm(a, null));
    assert.throws(() => checkTerm(b, a), RecordError);
  });
});

describe("dates", () => {
  it("parses date inputs at noon UTC and rejects bad dates", () => {
    assert.equal(parseDateInput("", "D"), null);
    assert.equal(parseDateInput("2026-02-28", "D")!.toISOString(), "2026-02-28T12:00:00.000Z");
    assert.throws(() => parseDateInput("2026-02-30", "D"), RecordError);
    assert.throws(() => parseDateInput("02/03/2026", "D"), RecordError);
  });
  it("round-trips stored date-only values (UTC midnight from older imports)", () => {
    const imported = new Date(1762992000000); // 2025-11-13T00:00Z (sample term start)
    assert.equal(dateInputValue(imported), "2025-11-13");
    assert.equal(formatDay(imported), "Nov 13, 2025");
    assert.ok(sameDay(imported, parseDateInput("2025-11-13", "D")));
  });
  it("reads real timestamps in the lodge time zone", () => {
    const evening = new Date("2026-03-05T03:30:15.000Z"); // Mar 4, 9:30 PM CST
    assert.equal(dateInputValue(evening), "2026-03-04");
    assert.equal(formatDay(evening), "Mar 4, 2026");
    assert.equal(dateInputValue(null), "");
  });
});

describe("validation", () => {
  it("emails and phones", () => {
    assert.equal(optionalEmail(" Bro@Example.org "), "bro@example.org");
    assert.equal(optionalEmail(""), null);
    assert.throws(() => optionalEmail("nope"), RecordError);
    assert.equal(optionalPhone("(515) 555-0101"), "(515) 555-0101");
    assert.throws(() => optionalPhone("12"), RecordError);
    assert.throws(() => optionalPhone("call me"), RecordError);
  });
  it("required text and choices", () => {
    assert.throws(() => requiredText("  ", "Title"), RecordError);
    assert.throws(() => requiredText("x".repeat(201), "Title"), RecordError);
    assert.equal(oneOf("ea", PIPELINE_STAGES, "Stage"), "ea");
    assert.throws(() => oneOf("grand-master", PIPELINE_STAGES, "Stage"), RecordError);
  });
  it("record files", () => {
    assert.doesNotThrow(() => checkRecordFile({ name: "minutes.PDF", size: 1000 }));
    assert.throws(() => checkRecordFile({ name: "evil.html", size: 10 }), RecordError);
    assert.throws(() => checkRecordFile({ name: "big.pdf", size: 26 * 1024 * 1024 }), RecordError);
    assert.equal(safeStoredName("../../etc/pass wd.pdf", 5), "5-.._.._etc_pass_wd.pdf");
    assert.ok(!safeStoredName("a/b\\c.pdf").includes("/"));
  });
});

describe("chat delete permission", () => {
  it("author or admin only", () => {
    const msg = { authorId: "Bro@Example.org" };
    assert.equal(canDeleteChatMessage({ email: "bro@example.org", role: "member" }, msg), true);
    assert.equal(canDeleteChatMessage({ email: "other@example.org", role: "wm" }, msg), false);
    assert.equal(canDeleteChatMessage({ email: "other@example.org", role: "WM" }, msg), false);
    assert.equal(canDeleteChatMessage({ email: "other@example.org", role: "admin" }, msg), true);
    assert.equal(canDeleteChatMessage({ email: "other@example.org", role: "WEBM" }, msg), true);
    assert.equal(canDeleteChatMessage({ email: null, role: "member" }, { authorId: null }), false);
  });
});

describe("roster delete", () => {
  it("blocks delete when dues history exists", () => {
    assert.equal(rosterDeleteBlocker({ charges: 0 }), null);
    assert.match(rosterDeleteBlocker({ charges: 2 })!, /Deactivate/);
  });
});

describe("document versions", () => {
  const d = (id: string, kind: string, current: boolean, day: number) => ({
    id, kind, current, createdAt: new Date(Date.UTC(2026, 0, day)),
  });
  it("promotes the newest previous version of the same kind", () => {
    const all = [d("a", "bylaws", false, 1), d("b", "bylaws", false, 5), d("c", "bylaws", true, 9), d("x", "standing_rules", false, 8)];
    assert.equal(nextCurrentDocument(all, all[2])!.id, "b");
  });
  it("promotes nothing when a previous version is deleted or none remain", () => {
    const all = [d("a", "bylaws", false, 1), d("c", "bylaws", true, 9)];
    assert.equal(nextCurrentDocument(all, all[0]), null);
    assert.equal(nextCurrentDocument([all[1]], all[1]), null);
  });
});

describe("flash urls", () => {
  it("round-trips message and anchor", () => {
    const u = flashUrl("/portal/roster", "ok", "Bro. A saved.", "m-abc", { inactive: "1" });
    assert.equal(u, "/portal/roster?inactive=1&ok=Bro.+A+saved.&at=m-abc#m-abc");
    const q = Object.fromEntries(new URLSearchParams(u.split("?")[1].split("#")[0]));
    assert.deepEqual(flashFrom(q), { ok: "Bro. A saved.", err: "", at: "m-abc" });
    assert.equal(flashFrom({ at: "x\"><script>" }).at, "xscript");
  });
});
