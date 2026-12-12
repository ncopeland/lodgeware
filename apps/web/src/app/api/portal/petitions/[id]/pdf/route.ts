import { readFile } from "fs/promises";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  fillPetitionPdf,
  officialForm8TemplatePath,
  parsePetitionAnswers,
  petitionPdfHeaders,
} from "@/lib/fill-petition-pdf";
import { canManagePipeline } from "@/lib/roles";
import { getLodge, getPetitionConfig } from "@/lib/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Officer copy of a submitted petition as the official Form No. 8.
 * Pipeline officers only. The id is the submission's cuid, and the route
 * still checks the signed-in officer and this lodge.
 */
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  const email = session?.user?.email?.toLowerCase().trim();
  if (!session?.user || !email || !canManagePipeline(session.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const lodge = await getLodge();
  if (session.user.lodgeId && session.user.lodgeId !== lodge.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const user = await prisma.user.findUnique({
    where: { lodgeId_email: { lodgeId: lodge.id, email } },
  });
  if (!user?.active || !canManagePipeline(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await ctx.params;
  if (!/^[a-zA-Z0-9]{8,40}$/.test(id)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const petition = getPetitionConfig();
  const templatePath = officialForm8TemplatePath(petition);
  if (!templatePath) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const submission = await prisma.petitionSubmission.findFirst({
      where: { id, lodgeId: lodge.id },
    });
    if (!submission) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const answers = parsePetitionAnswers(submission.answersJson);
    if (!answers) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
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
    console.error("officer petition pdf failed", e);
    return NextResponse.json(
      { error: "Could not open the petition PDF" },
      { status: 500 },
    );
  }
}
