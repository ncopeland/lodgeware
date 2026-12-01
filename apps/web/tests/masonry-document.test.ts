import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { confirmRegionDraft, openRegionDraft, previewRegion, publicRegion, saveRegionDraftState } from "../src/lib/site-regions.ts";
import {
  addMasonryBlock,
  addMasonrySlide,
  initialMasonryDoc,
  masonryCredit,
  masonryDocSummary,
  masonryDocumentFromStored,
  masonryForVisitors,
  moveMasonryBlock,
  moveMasonrySlide,
  parseMasonryDoc,
  removeMasonryBlock,
  removeMasonrySlide,
  serializeMasonryDoc,
  updateMasonrySlide,
  type MasonryDoc,
  type MasonrySlideshowBlock,
} from "../src/lib/masonry-document.ts";

const MARKDOWN = "Intro paragraph.\n\n## Degrees\n\nThree degrees.";

function seed() {
  return initialMasonryDoc({
    markdown: MARKDOWN,
    tiles: [{ src: "/api/media/gallery/lodge-room.jpg", alt: "Lodge room", title: "The lodge room" }],
    petition: {
      before: "Ready to take the next step?",
      label: "Petition Example Lodge No. 1",
      href: "/join",
    },
    jurisdiction: {
      before: "Learn more from the",
      label: "Grand Lodge",
      href: "https://example.org/masonry",
    },
  });
}

function slideshow(doc: MasonryDoc): MasonrySlideshowBlock {
  const block = doc.blocks.find((item) => item.type === "slideshow");
  assert.ok(block && block.type === "slideshow");
  return block;
}

describe("existing Masonry content is the first blocks and slides", () => {
  it("keeps the text, the photo, and the closing links", () => {
    const doc = seed();
    const text = doc.blocks.filter((block) => block.type === "text");
    assert.equal(text.length, 2);
    assert.equal(text[0].type === "text" && text[0].body, "Intro paragraph.");
    assert.equal(text[1].type === "text" && text[1].heading, "Degrees");
    const slides = slideshow(doc).slides;
    assert.equal(slides.length, 1);
    assert.equal(slides[0].image, "/api/media/gallery/lodge-room.jpg");
    assert.equal(slides[0].alt, "Lodge room");
    assert.equal(slides[0].title, "The lodge room");
    const links = doc.blocks.filter((block) => block.type === "link");
    assert.equal(links.length, 2);
    assert.equal(links[0].type === "link" && links[0].label, "Petition Example Lodge No. 1");
    assert.equal(links[1].type === "link" && links[1].href, "https://example.org/masonry");
  });

  it("reads a saved document instead of rebuilding it from leftover markdown", () => {
    const saved = serializeMasonryDoc(seed());
    const again = masonryDocumentFromStored(saved, { markdown: "This should not replace the saved page." });
    assert.equal(again.blocks.some((block) => block.type === "text" && block.body.includes("should not replace")), false);
    assert.equal(slideshow(again).slides[0].title, "The lodge room");
  });
});

