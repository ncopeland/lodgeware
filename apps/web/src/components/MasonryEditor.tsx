"use client";

import { useState } from "react";
import { MasonryView } from "@/components/MasonryView";
import { saveRegionDraft } from "@/lib/site-draft-actions";
import {
  addMasonryBlock,
  addMasonrySlide,
  markMasonryPending,
  moveMasonryBlock,
  moveMasonrySlide,
  removeMasonryBlock,
  removeMasonrySlide,
  serializeMasonryDoc,
  updateMasonryBlock,
  updateMasonrySlide,
  type MasonryBlockType,
  type MasonryDoc,
  type MasonryImageBlock,
  type MasonrySlide,
} from "@/lib/masonry-document";

const BLOCKS: { type: MasonryBlockType; label: string }[] = [
  { type: "text", label: "Add heading and text" },
  { type: "image", label: "Add image" },
  { type: "link", label: "Add link" },
  { type: "callout", label: "Add callout" },
  { type: "slideshow", label: "Add slideshow" },
];

export function MasonryEditor({
  title,
  baseTitle,
  baseBody,
  doc: initialDoc,
  gallery,
  draftId,
  regionKey = "page:what-is-masonry",
  returnTo = "/what-is-masonry",
  blocksOnly = false,
}: {
  title: string;
  baseTitle: string;
  baseBody: string;
  doc: MasonryDoc;
  gallery: { src: string; label: string }[];
  draftId?: string;
  regionKey?: string;
  returnTo?: string;
  blocksOnly?: boolean;
}) {
  const [pageTitle, setPageTitle] = useState(title);
  const [doc, setDoc] = useState(initialDoc);
  const [localPreview, setLocalPreview] = useState<Record<string, string>>({});
  let serial = "";
  let serialError = "";
  try {
    serial = serializeMasonryDoc(doc);
  } catch (error) {
    serialError = error instanceof Error ? error.message : "This Masonry page is too long to save.";
  }

  function rememberFile(id: string, file: File | null) {
    if (file) setDoc((current) => markMasonryPending(current, id));
    setLocalPreview((current) => {
      const next = { ...current };
      if (next[id]) URL.revokeObjectURL(next[id]);
      if (file) next[id] = URL.createObjectURL(file);
      else delete next[id];
      return next;
    });
  }

  return (
    <form className="stack masonry-form masonry-editor" action={saveRegionDraft}>
      <input type="hidden" name="regionKey" value={regionKey} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <input type="hidden" name="baseTitle" value={baseTitle} />
      <input type="hidden" name="baseBody" value={baseBody} />
      <input type="hidden" name="body" value={serial} />
      <div role="region" aria-label={blocksOnly ? "Edit blocks" : "Edit What is Masonry"}>
        {blocksOnly ? null : (
        <label htmlFor={`${regionKey}-title`}>
          Page title
          <input
            id={`${regionKey}-title`}
            name="title"
            value={pageTitle}
            required
            maxLength={200}
            onChange={(event) => setPageTitle(event.target.value)}
          />
        </label>
        )}
        {blocksOnly ? <input type="hidden" name="title" value={pageTitle || "Blocks"} /> : <h1>{pageTitle || "What is Masonry?"}</h1>}
        <MasonryView doc={doc} draftId={draftId} />
        <AddRow
          onAdd={(type) => setDoc((current) => addMasonryBlock(current, type, 0))}
        />
        {doc.blocks.map((block, index) => (
          <section key={block.id} className="masonry-block" aria-label={`Block ${index + 1}`}>
            {block.type === "text" ? (
              <>
                <label htmlFor={`${block.id}-heading`}>
                  Heading
                  <input
                    id={`${block.id}-heading`}
                    value={block.heading}
                    maxLength={200}
                    onChange={(event) =>
                      setDoc((current) => updateMasonryBlock(current, block.id, { heading: event.target.value }))
                    }
                  />
                </label>
                <label htmlFor={`${block.id}-body`}>
                  Text
                  <textarea
                    id={`${block.id}-body`}
                    rows={6}
                    value={block.body}
                    onChange={(event) =>
                      setDoc((current) => updateMasonryBlock(current, block.id, { body: event.target.value }))
                    }
                  />
                </label>
              </>
            ) : null}
            {block.type === "image" ? (
              <ImageFields
                idPrefix={block.id}
                image={block}
                gallery={gallery}
                localPreview={localPreview[block.id]}
                onPatch={(patch) => setDoc((current) => updateMasonryBlock(current, block.id, patch))}
                onFile={(file) => rememberFile(block.id, file)}
              />
            ) : null}
            {block.type === "link" ? (
              <>
                <label htmlFor={`${block.id}-before`}>
                  Text before the link
                  <input
                    id={`${block.id}-before`}
                    value={block.before}
                    maxLength={240}
                    onChange={(event) =>
                      setDoc((current) => updateMasonryBlock(current, block.id, { before: event.target.value }))
                    }
                  />
                </label>
                <label htmlFor={`${block.id}-label`}>
                  Link name
                  <input
                    id={`${block.id}-label`}
                    value={block.label}
                    maxLength={200}
                    onChange={(event) =>
                      setDoc((current) => updateMasonryBlock(current, block.id, { label: event.target.value }))
                    }
                  />
                </label>
                <label htmlFor={`${block.id}-href`}>
                  Link address
                  <input
                    id={`${block.id}-href`}
                    value={block.href}
                    maxLength={300}
                    onChange={(event) =>
                      setDoc((current) => updateMasonryBlock(current, block.id, { href: event.target.value }))
                    }
                  />
                </label>
              </>
            ) : null}
            {block.type === "callout" ? (
              <>
                <label htmlFor={`${block.id}-title`}>
                  Callout title
                  <input
                    id={`${block.id}-title`}
                    value={block.title}
                    maxLength={200}
                    onChange={(event) =>
                      setDoc((current) => updateMasonryBlock(current, block.id, { title: event.target.value }))
                    }
                  />
                </label>
                <label htmlFor={`${block.id}-body`}>
                  Callout text
                  <textarea
                    id={`${block.id}-body`}
                    rows={4}
                    value={block.body}
                    onChange={(event) =>
                      setDoc((current) => updateMasonryBlock(current, block.id, { body: event.target.value }))
                    }
                  />
                </label>
              </>
            ) : null}
            {block.type === "slideshow" ? (
              <div className="masonry-slides">
                <h2>Slideshow</h2>
                {block.slides.map((slide, slideIndex) => (
                  <div key={slide.id} className="masonry-slide" aria-label={`Slide ${slideIndex + 1}`}>
                    <ImageFields
                      idPrefix={slide.id}
                      image={slide}
                      gallery={gallery}
                      localPreview={localPreview[slide.id]}
                      title
                      body
                      onPatch={(patch) =>
                        setDoc((current) => updateMasonrySlide(current, block.id, slide.id, patch))
                      }
                      onFile={(file) => rememberFile(slide.id, file)}
                    />
                    <div className="masonry-block-actions">
                      <button
                        type="button"
                        className="masonry-quiet"
                        onClick={() => setDoc((current) => moveMasonrySlide(current, block.id, slide.id, "up"))}
                        disabled={slideIndex === 0}
                      >
                        Move slide up
                      </button>
                      <button
                        type="button"
                        className="masonry-quiet"
                        onClick={() => setDoc((current) => moveMasonrySlide(current, block.id, slide.id, "down"))}
                        disabled={slideIndex === block.slides.length - 1}
                      >
                        Move slide down
                      </button>
                      <button
                        type="button"
                        className="masonry-quiet"
                        onClick={() => {
                          if (
                            window.confirm(
                              "Remove this slide from the draft? The public page does not change until you save and confirm. If this slide was already published, Revert to draft can bring that version back.",
                            )
                          ) {
                            setDoc((current) => removeMasonrySlide(current, block.id, slide.id));
                          }
                        }}
                      >
                        Remove slide
                      </button>
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  className="masonry-quiet"
                  onClick={() => setDoc((current) => addMasonrySlide(current, block.id))}
                >
                  Add slide
                </button>
              </div>
            ) : null}
            <div className="masonry-block-actions">
              <button
                type="button"
                className="masonry-quiet"
                onClick={() => setDoc((current) => moveMasonryBlock(current, block.id, "up"))}
                disabled={index === 0}
              >
                Move up
              </button>
              <button
                type="button"
                className="masonry-quiet"
                onClick={() => setDoc((current) => moveMasonryBlock(current, block.id, "down"))}
                disabled={index === doc.blocks.length - 1}
              >
                Move down
              </button>
              <button
                type="button"
                className="masonry-quiet"
                onClick={() => {
                  if (
                    window.confirm(
                      "Remove this block from the draft? The public page does not change until you save and confirm. If it was already published, Revert to draft can bring that version back.",
                    )
                  ) {
                    setDoc((current) => removeMasonryBlock(current, block.id));
                  }
                }}
              >
                Remove block
              </button>
            </div>
            <AddRow onAdd={(type) => setDoc((current) => addMasonryBlock(current, type, index + 1))} />
          </section>
        ))}
        {serialError ? (
          <p className="flash" role="alert">
            {serialError}
          </p>
        ) : (
          <p className="tiny">Saved as a draft. Visitors do not see it until you confirm.</p>
        )}
        <div className="builder-actions">
          <button type="submit" className="masonry-save" disabled={Boolean(serialError)}>
            Save as draft
          </button>
        </div>
      </div>
    </form>
  );
}

function AddRow({ onAdd }: { onAdd: (type: MasonryBlockType) => void }) {
  return (
    <div className="masonry-add" role="group" aria-label="Add a block">
      {BLOCKS.map((item) => (
        <button key={item.type} type="button" className="masonry-quiet" onClick={() => onAdd(item.type)}>
          {item.label}
        </button>
      ))}
    </div>
  );
}

function ImageFields({
  idPrefix,
  image,
  gallery,
  localPreview,
  title,
  body,
  onPatch,
  onFile,
}: {
  idPrefix: string;
  image: MasonryImageBlock | MasonrySlide;
  gallery: { src: string; label: string }[];
  localPreview?: string;
  title?: boolean;
  body?: boolean;
  onPatch: (patch: Partial<MasonrySlide & { caption: string }>) => void;
  onFile: (file: File | null) => void;
}) {
  const known = gallery.some((item) => item.src === image.image);
  const preview = localPreview || (!image.image.startsWith("pending:") ? image.image : "");
  return (
    <>
      {title ? (
        <label htmlFor={`${idPrefix}-title`}>
          Slide title
          <input
            id={`${idPrefix}-title`}
            value={"title" in image ? image.title : ""}
            maxLength={200}
            onChange={(event) => onPatch({ title: event.target.value })}
          />
        </label>
      ) : null}
      {body ? (
        <label htmlFor={`${idPrefix}-body`}>
          Slide text
          <textarea
            id={`${idPrefix}-body`}
            rows={4}
            value={"body" in image ? image.body : ""}
            onChange={(event) => onPatch({ body: event.target.value })}
          />
        </label>
      ) : null}
      {preview ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="masonry-pick" src={preview} alt={"alt" in image ? image.alt : ""} />
      ) : null}
      <label htmlFor={`${idPrefix}-gallery`}>
        Gallery photo
        <select
          id={`${idPrefix}-gallery`}
          value={image.image.startsWith("pending:") ? "" : image.image}
          onChange={(event) => {
            onPatch({ image: event.target.value });
            onFile(null);
            const input = document.getElementById(`${idPrefix}-file`) as HTMLInputElement | null;
            if (input) input.value = "";
          }}
        >
          <option value="">No gallery photo</option>
          {!known && image.image && !image.image.startsWith("pending:") ? (
            <option value={image.image}>Current picture</option>
          ) : null}
          {gallery.map((item) => (
            <option key={item.src} value={item.src}>
              {item.label || "Gallery photo"}
            </option>
          ))}
        </select>
      </label>
      <label htmlFor={`${idPrefix}-file`}>
        Upload a picture
        <input
          id={`${idPrefix}-file`}
          name={`image-${idPrefix}`}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          onChange={(event) => onFile(event.target.files?.[0] ?? null)}
        />
        <span className="field-help">A new upload is kept with the draft until you confirm.</span>
      </label>
      <label htmlFor={`${idPrefix}-alt`}>
        Alt text
        <input
          id={`${idPrefix}-alt`}
          value={image.alt}
          maxLength={200}
          onChange={(event) => onPatch({ alt: event.target.value })}
        />
      </label>
      {"caption" in image ? (
        <label htmlFor={`${idPrefix}-caption`}>
          Caption
          <input
            id={`${idPrefix}-caption`}
            value={image.caption}
            maxLength={500}
            onChange={(event) => onPatch({ caption: event.target.value })}
          />
        </label>
      ) : null}
      <label htmlFor={`${idPrefix}-credit`}>
        Credit name
        <input
          id={`${idPrefix}-credit`}
          value={image.creditLabel}
          maxLength={80}
          onChange={(event) => onPatch({ creditLabel: event.target.value })}
        />
      </label>
      <label htmlFor={`${idPrefix}-url`}>
        Credit link
        <input
          id={`${idPrefix}-url`}
          value={image.creditUrl}
          placeholder="https://"
          onChange={(event) => onPatch({ creditUrl: event.target.value })}
        />
        <span className="field-help">Visitors see the credit name, not this address.</span>
      </label>
      <label htmlFor={`${idPrefix}-date`}>
        Credit date
        <input
          id={`${idPrefix}-date`}
          type="date"
          value={image.creditDate}
          onChange={(event) => onPatch({ creditDate: event.target.value })}
        />
      </label>
    </>
  );
}
