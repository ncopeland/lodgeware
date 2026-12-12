import assert from "node:assert/strict";
import { describe, it, afterEach } from "node:test";
import {
  filledPetitionPdfUrl,
  isPetitionPdfTokenShape,
  isSafeFilledPetitionPdfHref,
} from "../src/lib/petition-pdf-link";
import {
  mintPetitionPdfToken,
  PETITION_PDF_TOKEN_TTL_SEC,
  verifyPetitionPdfToken,
} from "../src/lib/petition-pdf-token";

const previousSecret = process.env.NEXTAUTH_SECRET;

afterEach(() => {
  if (previousSecret === undefined) delete process.env.NEXTAUTH_SECRET;
  else process.env.NEXTAUTH_SECRET = previousSecret;
});

describe("petition PDF token", () => {
  const submissionId = "cm5petition000000000001";

  it("mints an unguessable expiring token and rejects tampering", () => {
    process.env.NEXTAUTH_SECRET = "test-secret-petition-pdf";
    assert.equal(mintPetitionPdfToken("1"), null);
    assert.equal(mintPetitionPdfToken("short"), null);

    const now = Date.UTC(2026, 11, 12, 12, 0, 0);
    const token = mintPetitionPdfToken(submissionId, now);
    assert.ok(token);
    assert.equal(isPetitionPdfTokenShape(token), true);
    assert.equal(token.split(".").length, 3);
    assert.equal(token.includes(submissionId), true);

    const ok = verifyPetitionPdfToken(token, now + 1000);
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.submissionId, submissionId);
      assert.equal(ok.exp, Math.floor(now / 1000) + PETITION_PDF_TOKEN_TTL_SEC);
    }

    const href = filledPetitionPdfUrl(token);
    assert.equal(href.startsWith("/api/petition/pdf/filled?t="), true);
    assert.equal(isSafeFilledPetitionPdfHref(href), true);
    assert.equal(href.includes("://"), false);

    const tampered = `${token.slice(0, -1)}${token.endsWith("a") ? "b" : "a"}`;
    assert.equal(verifyPetitionPdfToken(tampered, now).ok, false);

    const [, exp, sig] = token.split(".");
    const swapped = `cm5petition000000000002.${exp}.${sig}`;
    assert.equal(verifyPetitionPdfToken(swapped, now).ok, false);

    process.env.NEXTAUTH_SECRET = "other-secret";
    assert.equal(verifyPetitionPdfToken(token, now).ok, false);
    process.env.NEXTAUTH_SECRET = "test-secret-petition-pdf";
    assert.equal(verifyPetitionPdfToken(token, now).ok, true);

    const stale = mintPetitionPdfToken(submissionId, now - 40 * 24 * 60 * 60 * 1000);
    assert.ok(stale);
    const expired = verifyPetitionPdfToken(stale, now);
    assert.deepEqual(expired, { ok: false, reason: "expired" });
    assert.deepEqual(verifyPetitionPdfToken("not-a-token", now), { ok: false, reason: "malformed" });
    assert.equal(verifyPetitionPdfToken(submissionId, now).ok, false);
  });

  it("refuses to treat an outside URL as the prefilled PDF link", () => {
    assert.equal(isSafeFilledPetitionPdfHref("https://evil.example/api/petition/pdf/filled?t=abc"), false);
    assert.equal(isSafeFilledPetitionPdfHref("//evil.example/api/petition/pdf/filled?t=abc"), false);
    assert.equal(isSafeFilledPetitionPdfHref("/api/petition/pdf/filled?t=nope"), false);
    assert.equal(isSafeFilledPetitionPdfHref("/api/petition/pdf?t=cm5petition000000000001.1.abcdef"), false);
  });
});