import { test } from "node:test";
import assert from "node:assert/strict";
import { compactImageDataUrl } from "../src/lib/sisec-attachments.ts";
import {
  modelHistoryContent,
  parseThreadCookie,
  safeThumb,
  visibleOutcomeLine,
} from "../src/lib/sisec-transcript.ts";
import { lodgeSeed, withTempPrisma } from "./temp-db.ts";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const THUMB = `data:image/png;base64,${PNG.toString("base64")}`;
const PHOTO = "FULL_IMAGE_BYTES_NOT_FOR_DB";
const QIF = "QIF_BODY_NOT_FOR_DB";

test("history placeholders, thumbs, and outcome lines stay non-actionable", () => {
  assert.equal(
    modelHistoryContent("Look at this", [{ name: "hall.jpg", kind: "image" }]),
    "Look at this\n[photo: hall.jpg]",
  );
  assert.equal(
    modelHistoryContent("", [{ name: "statement.qif", kind: "file" }]),
    "[file: statement.qif]",
  );
  assert.equal(
    modelHistoryContent("See [photo: hall.jpg]", [{ name: "hall.jpg", kind: "image" }]),
    "See [photo: hall.jpg]",
  );
  assert.equal(parseThreadCookie("new"), "new");
  assert.equal(parseThreadCookie("not an id"), null);
  assert.equal(parseThreadCookie("c" + "a".repeat(20)), "c" + "a".repeat(20));
  assert.equal(compactImageDataUrl(THUMB), THUMB);
  assert.equal(compactImageDataUrl("data:image/svg+xml;base64,PHN2Zz4="), undefined);
  assert.equal(compactImageDataUrl(`data:image/png;base64,${"A".repeat(40_000)}`), undefined);
  assert.equal(compactImageDataUrl(`data:image/jpeg;base64,${PNG.toString("base64")}`), undefined);
  assert.equal(safeThumb("javascript:alert(1)"), undefined);
  assert.equal(safeThumb(THUMB), THUMB);

  const later = new Date(Date.now() + 60_000).toISOString();
  const earlier = new Date(Date.now() - 60_000).toISOString();
  assert.equal(visibleOutcomeLine({ status: "pending", kind: "page", expiresAt: later }), null);
  assert.equal(
    visibleOutcomeLine({ status: "confirmed", kind: "page", expiresAt: later }),
    "Published after your confirmation.",
  );
  assert.equal(
    visibleOutcomeLine({ status: "confirmed", kind: "ledger_import", expiresAt: later }),
    "Posted to Lemur Ledger after your confirmation.",
  );
  assert.equal(
    visibleOutcomeLine({ status: "cancelled", kind: "page", expiresAt: later }),
    "Discarded. Nothing live was changed.",
  );
  assert.equal(
    visibleOutcomeLine({ status: "pending", kind: "page", expiresAt: earlier }),
    "This preview expired. Nothing was published.",
  );
  const published = visibleOutcomeLine({ status: "confirmed", kind: "home_copy" });
  assert.equal(published?.includes("Confirm and publish"), false);
});

