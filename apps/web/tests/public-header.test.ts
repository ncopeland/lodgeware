import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const css = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../src/app/globals.css"),
  "utf8",
);

function mediaBlocks(query: string): string[] {
  const needle = `@media ${query} {`;
  const blocks: string[] = [];
  let from = 0;
  while (from < css.length) {
    const start = css.indexOf(needle, from);
    if (start < 0) break;
    let depth = 0;
    for (let i = start; i < css.length; i++) {
      const ch = css[i];
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          blocks.push(css.slice(start, i + 1));
          from = i + 1;
          break;
        }
      }
    }
    if (depth !== 0) break;
  }
  return blocks;
}

describe("public header desktop row", () => {
  const desktop = mediaBlocks("(min-width: 861px)").join("\n");
  const upTo1080 = mediaBlocks("(min-width: 861px) and (max-width: 1080px)").join("\n");
  const upTo960 = mediaBlocks("(min-width: 861px) and (max-width: 960px)").join("\n");

  it("keeps the header and nav on one row from 861px up", () => {
    assert.match(desktop, /\.header-inner\s*\{[^}]*flex-wrap:\s*nowrap/);
    assert.match(desktop, /\.nav\s*\{[^}]*flex-wrap:\s*nowrap/);
    assert.match(desktop, /\.nav\s*\{[^}]*flex:\s*0\s+0\s+auto/);
    assert.match(desktop, /\.brand\s*\{[^}]*flex:\s*0\s+1\s+auto/);
    assert.match(desktop, /\.brand\s*\{[^}]*min-width:\s*0/);
    assert.match(css, /\.brand > span\s*\{[^}]*min-width:\s*0/);
    assert.match(desktop, /\.brand strong|\.brand em/);
    assert.match(
      desktop,
      /\.nav a,\s*\.nav-more > summary\s*\{[^}]*white-space:\s*nowrap/,
    );
    assert.match(
      desktop,
      /\.nav a,\s*\.nav-more > summary\s*\{[^}]*flex:\s*0\s+0\s+auto/,
    );
  });

  it("tightens gaps and type on narrow desktops without shrinking nav unreadably", () => {
    assert.match(upTo1080, /\.nav\s*\{[^}]*font-size:\s*0\.84rem/);
    assert.match(upTo960, /\.nav\s*\{[^}]*font-size:\s*0\.79rem/);
    assert.doesNotMatch(upTo960, /font-size:\s*0\.7[0-8]rem/);
    assert.doesNotMatch(desktop, /font-size:\s*0\.[0-6]/);
  });

  it("does not apply the one-row desktop rules below the phone breakpoint", () => {
    const phone = mediaBlocks("(max-width: 860px)").join("\n");
    assert.doesNotMatch(phone, /flex-wrap:\s*nowrap/);
    assert.match(phone, /\.nav-toggle\s*\{\s*display:\s*inline-flex;\s*\}/);
    assert.match(phone, /\.nav\.is-open\s*\{\s*display:\s*flex;\s*\}/);
    assert.match(phone, /\.nav\s*\{[^}]*max-height:\s*calc\(100dvh - 6rem\)/);
    assert.match(phone, /overflow-y:\s*auto/);
  });
});

describe("archive sheet rules", () => {
  it("leaves the archive-sheet link rule unchanged", () => {
    assert.match(css, /\.archive-sheet a \{ display: block; line-height: 0; \}/);
    assert.doesNotMatch(css, /\.archive-sheet > a/);
  });
});
