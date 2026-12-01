import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteBuilder, type BuilderPageModel } from "@/components/SiteBuilder";
import { RegionConfirmList } from "@/components/RegionConfirm";
import { PortalFlash } from "@/components/PortalFlash";
import { prisma } from "@/lib/db";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { PUBLIC_PAGE_SLUGS } from "@/lib/content-sanitize";
import {
  getPublicCopy,
  lodgeDisplayName,
  safeFacebookUrl,
  safePublicImageSrc,
  showInlineFacebookLink,
  telHref,
} from "@/lib/public-copy";
import { flashFrom } from "@/lib/record-rules";
import { addCustomPage, deleteCustomPage, saveCustomPage } from "@/lib/records-actions";
import { canManageSiteSettings } from "@/lib/roles";
import { savePublicPage } from "@/lib/site-actions";
import {
  BUILDER_FIXED_PAGES,
  canOpenSiteBuilder,
  isSafePublicImagePath,
  parseBuilderPage,
  publicContactLines,
  publicHomeFacts,
  publicOfficerRows,
  readHomeValues,
  safeHttpUrl,
} from "@/lib/site-builder";
import { saveSiteSettings } from "@/lib/site-settings-actions";
import { SETTINGS_SECTIONS, currentValues, type LodgeSettingsRow } from "@/lib/site-settings";
import { getLodge, getModules, loadTenantFile } from "@/lib/tenant";
import { listOpenDrafts, listRecentRevisions } from "@/lib/site-draft-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Edit on the page",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false },
  },
};

