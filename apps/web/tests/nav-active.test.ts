import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { navItemIsActive, normalizeNavPath } from "../src/lib/nav-active";

describe("normalizeNavPath", () => {
  it("treats empty values as home", () => {
    assert.equal(normalizeNavPath(""), "/");
    assert.equal(normalizeNavPath("   "), "/");
  });
  it("strips a trailing slash except on home, and drops query or hash", () => {
    assert.equal(normalizeNavPath("/"), "/");
    assert.equal(normalizeNavPath("/calendar/"), "/calendar");
    assert.equal(normalizeNavPath("/calendar/?x=1#top"), "/calendar");
    assert.equal(normalizeNavPath("calendar"), "/calendar");
  });
});

describe("navItemIsActive", () => {
  it("matches home only on the exact home path", () => {
    assert.equal(navItemIsActive("/", "/"), true);
    assert.equal(navItemIsActive("/", ""), true);
    assert.equal(navItemIsActive("/", "/history"), false);
    assert.equal(navItemIsActive("/", "/calendar/events"), false);
  });

  it("matches a nav item on itself and on nested paths", () => {
    assert.equal(navItemIsActive("/calendar", "/calendar"), true);
    assert.equal(navItemIsActive("/calendar", "/calendar/"), true);
    assert.equal(navItemIsActive("/calendar", "/calendar/events"), true);
    assert.equal(navItemIsActive("/calendar", "/calendar/2026/11"), true);
    assert.equal(navItemIsActive("/p/bylaws", "/p/bylaws"), true);
    assert.equal(navItemIsActive("/p/bylaws", "/p/bylaws/history"), true);
  });

  it("does not match a sibling path that only shares a prefix", () => {
    assert.equal(navItemIsActive("/history", "/history-of-the-lodge"), false);
    assert.equal(navItemIsActive("/p/bylaws", "/p/bylaws-old"), false);
    assert.equal(navItemIsActive("/calendar", "/calendars"), false);
    assert.equal(navItemIsActive("/officers", "/portal/officers"), false);
    assert.equal(navItemIsActive("/join", "/"), false);
    assert.equal(navItemIsActive("/portal", "/"), false);
  });

  it("treats Members (/portal) as current on portal subpages", () => {
    assert.equal(navItemIsActive("/portal", "/portal"), true);
    assert.equal(navItemIsActive("/portal", "/portal/past-masters"), true);
  });
});

describe("nav current-page styles", () => {
  const css = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../src/app/globals.css"),
    "utf8",
  );

  it("underlines the current nav link in the theme accent (gold)", () => {
    assert.match(css, /\.nav a\[aria-current="page"\]/);
    assert.match(css, /\.nav a\.is-active/);
    assert.match(css, /text-decoration-color:\s*var\(--accent\)/);
    if (css.includes('data-theme="celestial"')) {
      assert.match(
        css,
        /\[data-theme="celestial"\][\s\S]*\.nav a\[aria-current="page"\][\s\S]*text-decoration-color:\s*#d4af37/,
      );
    }
  });
});
