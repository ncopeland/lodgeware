import { NextResponse } from "next/server";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { isSisecAvailable } from "@/lib/sisec";
import { rateLimitSisec } from "@/lib/sisec-rate-limit";
import { MinutesListenError, transcribeConfiguredAudio } from "@/lib/minutes-listen";

export const dynamic = "force-dynamic";

const AUDIO = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "audio/mp3",
  "video/webm",
]);

/** Dictation into the SISec message box. Does not draft or publish minutes. */
export async function POST(req: Request) {
  const officer = await getOfficerOrNull();
  if (!officer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!(await isSisecAvailable())) {
    return NextResponse.json({ error: "SISec is not available" }, { status: 404 });
  }
  const limit = rateLimitSisec(officer.lodgeId, officer.userId);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many requests. Try again later.", retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected an audio upload." }, { status: 400 });
  }
  const file = form.get("audio");
  if (!(file instanceof File) || file.size <= 0) {
    return NextResponse.json({ error: "No dictation audio was uploaded." }, { status: 400 });
  }
  if (file.size > 8 * 1024 * 1024) {
    return NextResponse.json(
      { error: "That dictation is larger than 8 MB. Record a shorter message." },
      { status: 400 },
    );
  }
  const mime = (file.type || "audio/webm").split(";")[0].trim().toLowerCase();
  if (mime && !AUDIO.has(mime)) {
    return NextResponse.json(
      { error: `This browser produced “${mime}”, which cannot be sent for transcription.` },
      { status: 400 },
    );
  }
  try {
    const buf = Buffer.from(await file.arrayBuffer());
    const text = await transcribeConfiguredAudio(buf, mime);
    return NextResponse.json({ text });
  } catch (e) {
    const status = e instanceof MinutesListenError ? e.status : 400;
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Transcription failed" },
      { status },
    );
  }
}
