import Link from "next/link";
import { PhotoCredit } from "@/components/GalleryCredit";
import { getLodge, loadTenantFile, getModules, isHomeOfficersListVisible } from "@/lib/tenant";
import {
  getPublicCopy,
  safeFacebookUrl,
  safePublicImageSrc,
  showInlineFacebookLink,
  telHref,
} from "@/lib/public-copy";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const lodge = await getLodge();
  const tenant = loadTenantFile();
  const copy = getPublicCopy(tenant);
  const modules = getModules(lodge);
  const hero = await prisma.galleryItem.findFirst({
    where: { lodgeId: lodge.id },
    orderBy: { sortOrder: "asc" },
  });

  const showHomeOfficers = isHomeOfficersListVisible(tenant);
  const officers = copy.heroOfficersTitle && showHomeOfficers
    ? await prisma.officerSeat.findMany({
        where: { lodgeId: lodge.id, holderName: { not: null } },
        orderBy: { sortOrder: "asc" },
      }).then((rows) => rows.filter((r) => (r.holderName ?? "").trim()))
    : [];

  const configuredHero = safePublicImageSrc(copy.heroImage);
  const heroSrc = configuredHero ?? hero?.imagePath ?? null;
  const heroAlt = configuredHero
    ? (copy.heroImageAlt?.trim() || copy.heroDefaultAlt || "Lodge photograph")
    : (hero?.title ?? copy.heroDefaultAlt ?? "Lodge building");
  const heroCaption = configuredHero
    ? (copy.heroImageCaption?.trim() || copy.heroImageAlt?.trim() || copy.heroDefaultCaption || "Lodge photograph")
    : (hero?.caption ?? copy.heroDefaultCaption ?? "Lodge photograph");
  const archive = copy.archiveFeature;
  const scheduleParts = [
    lodge.statedMeeting,
    lodge.meetingTime ? `at ${lodge.meetingTime}` : "",
  ].filter(Boolean);
  const lead =
    copy.heroLead ??
    `Masonic lodge in ${lodge.city}${lodge.state ? `, ${lodge.state}` : ""}.${scheduleParts.length ? ` Stated meetings ${scheduleParts.join(" ")}.` : ""}`.replace(
      /\s+/g,
      " ",
    );
  const facebookUrl = safeFacebookUrl(copy.facebookUrl);
  const facebookLinkText = copy.facebookLinkText?.trim() || "Facebook";
  const facebookButtonText =
    copy.facebookButtonText?.trim() || "Visit us on Facebook";
  const showInlineFacebook = showInlineFacebookLink(facebookUrl, copy.facebookLinkText);
  const showContact = tenant.contact?.public === true;

  return (
    <div className="wrap">
      <section className="hero">
        <div>
          {copy.heroBadge ? <p className="badge">{copy.heroBadge}</p> : null}
          <h1>
            {lodge.name}
            <br />
            No. {lodge.number}
          </h1>
          <p className="lead">{lead}</p>
          {showHomeOfficers && copy.heroOfficersTitle && officers.length > 0 ? (
            <div className="hero-officers">
              <h2>{copy.heroOfficersTitle}</h2>
              <ul>
                {officers.map((o) => (
                  <li key={o.id}>
                    {o.title} — {o.holderName}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {showContact || showInlineFacebook ? (
            <p className="hero-contact">
              {showContact && lodge.phone ? (
                <>
                  Phone{" "}
                  <a href={telHref(lodge.phone)}>{lodge.phone}</a>
                  {showContact && lodge.email ? ". " : showInlineFacebook ? ". " : "."}
                </>
              ) : null}
              {showContact && lodge.email ? (
                <>
                  Email{" "}
                  <a href={`mailto:${lodge.email}`}>{lodge.email}</a>
                  {showInlineFacebook ? ". " : "."}
                </>
              ) : null}
              {showInlineFacebook && facebookUrl ? (
                <a href={facebookUrl} target="_blank" rel="noopener">
                  {facebookLinkText}
                </a>
              ) : null}
            </p>
          ) : null}
          <div className="cta-row">
            <Link className="btn btn-primary" href="/join">
              Petition to join
            </Link>
            <Link className="btn btn-secondary" href="/visit">
              Visit / Contact
            </Link>
            {facebookUrl ? (
              <a
                className="btn btn-secondary"
                href={facebookUrl}
                target="_blank"
                rel="noopener"
              >
                {facebookButtonText}
              </a>
            ) : null}
            <Link className="btn btn-secondary" href="/portal">
              Member login
            </Link>
          </div>
        </div>
        {heroSrc ? (
        <figure className="hero-panel">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={heroSrc}
            alt={heroAlt}
            width={768}
            height={576}
            fetchPriority="high"
            decoding="async"
          />
          <figcaption>
            <PhotoCredit text={heroCaption} />
            {copy.heroCaptionSuffix ? ` ${copy.heroCaptionSuffix}` : ""}{" "}
            <Link href="/gallery">See gallery</Link>
          </figcaption>
        </figure>
        ) : null}
      </section>

      {archive ? (
        <section className="section archive-feature">
          <h2>{archive.title}</h2>
          <p className="muted" style={{ maxWidth: "40rem" }}>
            {archive.body}
          </p>
          <figure className="archive-sheet">
            <a href={archive.fullImage} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={archive.image}
                alt={archive.alt}
                width={1600}
                height={1979}
                decoding="async"
              />
            </a>
            <figcaption>
              <PhotoCredit text={archive.caption} />{" "}
              <Link href="/history">Lodge history →</Link>
            </figcaption>
          </figure>
        </section>
      ) : null}

      <section className="section grid-2">
        <article className="card">
          <h2>Stated meetings</h2>
          <p>
            <strong>{lodge.statedMeeting}</strong>
            <br />
            {lodge.meetingTime}
          </p>
          <p className="muted">
            {lodge.street}, {lodge.city}, {lodge.state} {lodge.zip}
            <br />
            {lodge.venueNote}
          </p>
          <p>
            {modules.calendar ? (
              <Link href="/calendar">Full calendar of events →</Link>
            ) : (
              <Link href="/visit">Visit / Contact →</Link>
            )}
          </p>
        </article>
        {copy.sinceTitle && copy.sinceBody ? (
          <article className="card">
            <h2>{copy.sinceTitle}</h2>
            <p>{copy.sinceBody}</p>
            <p>
              <Link href="/history">Read our history →</Link>
            </p>
          </article>
        ) : (
          <article className="card">
            <h2>About the lodge</h2>
            <p>
              Learn our history and how to visit or petition for membership.
            </p>
            <p>
              <Link href="/history">Read our history →</Link>
            </p>
          </article>
        )}
      </section>
    </div>
  );
}
