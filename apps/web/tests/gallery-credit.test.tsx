import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { GalleryFigureText, PhotoCredit } from "../src/components/GalleryCredit.tsx";
import {
  galleryCaptionForDisplay,
  parseGalleryAttribution,
  renderLinkedAttributionHtml,
} from "../src/lib/gallery-credit.ts";
import { galleryNewestFirst } from "../src/lib/gallery.ts";

const FB =
  "https://www.facebook.com/grandlodgeofiowa/posts/pfbid02abc";
const CREDIT = `Photos: Grand Lodge of Iowa, A.F. & A.M. on Facebook. ${FB}`;
const CAPTION = `Brothers at refreshment after the installation. ${CREDIT}`;

function legacyFigure(
  title: string,
  caption: string | null,
  attribution: string | null,
) {
  return (
    <figcaption>
      <strong>{title}</strong>
      <br />
      {caption}
      {attribution ? (
        <>
          <br />
          <span className="tiny muted">{attribution}</span>
        </>
      ) : null}
    </figcaption>
  );
}

test("credits with no URL render exactly as stored", () => {
  const samples: Array<{ caption: string | null; attribution: string | null }> = [
    { caption: "Historic temple exterior", attribution: "example-lodge.org Pictures page" },
    {
      caption: "  Note with https://example.com/not-a-credit  ",
      attribution: "Example Lodge Facebook, October 4, 2019",
    },
    { caption: null, attribution: "Internet Archive, lodge scan" },
    { caption: "Officers", attribution: null },
    { caption: "Spaced", attribution: "  old website credit  " },
  ];
  for (const sample of samples) {
    assert.equal(parseGalleryAttribution(sample.attribution).linked, false);
    assert.equal(
      galleryCaptionForDisplay(sample.caption, sample.attribution),
      sample.caption,
    );
    assert.equal(renderLinkedAttributionHtml(sample.attribution), null);
    const title = "Lodge officers";
    assert.equal(
      renderToStaticMarkup(
        <GalleryFigureText
          title={title}
          caption={sample.caption}
          attribution={sample.attribution}
        />,
      ),
      renderToStaticMarkup(
        legacyFigure(title, sample.caption, sample.attribution),
      ),
    );
  }
});

