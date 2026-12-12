import { NextResponse } from "next/server";
import {
  createGrandViewClient,
  type GvPetitionPayload,
} from "@/lib/integrations/grandview";
import { sendPetitionMail } from "@/lib/mail";
import { lodgeUsesOfficialForm8 } from "@/lib/fill-petition-pdf";
import { filledPetitionPdfUrl } from "@/lib/petition-pdf-link";
import { mintPetitionPdfToken } from "@/lib/petition-pdf-token";
import {
  flattenFields,
  fullNameFromAnswers,
  type PetitionField,
} from "@/lib/petition";
import {
  getIntegrations,
  getLodge,
  getPetitionConfig,
  loadTenantFile,
} from "@/lib/tenant";
import { prisma } from "@/lib/db";
import { scopeIsGvSot } from "@/lib/source-of-truth";
import { clientIp, verifyCaptchaOrTicket } from "@/lib/turnstile";
import {
  lodgeStripeReady,
  petitionFeeCents,
  siteOrigin,
} from "@/lib/payments/config";
import { createStripeProvider } from "@/lib/payments/stripe";

export const runtime = "nodejs";

const recent = new Map<string, number>();

function throttled(ip: string): boolean {
  const now = Date.now();
  const last = recent.get(ip) ?? 0;
  if (now - last < 45_000) return true;
  recent.set(ip, now);
  if (recent.size > 2000) {
    const first = recent.keys().next().value;
    if (first) recent.delete(first);
  }
  return false;
}

function reqStr(fd: FormData, key: string, max = 4000): string {
  return String(fd.get(key) || "")
    .trim()
    .slice(0, max);
}

function fieldVisible(field: PetitionField, answers: Record<string, string>) {
  if (!field.showWhen) return true;
  return (answers[field.showWhen.field] || "") === field.showWhen.equals;
}

