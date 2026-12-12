import { readFile } from "fs/promises";
import { NextResponse } from "next/server";
import {
  fillPetitionPdf,
  petitionPdfHeaders,
  safePetitionTemplatePath,
} from "@/lib/fill-petition-pdf";
import { getLodge, getPetitionConfig } from "@/lib/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const petition = getPetitionConfig();
  if (!petition.enabled || !petition.pdfEnabled || !petition.pdfPath) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const templatePath = safePetitionTemplatePath(petition.pdfPath);
  if (!templatePath) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const template = await readFile(templatePath);
    const lodge = await getLodge();
    const filled = await fillPetitionPdf(new Uint8Array(template), {
      lodgeName: lodge.name,
      lodgeNumber: lodge.number,
      lodgeCity: lodge.city,
      feeCents: petition.defaultFeeCents ?? null,
    });
    return new NextResponse(Buffer.from(filled), {
      headers: petitionPdfHeaders(petition.pdfDownloadName, "attachment"),
    });
  } catch (e) {
    console.error("petition pdf failed", e);
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
