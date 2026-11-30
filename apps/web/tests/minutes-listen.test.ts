import { test } from "node:test";
import assert from "node:assert/strict";
import { lodgeSeed, withTempPrisma } from "./temp-db.ts";
import {
  audioTranscriptionBlocker,
  fallbackMinutesDraft,
  publishMinutesDraft,
  startMinutesRecording,
  transcribeConfiguredAudio,
} from "../src/lib/minutes-listen.ts";

test("minutes draft does not use the word tyled", () => {
  const draft = fallbackMinutesDraft("The lodge was tyled and someone voted.", new Date("2024-03-01T12:00:00Z"));
  assert.doesNotMatch(draft.summary, /\btyled\b/i);
  assert.equal(draft.kind, "stated");
});

test("recording is rejected until the lodge allows it, and a draft is not published without permission", async () => {
  await withTempPrisma(async (prisma) => {
    const lodge = await prisma.lodge.create({
      data: { ...lodgeSeed("minutes-a", "Minutes A"), minutesRecordingAllowed: false },
    });
    const secretary = await prisma.user.create({
      data: { lodgeId: lodge.id, email: "sec@minutes.example", name: "Secretary", role: "secretary", active: true },
    });
    const officer = await prisma.user.create({
      data: { lodgeId: lodge.id, email: "off@minutes.example", name: "Officer", role: "officer", active: true },
    });
    const secCtx = { userId: secretary.id, email: secretary.email, role: "secretary", lodgeId: lodge.id };
    const offCtx = { userId: officer.id, email: officer.email, role: "officer", lodgeId: lodge.id };
    await assert.rejects(() => startMinutesRecording(secCtx, "Secretary", prisma), /not allowed/);
    assert.equal(await prisma.minutesRecording.count({ where: { lodgeId: lodge.id } }), 0);

    await prisma.lodge.update({
      where: { id: lodge.id },
      data: {
        minutesRecordingAllowed: true,
        minutesRecordingAllowedAt: new Date("2024-04-01T12:00:00Z"),
        minutesRecordingAllowedBy: secretary.email,
      },
    });
    const session = await startMinutesRecording(secCtx, "Secretary", prisma);
    assert.equal(session.status, "recording");

    const draft = await prisma.minutesDraft.create({
      data: {
        lodgeId: lodge.id,
        authorId: officer.id,
        title: "Draft minutes",
        meetingDate: new Date("2024-04-02T12:00:00Z"),
        kind: "stated",
        summary: "The transcript was unclear about the vote.",
        status: "draft",
      },
    });
    await assert.rejects(() => publishMinutesDraft(offCtx, draft.id, {}, prisma), /publish minutes/);
    assert.equal(await prisma.minutesDoc.count({ where: { lodgeId: lodge.id } }), 0);
    assert.equal(
      (await prisma.minutesDraft.findUnique({ where: { id: draft.id } }))?.status,
      "draft",
    );
    const doc = await publishMinutesDraft(secCtx, draft.id, {}, prisma);
    assert.equal(doc.title, "Draft minutes");
    assert.equal(
      (await prisma.minutesDraft.findUnique({ where: { id: draft.id } }))?.status,
      "published",
    );
  });
});

test("audio is not sent when AI is not configured", async () => {
  const savedKey = process.env.AI_API_KEY;
  const savedAlias = process.env.XAI_API_KEY;
  delete process.env.AI_API_KEY;
  delete process.env.XAI_API_KEY;
  let called = false;
  try {
    assert.match(audioTranscriptionBlocker() || "", /not sent anywhere/);
    await assert.rejects(
      () =>
        transcribeConfiguredAudio(Buffer.from("not-audio"), "audio/webm", async () => {
          called = true;
          return new Response("no");
        }),
      /not sent anywhere/,
    );
    assert.equal(called, false);
  } finally {
    if (savedKey === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = savedKey;
    if (savedAlias === undefined) delete process.env.XAI_API_KEY;
    else process.env.XAI_API_KEY = savedAlias;
  }
});
