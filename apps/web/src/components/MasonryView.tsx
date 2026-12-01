import { JoinGallery } from "@/components/JoinGallery";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import {
  masonryCredit,
  masonryDisplaySrc,
  masonryForVisitors,
  type MasonryDoc,
  type MasonryImageBlock,
  type MasonrySlide,
} from "@/lib/masonry-document";

function Credit({
  caption,
  creditLabel,
  creditUrl,
  creditDate,
}: {
  caption?: string;
  creditLabel?: string;
  creditUrl?: string;
  creditDate?: string;
}) {
  const credit = masonryCredit({ caption: "", creditLabel, creditUrl, creditDate });
  if (!credit.sourceLabel && !credit.dateLabel && !caption) return null;
  return (
    <p className="tiny muted masonry-credit">
      {caption ? <span>{caption}</span> : null}
      {caption && (credit.sourceLabel || credit.dateLabel) ? " · " : null}
      {credit.href && credit.sourceLabel ? (
        <a href={credit.href} rel="noreferrer">
          {credit.sourceLabel}
        </a>
      ) : (
        credit.sourceLabel
      )}
      {credit.dateLabel ? `${credit.sourceLabel ? ", " : ""}${credit.dateLabel}` : null}
    </p>
  );
}

function slideCredit(slide: MasonrySlide) {
  return masonryCredit(slide);
}

export function MasonryView({ doc, draftId }: { doc: MasonryDoc; draftId?: string }) {
  const shown = draftId ? doc : masonryForVisitors(doc);
  return (
    <div className="masonry-page">
      {shown.blocks.map((block) => {
        if (block.type === "text") {
          if (!block.heading && !block.body) return null;
          return (
            <section key={block.id} className="masonry-text">
              {block.heading ? <h2>{block.heading}</h2> : null}
              {block.body ? <SafeMarkdown source={block.body} /> : null}
            </section>
          );
        }
        if (block.type === "image") return <ImageBlock key={block.id} block={block} draftId={draftId} />;
        if (block.type === "link") {
          if (!block.label || !block.href) return null;
          const external = /^https?:\/\//i.test(block.href);
          return (
            <p key={block.id} className="muted masonry-link">
              {block.before ? <>{block.before} </> : null}
              <a href={block.href} {...(external ? { target: "_blank", rel: "noreferrer" } : {})}>
                {block.label}
              </a>
            </p>
          );
        }
        if (block.type === "callout") {
          if (!block.title && !block.body) return null;
          return (
            <aside key={block.id} className="masonry-callout">
              {block.title ? <h2>{block.title}</h2> : null}
              {block.body ? <SafeMarkdown source={block.body} /> : null}
            </aside>
          );
        }
        const tiles = block.slides
          .map((slide) => {
            const src = masonryDisplaySrc(slide.image, draftId) ?? "";
            const credit = slideCredit(slide);
            const hasCopy = slide.title || slide.body || credit.sourceLabel || credit.dateLabel;
            if (!src && !hasCopy) return null;
            return {
              id: slide.id,
              src,
              width: 1600,
              height: 1200,
              alt: slide.alt,
              title: slide.title,
              body: slide.body,
              creditHref: credit.href,
              creditLabel: credit.sourceLabel,
              creditDate: credit.dateLabel ?? "",
            };
          })
          .filter((tile): tile is NonNullable<typeof tile> => tile != null);
        if (!tiles.length) return null;
        return <JoinGallery key={block.id} tiles={tiles} />;
      })}
    </div>
  );
}

function ImageBlock({ block, draftId }: { block: MasonryImageBlock; draftId?: string }) {
  const src = masonryDisplaySrc(block.image, draftId);
  if (!src && !block.caption && !block.alt) return null;
  return (
    <figure className="masonry-figure">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={block.alt} />
      ) : null}
      <Credit
        caption={block.caption}
        creditLabel={block.creditLabel}
        creditUrl={block.creditUrl}
        creditDate={block.creditDate}
      />
    </figure>
  );
}
