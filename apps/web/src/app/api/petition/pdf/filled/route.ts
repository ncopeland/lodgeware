import { readFile } from "fs/promises";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  fillPetitionPdf,
  officialForm8TemplatePath,
  parsePetitionAnswers,
  petitionPdfHeaders,
} from "@/lib/fill-petition-pdf";
import { verifyPetitionPdfToken } from "@/lib/petition-pdf-token";
import { getLodge, getPetitionConfig } from "@/lib/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function notFound() {
  return NextResponse.json({ error: "Not found" }, { status: 404 });
}

/** Prefilled Form No. 8 for the petitioner who holds the signed link. */
export async function GET(req: Request) {
  const verified = verifyPetitionPdfToken(new URL(req.url).searchParams.get("t"));
  if (!verified.ok) return notFound();

  const petition = getPetitionConfig();
  const templatePath = officialForm8TemplatePath(petition);
  if (!templatePath) return notFound();

  try {
    const lodge = await getLodge();
    const submission = await prisma.petitionSubmission.findFirst({
      where: { id: verified.submissionId, lodgeId: lodge.id },
    });
    if (!submission) return notFound();
    const answers = parsePetitionAnswers(submission.answersJson);
    if (!answers) return notFound();
    const template = await readFile(templatePath);
    const filled = await fillPetitionPdf(new Uint8Array(template), {
      lodgeName: lodge.name,
      lodgeNumber: lodge.number,
      lodgeCity: lodge.city,
      feeCents: submission.feeCents,
      answers,
    });
    return new NextResponse(Buffer.from(filled), {
      headers: {
        ...petitionPdfHeaders(petition.pdfDownloadName, "inline"),
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (e) {
    console.error("filled petition pdf failed", e);
    return NextResponse.json(
      { error: "Could not open the petition PDF" },
      { status: 500 },
    );
  }
}
