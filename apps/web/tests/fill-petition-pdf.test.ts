import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { PDFDocument, PDFTextField, StandardFonts } from "pdf-lib";
import {
  feeEnclosedText,
  fillPetitionPdf,
  formatPetitionDate,
  FORM_8_SIGNATURE_HANDLING,
  IOWA_FORM_8_PDF_FIELDS,
  lodgeNameForForm8,
  lodgeUsesOfficialForm8,
  parsePetitionAnswers,
  petitionDownloadName,
  petitionPdfHeaders,
  phoneForForm8,
  priorPetitionOnText,
  safePetitionTemplatePath,
  textForWinAnsi,
} from "../src/lib/fill-petition-pdf";

describe("lodgeNameForForm8", () => {
  it("strips a trailing Lodge so Form 8 does not print Lodge twice", () => {
    assert.equal(lodgeNameForForm8("Example Lodge"), "Example");
    assert.equal(lodgeNameForForm8("Sample Lodge"), "Sample");
    assert.equal(lodgeNameForForm8("Test Lodge"), "Test");
  });

  it("leaves names that do not end in Lodge alone", () => {
    assert.equal(lodgeNameForForm8("Example"), "Example");
    assert.equal(lodgeNameForForm8("  Sample  "), "Sample");
  });
});

describe("feeEnclosedText", () => {
  it("formats whole dollars without cents", () => {
    assert.equal(feeEnclosedText(20000), "200");
    assert.equal(feeEnclosedText(5000), "50");
  });

  it("omits a missing or zero fee so the blank stays empty", () => {
    assert.equal(feeEnclosedText(0), null);
    assert.equal(feeEnclosedText(undefined), null);
    assert.equal(feeEnclosedText(null), null);
    assert.equal(feeEnclosedText(-1), null);
  });

  it("keeps cents when the amount is not a whole dollar", () => {
    assert.equal(feeEnclosedText(5050), "50.50");
  });
});

describe("safePetitionTemplatePath", () => {
  const cwd = "/opt/app";
  it("allows a forms PDF under public/", () => {
    const dest = safePetitionTemplatePath("/forms/Form-8-Petition-for-Membership.pdf", cwd);
    assert.equal(dest, path.resolve(cwd, "public/forms/Form-8-Petition-for-Membership.pdf"));
  });

  it("rejects path traversal and non-forms paths", () => {
    assert.equal(safePetitionTemplatePath("/forms/../.env", cwd), null);
    assert.equal(safePetitionTemplatePath("/api/media/site/x.pdf", cwd), null);
    assert.equal(safePetitionTemplatePath("/forms/notes.txt", cwd), null);
    assert.equal(safePetitionTemplatePath("", cwd), null);
  });
});

describe("petitionDownloadName", () => {
  it("uses a safe basename that ends in .pdf", () => {
    assert.equal(
      petitionDownloadName("Petition-for-the-Degrees-of-Masonry.pdf"),
      "Petition-for-the-Degrees-of-Masonry.pdf",
    );
    assert.equal(petitionDownloadName("../../evil"), "evil.pdf");
  });
});

describe("fillPetitionPdf", () => {
  const templatePath = path.join(process.cwd(), "public/forms/Form-8-Petition-for-Membership.pdf");

  it("fills Example Lodge No. 42, the city, and the $200 fee from the provided values", async () => {
    assert.ok(existsSync(templatePath), "Form 8 template should ship in public/forms");
    const template = new Uint8Array(readFileSync(templatePath));
    const filled = await fillPetitionPdf(template, {
      lodgeName: "Example Lodge",
      lodgeNumber: "42",
      lodgeCity: "Example City",
      feeCents: 20000,
    });
    const doc = await PDFDocument.load(filled);
    const form = doc.getForm();
    assert.equal(form.getTextField(IOWA_FORM_8_PDF_FIELDS.lodgeName).getText(), "Example");
    assert.equal(form.getTextField(IOWA_FORM_8_PDF_FIELDS.lodgeNumber).getText(), "42");
    assert.equal(form.getTextField(IOWA_FORM_8_PDF_FIELDS.lodgeCity).getText(), "Example City");
    assert.equal(form.getTextField(IOWA_FORM_8_PDF_FIELDS.feeEnclosed).getText(), "200");
    // Petitioner fields stay empty / fillable.
    assert.equal(form.getTextField("Full name First").getText() || "", "");
    assert.equal(form.getTextField(IOWA_FORM_8_PDF_FIELDS.supremeBeingYes).getText() || "", "");
  });
});

