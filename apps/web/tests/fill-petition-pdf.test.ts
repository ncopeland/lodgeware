import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { PDFDocument } from "pdf-lib";
import {
  feeEnclosedText,
  fillPetitionPdf,
  IOWA_FORM_8_PDF_FIELDS,
  lodgeNameForForm8,
  petitionDownloadName,
  safePetitionTemplatePath,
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
  });
});