function first(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

export default async function SiteBuilderPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const officer = await getOfficerOrNull();
  if (!officer || !canOpenSiteBuilder(officer.role)) notFound();

  const sp = (await searchParams) || {};
  const lodge = await getLodge();
  const tenant = loadTenantFile();
  const copy = getPublicCopy(tenant);
  const modules = getModules(lodge);
  const row = lodge as unknown as LodgeSettingsRow;
  const facts = publicHomeFacts({
    statedMeeting: lodge.statedMeeting,
    meetingTime: lodge.meetingTime,
    street: lodge.street,
    zip: lodge.zip,
    venueNote: lodge.venueNote,
    meetingNotes: lodge.meetingNotes,
  });
  const contact = publicContactLines(tenant.contact?.public === true, lodge.phone ?? "", lodge.email ?? "");
  const facebookUrl = safeFacebookUrl(copy.facebookUrl) ?? "";
  const seats = await prisma.officerSeat.findMany({
    where: { lodgeId: lodge.id },
    orderBy: { sortOrder: "asc" },
    select: { id: true, title: true, holderName: true },
  });
  const galleryHero = await prisma.galleryItem.findFirst({
    where: { lodgeId: lodge.id },
    orderBy: { sortOrder: "asc" },
  });
  const heroChoicesRaw = await prisma.galleryItem.findMany({
    where: { lodgeId: lodge.id },
    orderBy: [{ takenAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    select: { imagePath: true, title: true },
    take: 300,
  });
  const heroChoices = heroChoicesRaw
    .filter((item) => isSafePublicImagePath(item.imagePath))
    .map((item) => ({
      imagePath: item.imagePath,
      label: `Gallery: ${item.title.slice(0, 80)}`,
    }));
  const configuredHero = safePublicImageSrc(copy.heroImage) ?? "";
  if (configuredHero && !heroChoices.some((item) => item.imagePath === configuredHero)) {
    heroChoices.unshift({ imagePath: configuredHero, label: "Current uploaded picture" });
  }

  const stored = await prisma.contentPage.findMany({
    where: { lodgeId: lodge.id, slug: { in: [...PUBLIC_PAGE_SLUGS] } },
  });
  const bySlug = new Map(stored.map((page) => [page.slug, page]));
  const custom = await prisma.contentPage.findMany({
    where: { lodgeId: lodge.id, custom: true },
    orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
  });

  const scheduleParts = [facts.statedMeeting, facts.meetingTime ? `at ${facts.meetingTime}` : ""].filter(Boolean);
  const automaticLead =
    `Masonic lodge in ${lodge.city}${lodge.state ? `, ${lodge.state}` : ""}.${scheduleParts.length ? ` Stated meetings ${scheduleParts.join(" ")}.` : ""}`.replace(
      /\s+/g,
      " ",
    );
  const defaultAlt = copy.heroDefaultAlt?.trim() || "Lodge photograph";
  const defaultCaption = copy.heroDefaultCaption?.trim() || "Lodge photograph";
  const model: BuilderPageModel = {
    canSettings: canManageSiteSettings(officer.role),
    lodgeName: lodge.name,
    lodgeNumber: lodge.number,
    displayName: lodgeDisplayName(tenant),
    automaticLead,
    showContact: tenant.contact?.public === true,
    phone: contact.phone,
    email: contact.email,
    phoneHref: contact.phone ? telHref(contact.phone) : "",
    facebookUrl,
    facebookLinkText: copy.facebookLinkText?.trim() || "Facebook",
    facebookButtonText: copy.facebookButtonText?.trim() || "Visit us on Facebook",
    showInlineFacebook: showInlineFacebookLink(facebookUrl, copy.facebookLinkText),
    showCalendar: modules.calendar,
    jurisdictionUrl: safeHttpUrl(copy.jurisdictionPathUrl),
    jurisdictionText:
      copy.whatIsMasonryJurisdictionText?.trim() || copy.jurisdictionLinkText?.trim() || "Grand Lodge",
    ...facts,
    city: lodge.city,
    state: lodge.state,
    officers: publicOfficerRows(seats),
    heroFallbackSrc: safePublicImageSrc(galleryHero?.imagePath) ?? "",
    heroFallbackAlt: galleryHero?.title?.trim() || defaultAlt,
    heroFallbackCaption: galleryHero?.caption?.trim() || defaultCaption,
    heroDefaultAlt: defaultAlt,
    heroDefaultCaption: defaultCaption,
    heroCaptionSuffix: copy.heroCaptionSuffix?.trim() || "",
    heroChoices,
    home: readHomeValues(currentValues("home", tenant, row)),
    pages: BUILDER_FIXED_PAGES.map((def) => {
      const page = bySlug.get(def.id);
      return {
        slug: def.id,
        label: def.label,
        title: page?.title ?? def.label,
        body: page?.body ?? "",
        updatedAt: page?.updatedAt ? page.updatedAt.toLocaleString() : "",
      };
    }),
    customPages: custom.map((page) => ({
      id: page.id,
      slug: page.slug,
      title: page.title,
      body: page.body,
      published: page.published,
    })),
    initialPage: parseBuilderPage(
      first(sp.page),
      custom.map((page) => page.id),
    ),
  };

  const flash = flashFrom(sp);
  const saved = first(sp.saved);
  const error = first(sp.error);
  const savedTitle = saved ? (SETTINGS_SECTIONS.find((section) => section.id === saved)?.title ?? "Settings") : "";

  return (
    <div className="site-builder">
      <h1>Edit on the page</h1>
      <p className="muted">
        Click a section to edit it. The preview updates as you type. Visitors do not see a change
        until you save. This page is for officers only and is not a public copy of the site.
      </p>
      <p>
        <Link className="tap-link" href="/portal/site">
          Form editor
        </Link>
      </p>
      {savedTitle ? (
        <PortalFlash kind="ok">{savedTitle} saved. The public site is updated.</PortalFlash>
      ) : null}
      {error ? <PortalFlash kind="err">{error}</PortalFlash> : null}
      {flash.ok ? <PortalFlash kind="ok">{flash.ok}</PortalFlash> : null}
      {flash.err ? <PortalFlash kind="err">{flash.err}</PortalFlash> : null}
      {canManageSiteSettings(officer.role) ? (
        <RegionConfirmList
          drafts={await listOpenDrafts(lodge.id)}
          revisions={(await listRecentRevisions(lodge.id)).map((revision) => ({
            id: revision.id,
            regionKey: revision.regionKey,
            title: revision.title,
            body: revision.body,
            summary: revision.summary,
            createdAt: revision.createdAt.toISOString(),
          }))}
        />
      ) : null}
      <SiteBuilder
        data={model}
        saveHome={saveSiteSettings}
        savePage={savePublicPage}
        saveCustom={saveCustomPage}
        addCustom={addCustomPage}
        removeCustom={deleteCustomPage}
      />
    </div>
  );
}
