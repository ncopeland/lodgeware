import {
  galleryCaptionForDisplay,
  parseGalleryAttribution,
} from "@/lib/gallery-credit";

export function GalleryAttribution({ attribution }: { attribution: string }) {
  const parsed = parseGalleryAttribution(attribution);
  if (!parsed.linked) {
    return <span className="tiny muted">{attribution}</span>;
  }
  return (
    <span className="tiny muted">
      <a href={parsed.href} target="_blank" rel="noopener noreferrer">
        {parsed.label}
      </a>
      {parsed.date ? `, ${parsed.date}` : null}
      {parsed.suffix ? parsed.suffix : null}
    </span>
  );
}

export function GalleryFigureText({
  title,
  caption,
  attribution,
}: {
  title: string;
  caption?: string | null;
  attribution?: string | null;
}) {
  const shown = galleryCaptionForDisplay(caption, attribution);
  // A credit-only caption is dropped. Skip the blank line that would leave,
  // and keep the line break when the stored caption was already empty.
  const droppedCredit = Boolean(caption) && shown === "";
  return (
    <figcaption>
      <strong>{title}</strong>
      {droppedCredit ? null : <br />}
      {shown}
      {attribution ? (
        <>
          <br />
          <GalleryAttribution attribution={attribution} />
        </>
      ) : null}
    </figcaption>
  );
}
