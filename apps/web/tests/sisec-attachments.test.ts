import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareAttachments, providerContent } from "../src/lib/sisec-attachments.ts";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

test("images and QIF text are prepared, HEIC and PDF are rejected", () => {
  const image = prepareAttachments([
    { name: "photo.png", mime: "image/png", data: PNG.toString("base64") },
  ]);
  assert.equal(image[0].kind, "image");
  const qif = prepareAttachments([
    { name: "stmt.qif", mime: "application/octet-stream", data: Buffer.from("!Type:Bank\n").toString("base64") },
  ]);
  assert.equal(qif[0].kind, "text");
  if (qif[0].kind === "text") assert.match(qif[0].text, /!Type:Bank/);
  assert.throws(() => prepareAttachments([
    { name: "pic.heic", mime: "image/heic", data: Buffer.from("not-a-jpeg").toString("base64") },
  ]), /HEIC/);
  assert.throws(() => prepareAttachments([
    { name: "minutes.pdf", mime: "application/pdf", data: Buffer.from("%PDF").toString("base64") },
  ]), /PDF/);
});

test("provider content keeps text files and image blocks, and does not claim they are published", () => {
  const content = providerContent({
    role: "user",
    content: "",
    attachments: [
      { kind: "text", name: "a.csv", mime: "text/csv", text: "Date,Amount\n2024-01-01,1.00\n" },
      { kind: "image", name: "a.png", mime: "image/png", data: PNG.toString("base64") },
    ],
  });
  assert.ok(Array.isArray(content));
  const blocks = content as { type: string; text?: string; image_url?: { url: string } }[];
  assert.match(blocks[0].text || "", /not yet imported or published/);
  assert.match(blocks[0].text || "", /Date,Amount/);
  assert.equal(blocks[1].type, "image_url");
  assert.match(blocks[1].image_url?.url || "", /^data:image\/png;base64,/);
});
