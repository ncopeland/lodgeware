import { readFile } from "fs/promises";
import { NextResponse } from "next/server";
import {
  fillPetitionPdf,
  petitionDownloadName,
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
    const filename = petitionDownloadName(petition.pdfDownloadName);
    return new NextResponse(Buffer.from(filled), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    console.error("petition pdf failed", e);
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