describe("blocks and slides can be added, removed, and reordered", () => {
  it("does not change the published document until confirm", () => {
    const published = seed();
    const show = slideshow(published);
    const without = removeMasonrySlide(published, show.id, show.slides[0].id);
    assert.equal(slideshow(published).slides.length, 1);
    assert.equal(slideshow(without).slides.length, 0);
    const added = addMasonrySlide(without, show.id);
    assert.equal(slideshow(added).slides[0].title, "New slide");
    const callout = addMasonryBlock(added, "callout", 1);
    assert.equal(callout.blocks[1].type, "callout");
    assert.equal(published.blocks[1].type === "text" && published.blocks[1].heading, "Degrees");
    const moved = moveMasonryBlock(callout, callout.blocks[1].id, "up");
    assert.equal(moved.blocks[0].type, "callout");
    assert.equal(callout.blocks[0].type, "text");
    const withTwo = addMasonrySlide(addMasonrySlide(published, show.id), show.id);
    const slides = slideshow(withTwo);
    const reordered = moveMasonrySlide(withTwo, slides.id, slides.slides[2].id, "up");
    assert.equal(slideshow(reordered).slides[1].id, slides.slides[2].id);
    assert.equal(slideshow(withTwo).slides[2].id, slides.slides[2].id);
    const removedBlock = removeMasonryBlock(published, show.id);
    assert.equal(removedBlock.blocks.some((block) => block.type === "slideshow"), false);
    assert.equal(published.blocks.some((block) => block.type === "slideshow"), true);

    const record = saveRegionDraftState(openRegionDraft(serializeMasonryDoc(published)), serializeMasonryDoc(without));
    assert.equal(publicRegion(record).includes("lodge-room.jpg"), true);
    assert.equal(previewRegion(record).includes("lodge-room.jpg"), false);
    assert.equal(confirmRegionDraft(record, false), null);
    assert.equal(publicRegion(record).includes("lodge-room.jpg"), true);
    const confirmed = confirmRegionDraft(record, true);
    assert.equal(typeof confirmed === "string" && confirmed.includes("lodge-room.jpg"), false);
  });
});

describe("slide images and credits stay safe", () => {
  it("drops unsafe addresses and hides the raw credit URL", () => {
    const doc = seed();
    const show = slideshow(doc);
    const slide = show.slides[0];
    const edited = updateMasonrySlide(doc, show.id, slide.id, {
      image: "https://evil.test/photo.jpg",
      creditLabel: "Lodge archive",
      creditUrl: "javascript:alert(1)",
      creditDate: "2024-03-05",
      alt: "Stated meeting",
    });
    const saved = parseMasonryDoc(serializeMasonryDoc(edited));
    assert.ok(saved);
    const next = slideshow(saved).slides[0];
    assert.equal(next.image, "");
    assert.equal(next.creditUrl, "");
    const linked = updateMasonrySlide(saved, show.id, slide.id, {
      image: `pending:${slide.id}`,
      creditUrl: "https://archive.example/photo",
    });
    const credit = masonryCredit(slideshow(linked).slides[0]);
    assert.equal(credit.visible.includes("https://"), false);
    assert.equal(credit.visible.includes("javascript:"), false);
    assert.equal(credit.sourceLabel, "Lodge archive");
    assert.equal(credit.dateLabel, "March 5, 2024");
    assert.equal(credit.href, "https://archive.example/photo");
    assert.equal(masonryForVisitors(linked).blocks.find((block) => block.type === "slideshow")?.type === "slideshow"
      ? slideshow(masonryForVisitors(linked)).slides[0].image
      : "missing", "");
    assert.equal(slideshow(linked).slides[0].image, `pending:${slide.id}`);
    const summary = masonryDocSummary(serializeMasonryDoc(linked));
    assert.match(summary ?? "", /Slideshow, 1 slide/);
    assert.equal((summary ?? "").includes("https://archive.example"), false);
  });
});

describe("Masonry editor colors follow the theme", () => {
  it("uses theme variables for blocks, callouts, and buttons", () => {
    const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
    const section = css.slice(css.indexOf(".masonry-page"));
    assert.ok(section.length > 0);
    assert.match(section, /\.masonry-block\s*\{[^}]*outline:\s*1px dashed var\(--accent\)/);
    assert.match(section, /\.masonry-callout\s*\{[^}]*var\(--accent\)/);
    assert.match(section, /\.masonry-callout\s*\{[^}]*var\(--paper\)/);
    assert.match(section, /\.masonry-save\s*\{[^}]*background:\s*var\(--primary\)/);
    assert.match(section, /\.masonry-save\s*\{[^}]*color:\s*var\(--paper\)/);
    assert.equal(section.includes("#b8973a"), false);
    assert.equal(section.includes("#1a2744"), false);
  });
});
