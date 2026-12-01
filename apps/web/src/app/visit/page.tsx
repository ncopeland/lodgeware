import { getLodge } from "@/lib/tenant";
import { getPublicCopy } from "@/lib/public-copy";
import { ContactForm } from "@/components/ContactForm";
import { EditableRegion } from "@/components/EditableRegion";
import { EditOnly } from "@/components/EditMode";
import { PageBlocks } from "@/components/PageBlocks";
import { PictureEditor } from "@/components/PictureEditor";
import { listGallery } from "@/lib/public-content";
import { safePublicImageSrc } from "@/lib/public-copy";
import { turnstileSiteKey } from "@/lib/turnstile";
import { getOpenDraft, pageEditState } from "@/lib/site-draft-store";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Visit & Contact" };
export const dynamic = "force-dynamic";

export default async function VisitPage() {
  const lodge = await getLodge();
  const copy = getPublicCopy();
  const edit = await pageEditState();
  const draft = edit.canEdit ? await getOpenDraft(lodge.id, "visit:contactLead") : null;
  const contactLead =
    edit.mode === "preview" && draft ? draft.body : (copy.contactLead ?? "Use the form below to contact the lodge.");
  const blocksDraft = edit.canEdit ? await getOpenDraft(lodge.id, "blocks:visit") : null;
  const gallery = edit.canEdit
    ? (await listGallery(lodge.id)).flatMap((item) => {
        const src = safePublicImageSrc(item.imagePath);
        return src ? [{ src, label: item.title }] : [];
      })
    : [];
  const mapsQuery = encodeURIComponent(
    `${lodge.street}, ${lodge.city}, ${lodge.state} ${lodge.zip}`
  );

  return (
    <div className="wrap section">
      <h1>Visit &amp; contact</h1>
      <div className="grid-2" style={{ marginTop: "1rem" }}>
        <article className="card">
          <h2>Stated meetings</h2>
          <p>
            <strong>{lodge.statedMeeting}</strong>
            <br />
            Doors / meeting: <strong>{lodge.meetingTime}</strong>
          </p>
          <p>
            {lodge.street}
            <br />
            {lodge.city}, {lodge.state} {lodge.zip}
          </p>
          <p className="muted">{lodge.venueNote}</p>
          {copy.visitLocationImage ? (
            <figure style={{ margin: "1rem 0 0" }}>
              <img
                src={copy.visitLocationImage}
                alt={copy.visitLocationAlt ?? ""}
                style={{ width: "100%", height: "auto", display: "block" }}
              />
              {copy.visitLocationCredit ? (
                <figcaption
                  className="muted"
                  style={{ fontSize: "0.85rem", marginTop: "0.4rem" }}
                >
                  {copy.visitLocationCredit}
                </figcaption>
              ) : null}
            </figure>
          ) : null}
          {edit.canEdit ? (
            <EditOnly>
            <PictureEditor
              regionKey="visit:locationPicture"
              returnTo="/visit"
              label="location picture"
              image={copy.visitLocationImage ?? ""}
              alt={copy.visitLocationAlt ?? ""}
              caption={copy.visitLocationCredit ?? ""}
              gallery={gallery}
            />
            </EditOnly>
          ) : null}
          <p>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${mapsQuery}`}
              target="_blank"
              rel="noreferrer"
            >
              Open in Maps →
            </a>
          </p>
          <h2 style={{ marginTop: "1.25rem" }}>Mailing address</h2>
          <p>
            {lodge.mailingStreet}
            <br />
            {lodge.mailingCity}, {lodge.mailingState} {lodge.mailingZip}
          </p>
        </article>

        <article className="card" id="contact">
          <h2>Contact the lodge</h2>
          <EditableRegion
            regionKey="visit:contactLead"
            label="Visit intro"
            canEdit={edit.canEdit}
            kind="text"
            body={draft?.body ?? copy.contactLead ?? ""}
            baseBody={copy.contactLead ?? ""}
          >
            <p className="muted">{contactLead}</p>
          </EditableRegion>
          <ContactForm turnstileSiteKey={turnstileSiteKey() || ""} />
        </article>
      </div>
      <PageBlocks
        regionKey="blocks:visit"
        returnTo="/visit"
        published={copy.visitBlocks ?? ""}
        draftBody={blocksDraft?.body}
        canEdit={edit.canEdit}
        preview={edit.mode === "preview"}
        gallery={gallery}
        draftId={blocksDraft?.id}
      />
    </div>
  );
}