test("a trailing source URL becomes a link and is not shown as text", () => {
  const html = renderToStaticMarkup(
    <GalleryFigureText
      title="Installation"
      caption={CAPTION}
      attribution={CREDIT}
    />,
  );
  const text = html.replace(/<[^>]+>/g, " ");
  assert.equal(
    html,
    `<figcaption><strong>Installation</strong><br/>Brothers at refreshment after the installation.<br/><span class="tiny muted"><a href="${FB}" target="_blank" rel="noopener noreferrer">Grand Lodge of Iowa, A.F. &amp; A.M. on Facebook</a></span></figcaption>`,
  );
  assert.doesNotMatch(text, /https?:\/\//);
  assert.doesNotMatch(text, /pfbid/);
  assert.doesNotMatch(html, />https?:\/\//);
  assert.match(html, new RegExp(`href="${FB.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.equal(renderLinkedAttributionHtml(CREDIT), html.match(/<a [^>]*>[^<]*<\/a>/)?.[0]);
});

test("source text before a URL is the link, with or without a separating period", () => {
  for (const attribution of [
    "Newton Lodge #59 on Facebook. https://www.facebook.com/newtonlodge/posts/1",
    "Newton Lodge #59 on Facebook https://www.facebook.com/newtonlodge/posts/1",
  ]) {
    const parsed = parseGalleryAttribution(attribution);
    assert.equal(parsed.linked, true);
    if (!parsed.linked) continue;
    assert.equal(parsed.label, "Newton Lodge #59 on Facebook");
    assert.equal(parsed.date, null);
    assert.equal(
      parsed.href,
      "https://www.facebook.com/newtonlodge/posts/1",
    );
  }
});

test("a date already written on the credit stays beside the link", () => {
  const attribution =
    "Newton Lodge #59 on Facebook, December 30, 2025 https://www.facebook.com/newtonlodge/posts/1";
  const html = renderToStaticMarkup(
    <GalleryFigureText title="Dinner" caption="Short note" attribution={attribution} />,
  );
  assert.equal(
    html,
    '<figcaption><strong>Dinner</strong><br/>Short note<br/><span class="tiny muted"><a href="https://www.facebook.com/newtonlodge/posts/1" target="_blank" rel="noopener noreferrer">Newton Lodge #59 on Facebook</a>, December 30, 2025</span></figcaption>',
  );
  assert.equal(
    galleryCaptionForDisplay("Short note", attribution),
    "Short note",
  );
});

test("a date written after Photos: stays beside the source link", () => {
  const attribution =
    "Photos: Newton Lodge #59 on Facebook, December 30, 2025. https://www.facebook.com/newtonlodge/posts/1";
  const parsed = parseGalleryAttribution(attribution);
  assert.equal(parsed.linked, true);
  if (!parsed.linked) return;
  assert.equal(parsed.label, "Newton Lodge #59 on Facebook");
  assert.equal(parsed.date, "December 30, 2025");
  assert.equal(
    galleryCaptionForDisplay(
      `Dinner in the hall.\n\n${attribution}`,
      attribution,
    ),
    "Dinner in the hall.",
  );
});

test("a caption that is only the credit does not repeat the URL", () => {
  const html = renderToStaticMarkup(
    <GalleryFigureText title="Installation" caption={CREDIT} attribution={CREDIT} />,
  );
  const text = html.replace(/<[^>]+>/g, " ");
  assert.doesNotMatch(text, /https?:\/\//);
  assert.doesNotMatch(text, /Photos:/);
  assert.match(html, /Grand Lodge of Iowa, A\.F\. &amp; A\.M\. on Facebook/);
  assert.equal(
    html,
    `<figcaption><strong>Installation</strong><br/><span class="tiny muted"><a href="${FB}" target="_blank" rel="noopener noreferrer">Grand Lodge of Iowa, A.F. &amp; A.M. on Facebook</a></span></figcaption>`,
  );
});

test("other http(s) sources link the same way, and a bare URL uses the host", () => {
  const archive =
    "https://archive.org/details/newton-lodge-minutes";
  const html = renderLinkedAttributionHtml(`Lodge minutes scan. ${archive}`);
  assert.equal(
    html,
    `<a href="${archive}" target="_blank" rel="noopener noreferrer">Lodge minutes scan</a>`,
  );
  const bare = renderLinkedAttributionHtml(FB);
  assert.equal(
    bare,
    `<a href="${FB}" target="_blank" rel="noopener noreferrer">facebook.com</a>`,
  );
});

test("caption text that does not repeat the credit is kept as stored", () => {
  const caption = "  Just the description  ";
  const attribution = `Some source on Facebook. ${FB}`;
  assert.equal(galleryCaptionForDisplay(caption, attribution), caption);
});

test("query strings stay in the href and not in the visible credit", () => {
  const attribution = "Some source on Facebook. https://example.com/a?b=1&c=2";
  const html = renderLinkedAttributionHtml(attribution);
  assert.equal(
    html,
    '<a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">Some source on Facebook</a>',
  );
});

test("markup in a credit is escaped and only http(s) URLs are linked", () => {
  const html = renderLinkedAttributionHtml(
    'Source <img src=x onerror=alert(1)>. https://example.com/post',
  );
  assert.match(html ?? "", /Grand|Source &lt;img/);
  assert.match(html ?? "", /href="https:\/\/example\.com\/post"/);
  assert.doesNotMatch(html ?? "", /<img/);

  assert.equal(
    parseGalleryAttribution("Source. javascript:alert(1)").linked,
    false,
  );
  assert.equal(
    galleryCaptionForDisplay("Leave me", "Source. javascript:alert(1)"),
    "Leave me",
  );
});

const MD_DATE = `[Grand Lodge of Iowa on Facebook](${FB}), December 30, 2025`;
const LODGE_POST = "https://www.facebook.com/newtonlodge/posts/1";
const MD_PLAIN = `[Newton Lodge #59 on Facebook](${LODGE_POST})`;

function visibleText(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

test("markdown credit with a date links the source name and keeps the date", () => {
  const parsed = parseGalleryAttribution(MD_DATE);
  assert.equal(parsed.linked, true);
  if (!parsed.linked) return;
  assert.equal(parsed.label, "Grand Lodge of Iowa on Facebook");
  assert.equal(parsed.date, "December 30, 2025");
  assert.equal(parsed.href, FB);
  assert.equal(parsed.prefix, "");

  const html = renderToStaticMarkup(
    <GalleryFigureText
      title="Installation"
      caption={`Brothers at refreshment. ${MD_DATE}`}
      attribution={MD_DATE}
    />,
  );
  const text = visibleText(html);
  assert.equal(
    html,
    `<figcaption><strong>Installation</strong><br/>Brothers at refreshment.<br/><span class="tiny muted"><a href="${FB}" target="_blank" rel="noopener noreferrer">Grand Lodge of Iowa on Facebook</a>, December 30, 2025</span></figcaption>`,
  );
  assert.doesNotMatch(text, /https?:\/\//);
  assert.doesNotMatch(text, /\[|\]|\(/);
  assert.match(text, /December 30, 2025/);
  assert.doesNotMatch(parsed.label, /\[/);
});

test("markdown credit without a date links the source name only", () => {
  const html = renderToStaticMarkup(
    <GalleryFigureText title="Dinner" caption="Short note" attribution={MD_PLAIN} />,
  );
  assert.equal(
    html,
    `<figcaption><strong>Dinner</strong><br/>Short note<br/><span class="tiny muted"><a href="${LODGE_POST}" target="_blank" rel="noopener noreferrer">Newton Lodge #59 on Facebook</a></span></figcaption>`,
  );
  const text = visibleText(html);
  assert.doesNotMatch(text, /https?:\/\//);
  assert.doesNotMatch(text, /December/);
  assert.equal(renderLinkedAttributionHtml(MD_PLAIN), html.match(/<a [^>]*>[^<]*<\/a>/)?.[0]);
});

test("a markdown credit stored only in the caption still links", () => {
  const html = renderToStaticMarkup(
    <GalleryFigureText title="Installation" caption={MD_DATE} attribution={null} />,
  );
  const text = html.replace(/<[^>]+>/g, "");
  assert.match(html, new RegExp(`href="${FB.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
  assert.match(text, /Grand Lodge of Iowa on Facebook, December 30, 2025/);
  assert.doesNotMatch(text, /https?:\/\//);
  assert.doesNotMatch(html, />https?:\/\//);
});

test("home archive and hero captions link markdown and trailing URL credits", () => {
  const archiveDated = renderToStaticMarkup(<PhotoCredit text={MD_DATE} />);
  assert.equal(
    archiveDated,
    `<a href="${FB}" target="_blank" rel="noopener noreferrer">Grand Lodge of Iowa on Facebook</a>, December 30, 2025`,
  );
  assert.doesNotMatch(visibleText(archiveDated), /https?:\/\//);

  const archivePlain = renderToStaticMarkup(<PhotoCredit text={MD_PLAIN} />);
  assert.equal(
    archivePlain,
    `<a href="${LODGE_POST}" target="_blank" rel="noopener noreferrer">Newton Lodge #59 on Facebook</a>`,
  );
  assert.doesNotMatch(visibleText(archivePlain), /https?:\/\//);
  assert.doesNotMatch(visibleText(archivePlain), /\d{4}/);

  const trailing = `Grand Lodge of Iowa on Facebook. ${FB}`;
  const archiveTrailing = renderToStaticMarkup(<PhotoCredit text={trailing} />);
  assert.equal(
    archiveTrailing,
    `<a href="${FB}" target="_blank" rel="noopener noreferrer">Grand Lodge of Iowa on Facebook</a>`,
  );
  assert.doesNotMatch(visibleText(archiveTrailing), /https?:\/\//);

  const hero = renderToStaticMarkup(
    <PhotoCredit text={`The lodge hall. ${MD_PLAIN}`} />,
  );
  assert.match(hero, />Newton Lodge #59 on Facebook</);
  assert.match(visibleText(hero), /^The lodge hall\. Newton Lodge #59 on Facebook$/);
  assert.doesNotMatch(visibleText(hero), /https?:\/\//);

  assert.equal(
    renderToStaticMarkup(<PhotoCredit text="example-lodge.org Pictures page" />),
    "example-lodge.org Pictures page",
  );
});

test("archive photo link rule does not apply to caption credits", () => {
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.archive-sheet > a \{ display: block; line-height: 0; \}/);
  assert.doesNotMatch(css, /\.archive-sheet a \{/);
});

test("gallery sort key is still takenAt, then createdAt, then sortOrder", () => {
  assert.deepEqual(galleryNewestFirst, [
    { takenAt: "desc" },
    { createdAt: "desc" },
    { sortOrder: "asc" },
  ]);
});
