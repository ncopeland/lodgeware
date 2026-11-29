import { Fragment } from "react";
import {
  creditSegments,
  galleryCaptionForDisplay,
  type CreditSegment,
} from "@/lib/gallery-credit";

function CreditSegments({ segments }: { segments: CreditSegment[] }) {
  return (
    <>
      {segments.map((segment, index) =>
        segment.type === "text" ? (
          <Fragment key={index}>{segment.text}</Fragment>
        ) : (
          <a
            key={index}
            href={segment.href}
            target="_blank"
            rel="noopener noreferrer"
          >
            {segment.label}
          </a>
        ),
      )}
    </>
  );
}

/** Renders a photo credit. Plain text with no source URL is returned unchanged. */
export function PhotoCredit({
  text,
  markdownOnly = false,
}: {
  text: string;
  markdownOnly?: boolean;
}) {
  const segments = creditSegments(text, { markdownOnly });
  if (!segments) return <>{text}</>;
  return <CreditSegments segments={segments} />;
}

export function GalleryAttribution({ attribution }: { attribution: string }) {
  const segments = creditSegments(attribution);
  if (!segments) {
    return <span className="tiny muted">{attribution}</span>;
  }
  return (
    <span className="tiny muted">
      <CreditSegments segments={segments} />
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
      {shown ? <PhotoCredit text={shown} markdownOnly /> : shown}
      {attribution ? (
        <>
          <br />
          <GalleryAttribution attribution={attribution} />
        </>
      ) : null}
    </figcaption>
  );
}
