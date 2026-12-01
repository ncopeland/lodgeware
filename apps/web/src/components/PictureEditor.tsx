"use client";

import { saveRegionDraft } from "@/lib/site-draft-actions";

export function PictureEditor({
  regionKey,
  returnTo,
  label,
  image,
  alt,
  caption,
  title = "",
  text = "",
  showStory = false,
  gallery,
}: {
  regionKey: string;
  returnTo: string;
  label: string;
  image: string;
  alt: string;
  caption: string;
  title?: string;
  text?: string;
  showStory?: boolean;
  gallery: { src: string; label: string }[];
}) {
  const body = JSON.stringify({ image, alt, caption, title, text });
  return (
    <form className="stack" action={saveRegionDraft}>
      <input type="hidden" name="regionKey" value={regionKey} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <input type="hidden" name="baseBody" value={body} />
      <input type="hidden" name="title" value={title} />
      <h3>Edit {label}</h3>
      <p className="tiny">Saved as a draft until you confirm.</p>
      {showStory ? (
        <>
          <label>
            Heading
            <input name="storyTitle" defaultValue={title} />
          </label>
          <label>
            Text
            <textarea name="storyText" rows={3} defaultValue={text} />
          </label>
        </>
      ) : null}
      <label>
        Gallery photo
        <select name="pickedImage" defaultValue={image}>
          <option value="">No picture</option>
          {image && !gallery.some((item) => item.src === image) ? <option value={image}>Current picture</option> : null}
          {gallery.map((item) => (
            <option key={item.src} value={item.src}>
              {item.label || "Gallery photo"}
            </option>
          ))}
        </select>
      </label>
      <label>
        Upload a picture
        <input name="file" type="file" accept="image/jpeg,image/png,image/webp,image/gif" />
      </label>
      <label>
        Alt text
        <input name="alt" defaultValue={alt} />
      </label>
      <label>
        Caption
        <input name="caption" defaultValue={caption} />
      </label>
      <label>
        Credit name
        <input name="sourceLabel" />
      </label>
      <label>
        Credit link
        <input name="sourceUrl" placeholder="https://" />
      </label>
      <label>
        Credit date
        <input name="creditDate" type="date" />
      </label>
      <button type="submit">Save picture as draft</button>
    </form>
  );
}
