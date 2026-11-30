import { NextResponse } from "next/server";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { MinutesListenError, acceptRecordingAudio } from "@/lib/minutes-listen";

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

export async function POST(req: Request) {
  const officer = await getOfficerOrNull();
  if (!officer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected an audio upload." }, { status: 400 });
  }
  const file = form.get("audio");
  if (!(file instanceof File) || file.size <= 0) {
    return NextResponse.json({ error: "No recording was uploaded." }, { status: 400 });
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
    const draft = await acceptRecordingAudio({ ctx: officer, buf, mime });
    return NextResponse.json({
      draft: {
        id: draft.id,
        title: draft.title,
        kind: draft.kind,
        summary: draft.summary,
        status: draft.status,
      },
    });
  } catch (e) {
    const status = e instanceof MinutesListenError ? e.status : 400;
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Transcription failed" },
      { status },
    );
  }
}