export async function POST(req: Request) {
  const petitionCfg = getPetitionConfig();
  if (!petitionCfg.enabled || !petitionCfg.onlineEnabled) {
    return NextResponse.json(
      { ok: false, error: "Online petition is disabled" },
      { status: 404 }
    );
  }

  const ip = clientIp(req) ?? "unknown";
  if (throttled(ip)) {
    return NextResponse.json(
      { ok: false, error: "Please wait a moment and try again" },
      { status: 429 }
    );
  }

  const fd = await req.formData();
  if (reqStr(fd, "company_url", 200)) {
    return NextResponse.json({ ok: true });
  }

  const ticket = reqStr(fd, "contact_ticket", 500) || null;
  const token =
    reqStr(fd, "cf-turnstile-response", 2048) ||
    reqStr(fd, "turnstileToken", 2048) ||
    null;
  const captcha = await verifyCaptchaOrTicket({
    contactTicket: ticket,
    turnstileToken: token,
    remoteIp: ip === "unknown" ? null : ip,
  });
  if (!captcha.ok) {
    return NextResponse.json(
      { ok: false, error: captcha.message },
      { status: 422 }
    );
  }

  const formId = reqStr(fd, "form_id", 80) || petitionCfg.form.id;
  if (formId !== petitionCfg.form.id) {
    return NextResponse.json(
      { ok: false, error: "Unknown petition form" },
      { status: 422 }
    );
  }

  const fields = flattenFields(petitionCfg.form);
  const answers: Record<string, string> = {};
  for (const f of fields) {
    const raw = reqStr(fd, f.name, f.maxLength ?? 4000);
    answers[f.name] =
      f.type === "checkbox"
        ? raw === "yes" || raw === "on"
          ? "yes"
          : ""
        : raw;
  }

  for (const f of fields) {
    if (!fieldVisible(f, answers)) continue;
    if (f.required && !answers[f.name]) {
      return NextResponse.json(
        { ok: false, error: `${f.label} is required` },
        { status: 422 }
      );
    }
    if (f.type === "email" && answers[f.name]) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answers[f.name])) {
        return NextResponse.json(
          { ok: false, error: "Enter a valid email" },
          { status: 422 }
        );
      }
    }
  }

  if (answers.affirm !== "yes") {
    return NextResponse.json(
      { ok: false, error: "Please confirm the affirmation" },
      { status: 422 }
    );
  }

  const name = fullNameFromAnswers(answers);
  if ((answers.signature || "").toLowerCase() !== name.toLowerCase()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Signature must match your full legal name (first + middle + last)",
      },
      { status: 422 }
    );
  }

  const email = answers.email || "";
  const phone = answers.cell_phone || answers.home_phone || "";

  const feeParsed = petitionFeeCents(answers.fee_enclosed || "");
  if (!feeParsed.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: "Fee enclosed must be a dollar amount (e.g. 150 or 150.00)",
      },
      { status: 422 }
    );
  }
  const feeCents = feeParsed.cents;

  const tenant = loadTenantFile();
  const wantFeeCheckout =
    feeCents > 0 &&
    petitionCfg.feeCheckout !== false &&
    lodgeStripeReady(tenant);

  const lines = [
    `ONLINE PETITION — ${petitionCfg.form.title} (${formId})`,
    "",
    ...fields
      .filter((f) => fieldVisible(f, answers))
      .map((f) => `${f.label}: ${answers[f.name] || "(blank)"}`),
  ];
  const notes = lines.join("\n");

  try {
    const lodge = await getLodge();
    const person = await prisma.pipelinePerson.create({
      data: {
        lodgeId: lodge.id,
        name,
        email: email || null,
        phone: phone || null,
        stage: "petition",
        petitionAt: new Date(),
        notes,
        source: "web_petition",
      },
    });

    let feeStatus = "none";
    if (feeCents > 0) {
      feeStatus = wantFeeCheckout ? "pending" : "pay_later";
    }

    const submission = await prisma.petitionSubmission.create({
      data: {
        lodgeId: lodge.id,
        formId,
        answersJson: JSON.stringify(answers),
        fullName: name,
        email: email || null,
        phone: phone || null,
        pipelinePersonId: person.id,
        gvSyncStatus: "pending",
        feeCents,
        feeStatus,
      },
    });

    const pdfToken = lodgeUsesOfficialForm8(petitionCfg)
      ? mintPetitionPdfToken(submission.id)
      : null;
    const pdfUrl = pdfToken ? filledPetitionPdfUrl(pdfToken) : undefined;
    const pdfParam = pdfToken ? `&pdf=${encodeURIComponent(pdfToken)}` : "";

    let gvStatus: "synced" | "pending_api" | "skipped" | "failed" | "disabled" =
      "skipped";

    const integrations = getIntegrations();
    const wantGv =
      Boolean(petitionCfg.grandviewSync) &&
      scopeIsGvSot(integrations, "petitions");

    if (!wantGv) {
      gvStatus = "disabled";
      await prisma.petitionSubmission.update({
        where: { id: submission.id },
        data: { gvSyncStatus: "disabled" },
      });
    } else {
      const client = createGrandViewClient(integrations.grandview);
      if (!client.configured()) {
        gvStatus = "pending_api";
        await prisma.petitionSubmission.update({
          where: { id: submission.id },
          data: {
            gvSyncStatus: "pending",
            gvSyncError: "GV enabled but API key / host not ready",
          },
        });
      } else {
        const payload: GvPetitionPayload = {
          eventType: petitionCfg.grandviewEventType || "Petitioned",
          firstName: answers.first_name || "",
          middleName: answers.middle_name || undefined,
          lastName: answers.last_name || "",
          email: email || undefined,
          homePhone: answers.home_phone || undefined,
          cellPhone: answers.cell_phone || undefined,
          dob: answers.dob || undefined,
          placeOfBirth: answers.place_of_birth || undefined,
          address: answers.mailing_address || undefined,
          city: answers.city || undefined,
          state: answers.state || undefined,
          zip: answers.zip || undefined,
          occupation: answers.occupation || undefined,
          employer: answers.employer || undefined,
          answers,
          submittedAt: new Date().toISOString(),
          lodgewareSubmissionId: submission.id,
        };
        try {
          const result = await client.pushPetition(payload);
          gvStatus = "synced";
          await prisma.petitionSubmission.update({
            where: { id: submission.id },
            data: {
              gvSyncStatus: "synced",
              gvExternalId: result.externalId,
              gvSyncedAt: new Date(),
              gvSyncError: null,
            },
          });
          await prisma.pipelinePerson.update({
            where: { id: person.id },
            data: { externalId: result.externalId },
          });
        } catch (e) {
          const msg = e instanceof Error ? e.message : "GV push failed";
          await prisma.petitionSubmission.update({
            where: { id: submission.id },
            data: { gvSyncStatus: "failed", gvSyncError: msg.slice(0, 500) },
          });
          console.warn("petition GV sync failed", msg);
          gvStatus = "pending_api";
        }
      }
    }

    let checkoutUrl: string | undefined;
    if (wantFeeCheckout && feeCents > 0) {
      try {
        const stripe = createStripeProvider(tenant);
        const origin = siteOrigin();
        const session = await stripe.createCheckout({
          lodgeId: lodge.id,
          chargeId: submission.id,
          referenceId: submission.id,
          kind: "petition_fee",
          amountCents: feeCents,
          memberEmail: email,
          customerName: name,
          productName: `${tenant.name} No. ${tenant.number} — Petition fee`,
          successUrl: `${origin}/join?paid=1&sid=${submission.id}${pdfParam}`,
          cancelUrl: `${origin}/join?paid=0&sid=${submission.id}${pdfParam}`,
        });
        await prisma.petitionSubmission.update({
          where: { id: submission.id },
          data: {
            feeProvider: "stripe",
            feeProviderRef: session.externalId,
            feeStatus: "pending",
          },
        });
        checkoutUrl = session.redirectUrl;
      } catch (e) {
        console.error("petition stripe checkout failed", e);
        await prisma.petitionSubmission.update({
          where: { id: submission.id },
          data: { feeStatus: "pay_later" },
        });
        feeStatus = "pay_later";
      }
    }

    try {
      await sendPetitionMail({
        name,
        email: email || undefined,
        phone: phone || undefined,
        subjectLodge: `${tenant.name} No. ${tenant.number}`,
        body:
          notes +
          `\n\nFee: ${feeCents ? `$${(feeCents / 100).toFixed(2)} (${feeStatus})` : "none"}` +
          `\nGV sync: ${gvStatus}\nSubmission: ${submission.id}` +
          (checkoutUrl ? `\nStripe Checkout: started` : "") +
          (pdfToken
            ? "\nPrefilled Form No. 8 is in the candidate pipeline for officers. The signature line is blank for a wet signature."
            : ""),
        ip,
        ua: req.headers.get("user-agent") ?? undefined,
      });
    } catch (mailErr) {
      // The petition is already saved. Missing SMTP or sendmail must not lose it.
      console.error("petition notification mail failed", mailErr);
    }

    return NextResponse.json({
      ok: true,
      gv: gvStatus,
      feeStatus,
      checkoutUrl,
      pdfUrl,
    });
  } catch (e) {
    console.error("petition failed", e);
    return NextResponse.json(
      { ok: false, error: "Could not submit — try again shortly" },
      { status: 502 }
    );
  }
}