test("SISec chat history is per officer and does not revive a confirmed proposal", async () => {
  await withTempPrisma(async (prisma, _dir, dbUrl) => {
    const lodge = await prisma.lodge.create({
      data: {
        ...lodgeSeed("sample-42", "Sample Lodge"),
        number: "42",
        jurisdiction: "Illinois",
        city: "Springfield",
        state: "IL",
        moduleAiAssistant: true,
      },
    });
    assert.equal(lodge.name, "Sample Lodge");
    assert.equal(lodge.number, "42");
    assert.equal(lodge.city, "Springfield");
    const wm = await prisma.user.create({
      data: {
        lodgeId: lodge.id,
        email: "wm@sample-42.example",
        name: "Worshipful Master",
        role: "wm",
        active: true,
      },
    });
    const sw = await prisma.user.create({
      data: {
        lodgeId: lodge.id,
        email: "sw@sample-42.example",
        name: "Senior Warden",
        role: "sw",
        active: true,
      },
    });
    const otherLodge = await prisma.lodge.create({
      data: lodgeSeed("other-example", "Other Lodge"),
    });
    const other = await prisma.user.create({
      data: {
        lodgeId: otherLodge.id,
        email: "secretary@other-example.example",
        name: "Secretary",
        role: "secretary",
        active: true,
      },
    });
    const future = new Date(Date.now() + 60 * 60 * 1000);
    const past = new Date(Date.now() - 60 * 1000);
    const base = {
      lodgeId: lodge.id,
      userId: wm.id,
      userEmail: wm.email,
      targetId: "visit",
      action: "update",
      beforeJson: JSON.stringify({ body: "Before" }),
      afterJson: JSON.stringify({ body: "After" }),
    };
    const pending = await prisma.sisecPendingChange.create({
      data: { ...base, kind: "page", summary: "Visit page", status: "pending", expiresAt: future },
    });
    const confirmed = await prisma.sisecPendingChange.create({
      data: { ...base, kind: "home_copy", summary: "Footer line", status: "confirmed", expiresAt: future },
    });
    const cancelled = await prisma.sisecPendingChange.create({
      data: { ...base, kind: "page", summary: "Hall note", status: "cancelled", expiresAt: future },
    });
    const expired = await prisma.sisecPendingChange.create({
      data: { ...base, kind: "page", summary: "Old preview", status: "pending", expiresAt: past },
    });

    process.env.DATABASE_URL = dbUrl;
    const history = await import("../src/lib/sisec-history.ts");
    const sisec = await import("../src/lib/sisec.ts");
    const wmCtx = { userId: wm.id, email: wm.email, role: wm.role, lodgeId: lodge.id };
    const swCtx = { userId: sw.id, email: sw.email, role: sw.role, lodgeId: lodge.id };
    const otherCtx = { userId: other.id, email: other.email, role: other.role, lodgeId: otherLodge.id };

    try {
      await assert.rejects(() =>
        history.recordSisecTurn(wmCtx, { content: "This one fails", attachments: [] }, async () => {
          throw new Error("provider down");
        }),
      );
      assert.equal(await prisma.sisecMessage.count(), 0);
      assert.equal(await prisma.sisecThread.count(), 0);

      let firstSeen: { role: string; content: string; attachments?: { kind: string; data?: string; text?: string }[] }[] = [];
      const saved = await history.recordSisecTurn(
        wmCtx,
        {
          content: "Please update the visit page",
          attachments: [
            { kind: "image", name: "hall.jpg", mime: "image/jpeg", data: PHOTO.repeat(80) },
            { kind: "text", name: "statement.qif", mime: "text/plain", text: `${QIF}\n!Type:Bank\n` },
          ],
          thumbs: [{ name: "hall.jpg", dataUrl: THUMB }],
        },
        async (messages) => {
          firstSeen = messages;
          return {
            text: "I staged a preview. Nothing is live yet.",
            proposals: [pending, confirmed, cancelled, expired].map((row) => ({
              id: row.id,
              kind: row.kind,
              summary: row.summary,
              status: row.status,
              expiresAt: row.expiresAt.toISOString(),
            })),
          };
        },
      );
      assert.equal(saved.persisted, true);
      assert.equal(firstSeen.at(-1)?.attachments?.[0]?.kind, "image");
      assert.match(firstSeen.at(-1)?.attachments?.[0]?.data || "", /FULL_IMAGE_BYTES_NOT_FOR_DB/);
      const stored = await prisma.sisecMessage.findFirst({
        where: { content: "Please update the visit page" },
      });
      assert.ok(stored);
      assert.equal(stored.attachmentsJson.includes(PHOTO), false);
      assert.equal(stored.attachmentsJson.includes(QIF), false);
      assert.equal(stored.content.includes(QIF), false);
      assert.ok(stored.attachmentsJson.length < 5000);
      assert.match(stored.attachmentsJson, /hall\.jpg/);
      assert.match(stored.attachmentsJson, /statement\.qif/);

      const threadId = saved.thread?.id || "";
      let continued: { role: string; content: string; attachments?: unknown }[] = [];
      await history.recordSisecTurn(
        wmCtx,
        { threadId, content: "What about the caption?", attachments: [] },
        async (messages) => {
          continued = messages;
          return { text: "Use the words you already have.", proposals: [] };
        },
      );
      assert.match(continued[0]?.content || "", /Please update the visit page/);
      assert.match(continued[0]?.content || "", /\[photo: hall\.jpg\]/);
      assert.match(continued[0]?.content || "", /\[file: statement\.qif\]/);
      assert.equal(continued[0]?.attachments, undefined);
      const continuedBlob = JSON.stringify(continued);
      assert.equal(continuedBlob.includes(PHOTO), false);
      assert.equal(continuedBlob.includes(QIF), false);
      assert.equal(continuedBlob.includes(PNG.toString("base64")), false);
      assert.equal(continued.at(-1)?.content, "What about the caption?");

      const fresh = await history.recordSisecTurn(
        wmCtx,
        { threadId: null, content: "Start a new chat about the calendar", attachments: [] },
        async () => ({ text: "Which public event?", proposals: [] }),
      );
      assert.notEqual(fresh.thread?.id, threadId);
      const kept = await history.getSisecThread(wmCtx, threadId);
      assert.equal(kept?.thread.title, "Please update the visit page");
      assert.equal(kept?.messages[0]?.content, "Please update the visit page");
      assert.equal(kept?.messages.length, 4);
      const threads = await history.listSisecThreads(wmCtx);
      assert.equal(threads.length, 2);
      assert.ok(threads.some((thread) => thread.id === threadId));
      assert.equal(threads[0]?.id, fresh.thread?.id);

      const userRow = kept?.messages.find((message) => message.content === "Please update the visit page");
      assert.equal(userRow?.attachments[0]?.name, "hall.jpg");
      assert.equal(userRow?.attachments[0]?.kind, "image");
      assert.match(userRow?.attachments[0]?.thumb || "", /^data:image\/png;base64,/);
      assert.equal(userRow?.attachments[1]?.name, "statement.qif");
      assert.equal(userRow?.attachments[1]?.kind, "file");
      assert.equal(userRow?.attachments[1]?.thumb, undefined);

      const withOutcomes = kept?.messages.find((message) => message.outcomes.length > 0);
      const byId = new Map(withOutcomes?.outcomes.map((outcome) => [outcome.id, outcome]));
      assert.equal(byId.get(pending.id)?.status, "pending");
      assert.equal(visibleOutcomeLine(byId.get(pending.id)!), null);
      assert.equal(byId.get(confirmed.id)?.status, "confirmed");
      assert.equal(visibleOutcomeLine(byId.get(confirmed.id)!), "Published after your confirmation.");
      assert.equal(visibleOutcomeLine(byId.get(cancelled.id)!), "Discarded. Nothing live was changed.");
      assert.match(visibleOutcomeLine(byId.get(expired.id)!) || "", /expired/);
      assert.equal(
        (await prisma.sisecPendingChange.findUnique({ where: { id: confirmed.id } }))?.status,
        "confirmed",
      );

      const waiting = await sisec.listPendingForOfficer(wmCtx);
      assert.deepEqual(
        waiting.map((proposal) => proposal.id),
        [pending.id],
      );

      const blank = await history.loadOfficerHistory(wmCtx, "new");
      assert.equal(blank.threadId, null);
      assert.equal(blank.messages.length, 0);
      assert.equal(blank.threads.length, 2);
      const restored = await history.loadOfficerHistory(wmCtx, threadId);
      assert.equal(restored.threadId, threadId);
      assert.equal(restored.messages[0]?.content, "Please update the visit page");

      assert.equal((await history.listSisecThreads(swCtx)).length, 0);
      assert.equal(await history.getSisecThread(swCtx, threadId), null);
      assert.equal((await history.listSisecThreads(otherCtx)).length, 0);
      assert.equal(await history.getSisecThread(otherCtx, threadId), null);
      let called = false;
      let caught: unknown;
      try {
        await history.recordSisecTurn(
          swCtx,
          { threadId, content: "sneak", attachments: [] },
          async () => {
            called = true;
            return { text: "no", proposals: [] };
          },
        );
      } catch (err) {
        caught = err;
      }
      assert.equal(called, false);
      assert.ok(caught instanceof history.SisecHistoryError);
      assert.equal((caught as { status: number }).status, 404);
      assert.equal(await prisma.sisecMessage.count({ where: { content: "sneak" } }), 0);

      const swHistory = await history.loadOfficerHistory(swCtx, threadId);
      assert.equal(swHistory.threadId, null);
      assert.equal(swHistory.messages.length, 0);
      const otherHistory = await history.loadOfficerHistory(otherCtx, threadId);
      assert.equal(
        otherHistory.messages.some((message) => message.content === "Please update the visit page"),
        false,
      );

      const stillUser = await prisma.user.findUnique({ where: { id: wm.id } });
      assert.equal(stillUser?.email, "wm@sample-42.example");
      assert.equal(stillUser?.active, true);
      const stillPending = await prisma.sisecPendingChange.findUnique({ where: { id: pending.id } });
      assert.equal(stillPending?.status, "pending");
    } finally {
      const db = await import("../src/lib/db.ts");
      await db.prisma.$disconnect();
    }
  });
});