const F = IOWA_FORM_8_PDF_FIELDS;

function textOf(form: ReturnType<Awaited<ReturnType<typeof PDFDocument.load>>["getForm"]>, name: string) {
  return form.getTextField(name).getText() || "";
}

const sampleAnswers: Record<string, string> = {
  first_name: "José",
  middle_name: "Quince",
  last_name: "Public",
  dob: "1990-01-15",
  place_of_birth: "Example City, Iowa 😀",
  mailing_address: "100 Sample Street",
  city: "Example City",
  state: "IA",
  zip: "50000",
  home_phone: "(515) 555-0100",
  cell_phone: "5155550199",
  email: "jose.public@example.com",
  supreme_being: "yes",
  iowa_since: "2018-06-01",
  prev_city: "Sampletown",
  prev_state: "NE",
  wife_name: "Ada Public",
  minor_children: "Nora 8, Miles 5",
  conviction: "no",
  conviction_explain: "should not appear",
  background_check: "yes",
  prior_petition: "yes",
  prior_lodge_name: "Sample",
  prior_lodge_number: "9",
  prior_lodge_location: "Oldtown, NE",
  prior_petition_date: "2010-03-04",
  prior_rejected: "no",
  occupation: "Cabinetmaker",
  employer: "Example Workshop",
  employer_address: "200 Sample Street\nExample City, IA 50000",
  ref1: "Ann Example, 1 North St, Example City, IA",
  ref2: "Ben Example, 2 South St, Example City, IA",
  ref3: "Cara Example, 3 East St, Example City, IA",
  fee_enclosed: "200",
  signature_date: "2026-12-12",
  signature: "José Quince Public",
  affirm: "yes",
};

describe("Form 8 answer formatting", () => {
  it("formats dates, phones, and an explicit not-rejected prior petition", () => {
    assert.equal(formatPetitionDate("1990-01-15"), "1/15/1990");
    assert.equal(formatPetitionDate("not-a-date"), "not-a-date");
    assert.equal(formatPetitionDate(""), null);
    assert.equal(phoneForForm8("(515) 555-0100"), "515-555-0100");
    assert.equal(phoneForForm8("15155550199"), "515-555-0199");
    assert.equal(phoneForForm8("extension 12"), "extension 12");
    assert.equal(priorPetitionOnText("2010-03-04", "no"), "3/4/2010 (not rejected)");
    assert.equal(priorPetitionOnText("2010-03-04", "yes"), "3/4/2010");
    assert.equal(priorPetitionOnText("2010-03-04", ""), "3/4/2010");
    assert.equal(priorPetitionOnText("", "no"), "(not rejected)");
  });

  it("drops characters Helvetica cannot draw", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    assert.equal(textForWinAnsi(font, "Example City 😀"), "Example City");
    assert.equal(textForWinAnsi(font, "José"), "José");
  });
});

describe("petition PDF link headers", () => {
  it("serves a filled petition inline and the blank download as an attachment", () => {
    const inline = petitionPdfHeaders("Form-8.pdf", "inline");
    const attachment = petitionPdfHeaders("Petition-for-the-Degrees-of-Masonry.pdf", "attachment");
    assert.equal(inline["Content-Type"], "application/pdf");
    assert.equal(inline["Content-Disposition"], 'inline; filename="Form-8.pdf"');
    assert.equal(
      attachment["Content-Disposition"],
      'attachment; filename="Petition-for-the-Degrees-of-Masonry.pdf"',
    );
    assert.equal(inline["Cache-Control"], "private, no-store");
    assert.equal(FORM_8_SIGNATURE_HANDLING, "wet-ink");
  });

  it("recognizes the official Form 8 template and ignores another lodge's PDF", () => {
    assert.equal(lodgeUsesOfficialForm8({ preset: "iowa-form-8" }), true);
    assert.equal(lodgeUsesOfficialForm8({ form: { id: "iowa-form-8" } }), true);
    assert.equal(
      lodgeUsesOfficialForm8({ pdfPath: "/forms/Form-8-Petition-for-Membership.pdf" }),
      true,
    );
    assert.equal(lodgeUsesOfficialForm8({ preset: "generic", pdfPath: "/forms/other.pdf" }), false);
    const parsed = parsePetitionAnswers(JSON.stringify({ first_name: "Ada", fee: 0 }));
    assert.deepEqual(parsed, { first_name: "Ada", fee: "0" });
    assert.equal(parsePetitionAnswers("not-json"), null);
  });
});

