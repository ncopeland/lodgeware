import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NextRequest } from "next/server";
import { middleware } from "../src/middleware.ts";
import { SECURITY_HEADERS } from "../src/lib/security-headers.ts";
import { overlayField, parsePetitionOverlays } from "../src/lib/petition-overlays.ts";
import {
  addPageSection,
  canUsePageEditMode,
  composeImageCredit,
  confirmRegionDraft,
  deletePageSection,
  joinPageSections,
  movePageSection,
  openRegionDraft,
  parseRegionKey,
  previewRegion,
  publicRegion,
  safeEditReturn,
  saveRegionDraftState,
  splitPageSections,
  visibleCredit,
} from "../src/lib/site-regions.ts";

describe("page edit mode is settings officers only", () => {
  it("allows the Worshipful Master, Secretary, and admin", () => {
    for (const role of ["wm", "secretary", "admin"]) {
      assert.equal(canUsePageEditMode(role), true);
    }
  });

  it("refuses members and officers who cannot change settings", () => {
    for (const role of [null, undefined, "", "member", "officer", "sw", "jw", "treasurer", "sd", "jd"]) {
      assert.equal(canUsePageEditMode(role), false);
    }
  });

  it("lets a granted member edit and still refuses that member after the grant is off", () => {
    assert.equal(canUsePageEditMode("member", true), true);
    assert.equal(canUsePageEditMode("member", false), false);
    assert.equal(canUsePageEditMode("treasurer", true), true);
  });
});

describe("a draft stays unpublished until confirm", () => {
  it("save does not replace the public text", () => {
    const opened = openRegionDraft("Saved intro");
    const saved = saveRegionDraftState(opened, "Draft intro");
    assert.equal(saved.confirmed, false);
    assert.equal(publicRegion(saved), "Saved intro");
    assert.equal(previewRegion(saved), "Draft intro");
    assert.equal(confirmRegionDraft(saved, false), null);
    assert.equal(publicRegion(saved), "Saved intro");
    assert.equal(confirmRegionDraft(saved, true), "Draft intro");
    assert.equal(opened.published, "Saved intro");
  });
});

describe("content page sections do not create a page", () => {
  it("adds, moves, and deletes sections inside one markdown body", () => {
    const original = "Intro paragraph.\n\n## First\n\nAlpha\n\n## Second\n\nBeta";
    const sections = splitPageSections(original);
    assert.equal(sections.length, 3);
    assert.equal(sections[0].heading, "");
    const added = addPageSection(sections);
    assert.equal(added.length, 4);
    assert.equal(added[3].heading, "New section");
    const joined = joinPageSections(added);
    assert.match(joined, /## New section/);
    assert.equal(joined.includes("/p/"), false);
    const moved = movePageSection(added, 3, "up");
    assert.equal(moved[2].heading, "New section");
    const removed = deletePageSection(moved, 2);
    assert.equal(removed.some((section) => section.heading === "New section"), false);
    assert.equal(deletePageSection([{ heading: "", body: "Only" }], 0).length, 1);
    const ref = parseRegionKey("page:history");
    assert.equal(ref?.kind, "page");
    assert.equal(parseRegionKey("page:bad slug"), null);
    assert.equal(parseRegionKey("page:x"), null);
  });
});

describe("public pages keep their existing keys", () => {
  it("accepts petition overlays, pictures, extra blocks, and a new gallery photo", () => {
    assert.equal(parseRegionKey("join:petitionOverlays")?.kind, "pageCopy");
    assert.equal(parseRegionKey("home:heroPicture")?.kind, "imageBundle");
    assert.equal(parseRegionKey("visit:locationPicture")?.kind, "imageBundle");
    assert.equal(parseRegionKey("blocks:calendar")?.kind, "pageCopy");
    assert.equal(parseRegionKey("gallery:new")?.kind, "galleryAdd");
    const overlays = parsePetitionOverlays(JSON.stringify({
      submitLabel: "Send petition",
      fields: { full_name: { label: "Your name", help: "As it should appear" } },
    }));
    const field = overlayField(
      { name: "full_name", label: "Full name", type: "text", required: true },
      overlays,
    );
    assert.equal(field.name, "full_name");
    assert.equal(field.label, "Your name");
    assert.equal(field.help, "As it should appear");
  });
});

describe("image credits hide the raw URL", () => {
  it("keeps a short description, source name, and date", () => {
    const credit = composeImageCredit({
      description: "Stated meeting photo",
      sourceLabel: "Lodge archive",
      sourceUrl: "https://archive.example/photo",
      date: "2026-12-01",
    });
    assert.equal(credit.caption.includes("http"), false);
    assert.equal(credit.visible.includes("http"), false);
    assert.match(credit.visible, /Stated meeting photo/);
    assert.match(credit.visible, /Lodge archive/);
    assert.match(credit.visible, /December 1, 2026/);
    assert.equal(credit.href, "https://archive.example/photo");
    assert.match(credit.attribution, /https:\/\/archive\.example\/photo$/);
    assert.equal(visibleCredit(credit.attribution, credit.caption).includes("http"), false);
  });
});

describe("edit mode responses stay private", () => {
  it("sets one robots header and does not add a second CSP or Permissions-Policy", async () => {
    process.env.NEXTAUTH_SECRET = process.env.NEXTAUTH_SECRET || "site-regions-test-secret";
    process.env.NEXTAUTH_URL = "https://lodge.example";
    const req = new NextRequest(new URL("/history", "http://localhost:3047"), {
      headers: { cookie: "lw-site-edit=edit" },
    });
    const res = await middleware(req);
    assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
    const csp = SECURITY_HEADERS.filter((header) => header.key === "Content-Security-Policy");
    const policy = SECURITY_HEADERS.filter((header) => header.key === "Permissions-Policy");
    assert.equal(csp.length, 1);
    assert.equal(policy.length, 1);
    assert.equal(res.headers.get("content-security-policy"), csp[0].value);
    assert.equal(res.headers.get("permissions-policy"), policy[0].value);
    assert.equal((res.headers.get("content-security-policy") ?? "").includes("unsafe-eval"), false);
    assert.equal(safeEditReturn("https://evil.example"), "/");
    assert.equal(safeEditReturn("/history"), "/history");
  });
});
