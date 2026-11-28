import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { safeFacebookUrl, safePublicImageSrc, showInlineFacebookLink, telHref } from "../src/lib/public-copy";

describe("safeFacebookUrl", () => {
  it("accepts https Facebook URLs", () => {
    assert.equal(
      safeFacebookUrl("https://www.facebook.com/ExampleLodge/"),
      "https://www.facebook.com/ExampleLodge/",
    );
  });
  it("rejects non-Facebook and non-https URLs", () => {
    assert.equal(safeFacebookUrl("http://www.facebook.com/ExampleLodge/"), null);
    assert.equal(safeFacebookUrl("https://example.com/"), null);
    assert.equal(safeFacebookUrl("javascript:alert(1)"), null);
    assert.equal(safeFacebookUrl(""), null);
    assert.equal(safeFacebookUrl(undefined), null);
  });
});

describe("telHref", () => {
  it("adds +1 for a 10-digit US number", () => {
    assert.equal(telHref("555-010-0042"), "tel:+15550100042");
  });
  it("preserves an explicit country code", () => {
    assert.equal(telHref("+1 555 010 0042"), "tel:+15550100042");
  });
});

describe("safePublicImageSrc", () => {
  it("accepts a root-relative media path", () => {
    assert.equal(
      safePublicImageSrc("/api/media/site/officers-hero.jpg"),
      "/api/media/site/officers-hero.jpg",
    );
  });
  it("rejects unsafe or remote URLs", () => {
    assert.equal(safePublicImageSrc("https://example.com/x.jpg"), null);
    assert.equal(safePublicImageSrc("//evil.example/x.jpg"), null);
    assert.equal(safePublicImageSrc("/api/media/../.env"), null);
    assert.equal(safePublicImageSrc("javascript:alert(1)"), null);
    assert.equal(safePublicImageSrc(""), null);
  });
});

describe("showInlineFacebookLink", () => {
  const url = "https://www.facebook.com/ExampleLodge/";
  it("hides the intro text link when facebookLinkText is an explicit empty string", () => {
    assert.equal(showInlineFacebookLink(url, ""), false);
    assert.equal(showInlineFacebookLink(url, "   "), false);
  });
  it("shows the intro text link when a label is set, or when the label is omitted", () => {
    assert.equal(showInlineFacebookLink(url, "Find Example Lodge on Facebook"), true);
    assert.equal(showInlineFacebookLink(url, undefined), true);
    assert.equal(showInlineFacebookLink(url, null), true);
  });
  it("hides the intro text link when there is no Facebook URL", () => {
    assert.equal(showInlineFacebookLink(null, "Find Example Lodge on Facebook"), false);
    assert.equal(showInlineFacebookLink("", "Find Example Lodge on Facebook"), false);
  });
});
