import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  draftDiffersFromSaved,
  pageDraftKey,
  parsePageDraft,
  serializePageDraft,
} from "../src/lib/page-draft";

describe("pageDraftKey", () => {
  it("scopes drafts by page slug", () => {
    assert.equal(pageDraftKey("history"), "lodgeware:page-draft:history");
    assert.equal(pageDraftKey("what-is-masonry"), "lodgeware:page-draft:what-is-masonry");
  });
});

describe("parsePageDraft", () => {
  it("round-trips title and body", () => {
    const raw = serializePageDraft({
      title: "Lodge History",
      body: "In 2026, Example Lodge celebrated its 25th anniversary.",
      savedAt: 123,
    });
    const draft = parsePageDraft(raw);
    assert.deepEqual(draft, {
      title: "Lodge History",
      body: "In 2026, Example Lodge celebrated its 25th anniversary.",
      savedAt: 123,
    });
  });

  it("rejects missing or malformed values", () => {
    assert.equal(parsePageDraft(null), null);
    assert.equal(parsePageDraft(""), null);
    assert.equal(parsePageDraft("{"), null);
    assert.equal(parsePageDraft(JSON.stringify({ title: 1, body: "x" })), null);
  });
});

describe("draftDiffersFromSaved", () => {
  const saved = { title: "Lodge History", body: "Original." };
  it("is true when the draft text differs from the saved page", () => {
    assert.equal(draftDiffersFromSaved({ title: saved.title, body: "Changed." }, saved), true);
  });
  it("is false when the draft matches the saved page", () => {
    assert.equal(draftDiffersFromSaved(saved, saved), false);
  });
});