describe("fillPetitionPdf petitioner fields", () => {
  const templatePath = path.join(process.cwd(), "public/forms/Form-8-Petition-for-Membership.pdf");

  async function filledForm(answers: Record<string, string>, feeCents?: number) {
    const template = new Uint8Array(readFileSync(templatePath));
    const bytes = await fillPetitionPdf(template, {
      lodgeName: "Example Lodge",
      lodgeNumber: "42",
      lodgeCity: "Example City",
      feeCents: feeCents ?? null,
      answers,
    });
    assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), "%PDF-");
    const doc = await PDFDocument.load(bytes);
    assert.equal(doc.getPageCount(), 2);
    return doc.getForm();
  }

  it("maps every Form 8 widget and fills the sample petition", async () => {
    const blank = await PDFDocument.load(readFileSync(templatePath));
    const names = new Set(blank.getForm().getFields().map((field) => field.getName()));
    for (const fieldName of Object.values(F)) {
      assert.ok(names.has(fieldName), `missing widget ${fieldName}`);
    }
    assert.equal([...names].some((name) => /sign/i.test(name)), false);

    const form = await filledForm(sampleAnswers, 99900);
    assert.equal(textOf(form, F.lodgeName), "Example");
    assert.equal(textOf(form, F.lodgeNumber), "42");
    assert.equal(textOf(form, F.lodgeCity), "Example City");
    assert.equal(textOf(form, F.feeEnclosed), "200");
    assert.equal(textOf(form, F.firstName), "José");
    assert.equal(textOf(form, F.middleName), "Quince");
    assert.equal(textOf(form, F.lastName), "Public");
    assert.equal(textOf(form, F.dob), "1/15/1990");
    assert.equal(textOf(form, F.placeOfBirth), "Example City, Iowa");
    assert.equal(textOf(form, F.mailingAddress), "100 Sample Street");
    assert.equal(textOf(form, F.city), "Example City");
    assert.equal(textOf(form, F.state), "IA");
    assert.equal(textOf(form, F.zip), "50000");
    assert.equal(textOf(form, F.homePhone), "515-555-0100");
    assert.equal(textOf(form, F.cellPhone), "515-555-0199");
    assert.equal(textOf(form, F.email), "jose.public@example.com");
    assert.equal(textOf(form, F.supremeBeingYes), "X");
    assert.equal(textOf(form, F.supremeBeingNo), "");
    assert.equal(textOf(form, F.iowaSince), "6/1/2018");
    assert.equal(textOf(form, F.prevCity), "Sampletown");
    assert.equal(textOf(form, F.prevState), "NE");
    assert.equal(textOf(form, F.spouseName), "Ada Public");
    assert.equal(textOf(form, F.minorChildren), "Nora 8, Miles 5");
    assert.equal(textOf(form, F.spouseOrChildrenContinuation), "");
    assert.equal(textOf(form, F.convictionYes), "");
    assert.equal(textOf(form, F.convictionNo), "X");
    assert.equal(textOf(form, F.convictionExplain), "");
    assert.equal(textOf(form, F.convictionContinuation), "");
    assert.equal(textOf(form, F.backgroundYes), "X");
    assert.equal(textOf(form, F.backgroundNo), "");
    assert.equal(textOf(form, F.priorPetitionYes), "X");
    assert.equal(textOf(form, F.priorPetitionNo), "");
    assert.equal(textOf(form, F.priorLodgeName).trim(), "Sample");
    assert.match(textOf(form, F.priorLodgeName), /^\s+Sample$/);
    assert.equal(textOf(form, F.priorLodgeNumber), "9");
    assert.equal(textOf(form, F.priorLodgeLocation), "Oldtown, NE");
    assert.equal(textOf(form, F.priorPetitionDate), "3/4/2010 (not rejected)");
    assert.equal(textOf(form, F.occupation), "Cabinetmaker");
    assert.equal(textOf(form, F.employer), "Example Workshop");
    assert.equal(textOf(form, F.employerAddress), "200 Sample Street Example City, IA 50000");
    assert.equal(textOf(form, F.reference1), "Ann Example, 1 North St, Example City, IA");
    assert.equal(textOf(form, F.reference2), "Ben Example, 2 South St, Example City, IA");
    assert.equal(textOf(form, F.reference3), "Cara Example, 3 East St, Example City, IA");
    assert.equal(textOf(form, F.date), "12/12/2026");

    const values = form.getFields().map((field) =>
      field instanceof PDFTextField ? field.getText() || "" : "",
    );
    assert.equal(values.includes(sampleAnswers.signature), false);
  });

  it("leaves the fee blank when the petitioner entered zero, even if a default fee exists", async () => {
    const form = await filledForm({ ...sampleAnswers, fee_enclosed: "0" }, 20000);
    assert.equal(textOf(form, F.feeEnclosed), "");
  });

  it("uses feeCents when the answers do not include a fee", async () => {
    const answers = { ...sampleAnswers };
    delete answers.fee_enclosed;
    const form = await filledForm(answers, 5050);
    assert.equal(textOf(form, F.feeEnclosed), "50.50");
  });

  it("marks No and leaves prior-lodge blanks empty when there was no prior petition", async () => {
    const form = await filledForm({
      ...sampleAnswers,
      prior_petition: "no",
      prior_lodge_name: "Should Stay Blank",
      prior_rejected: "yes",
    });
    assert.equal(textOf(form, F.priorPetitionYes), "");
    assert.equal(textOf(form, F.priorPetitionNo), "X");
    assert.equal(textOf(form, F.priorLodgeName), "");
    assert.equal(textOf(form, F.priorLodgeNumber), "");
    assert.equal(textOf(form, F.priorLodgeLocation), "");
    assert.equal(textOf(form, F.priorPetitionDate), "");
  });

  it("does not add a not-rejected note when the prior petition was rejected", async () => {
    const form = await filledForm({ ...sampleAnswers, prior_rejected: "yes" });
    assert.equal(textOf(form, F.priorPetitionDate), "3/4/2010");
    assert.equal(textOf(form, F.priorPetitionDate).includes("not rejected"), false);
  });

  it("splits children and a conviction explanation onto the continuation lines", async () => {
    const children = Array.from({ length: 24 }, (_, i) => `Child${i} ${i + 1}`).join(", ");
    const explain = Array.from({ length: 18 }, (_, i) => `Offense detail number ${i + 1}.`).join(" ");
    const form = await filledForm({
      ...sampleAnswers,
      wife_name: "Ada Public",
      minor_children: children,
      conviction: "yes",
      conviction_explain: explain,
    });
    assert.equal(textOf(form, F.convictionYes), "X");
    assert.equal(textOf(form, F.convictionNo), "");
    const childLine = textOf(form, F.minorChildren);
    const childMore = textOf(form, F.spouseOrChildrenContinuation);
    assert.ok(childLine.length > 0);
    assert.ok(children.startsWith(childLine));
    assert.ok(childMore.length > 10);
    assert.ok(children.includes(childMore.replace(/\.\.\.$/, "").trim()));
    const explainLine = textOf(form, F.convictionExplain);
    const explainMore = textOf(form, F.convictionContinuation);
    assert.match(explainLine, /^\s+\S/);
    assert.ok(explain.startsWith(explainLine.trim()));
    assert.ok(explainMore.length > 10);
    assert.ok(
      explain.includes(explainMore.replace(/\.\.\.$/, "").trim()) || explainMore.endsWith("..."),
    );
    const joined = `${childLine} ${childMore}`.replace(/\.\.\.$/, "");
    assert.ok(joined.length < children.length + 8);
  });

  it("uses the generic residency date when the Iowa date is absent", async () => {
    const form = await filledForm({
      first_name: "Ann",
      last_name: "Example",
      resided_since: "2020-02-03",
      supreme_being: "no",
      background_check: "no",
    });
    assert.equal(textOf(form, F.iowaSince), "2/3/2020");
    assert.equal(textOf(form, F.supremeBeingNo), "X");
    assert.equal(textOf(form, F.backgroundNo), "X");
    assert.equal(textOf(form, F.firstName), "Ann");
  });
});
