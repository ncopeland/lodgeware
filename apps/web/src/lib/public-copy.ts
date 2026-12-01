import { loadTenantFile, type TenantConfig } from "@/lib/tenant";
import {
  hintsFromTenant,
  overlayDefined,
  publicCopyFromEntry,
  resolveJurisdiction,
} from "@/lib/jurisdiction";

export type ArchiveFeature = {
  title: string;
  body: string;
  image: string;
  fullImage: string;
  alt: string;
  caption: string;
};

export type PublicCopy = {
  shortName?: string;
  applicationName?: string;
  titleDefault?: string;
  titleTemplate?: string;
  metaDescription?: string;
  manifestDescription?: string;
  headerLine?: string;
  footerLine?: string;
  jurisdictionUrl?: string;
  jurisdictionLinkText?: string;
  heroBadge?: string;
  heroLead?: string;
  heroDefaultAlt?: string;
  heroDefaultCaption?: string;
  heroCaptionSuffix?: string;
  sinceTitle?: string;
  sinceBody?: string;
  archiveFeature?: ArchiveFeature;
  galleryIntro?: string;
  contactFromName?: string;
  contactSubjectPrefix?: string;
  petitionFeeHelp?: string;
  petitionFeeCashNote?: string;
  petitionFeeStripeNote?: string;
  galleryTitle?: string;
  /** Label on the gallery “all photos” filter. Blank uses “All photos”. */
  galleryAllLabel?: string;
  joinDescription?: string;
  calendarDescription?: string;
  /** Public calendar heading. Blank uses “Calendar of events”. */
  calendarTitle?: string;
  /** Public calendar intro. Blank uses the sentence built from the meeting schedule. */
  calendarIntro?: string;
  /** JSON overlays for petition labels. Field names are not stored here as form names. */
  petitionOverlays?: string;
  petitionSubmitLabel?: string;
  petitionConfirmation?: string;
  /** Extra blocks JSON for a public page. Blank means no extra blocks. */
  homeBlocks?: string;
  visitBlocks?: string;
  galleryBlocks?: string;
  joinBlocks?: string;
  calendarBlocks?: string;
  heroImageCredit?: string;
  remittanceHelp?: string;
  /** Optional gallery footnote (for example a photo credit). Omitted = no footnote. */
  galleryCredit?: string;
  galleryCreditBefore?: string;
  galleryCreditUrl?: string;
  galleryCreditLinkText?: string;
  galleryCreditAfter?: string;
  /** Lead under “Contact the lodge” on /visit. */
  contactLead?: string;
  /** Optional photo in the location card on /visit. */
  visitLocationImage?: string;
  visitLocationAlt?: string;
  visitLocationCredit?: string;
  /** Heading for an optional home-page officers list (e.g. “2026 Officers”). Omitted = no list. */
  heroOfficersTitle?: string;
  /** Home officers list. Omitted means shown. */
  officersPublic?: boolean;
  /** Home past-masters list. Omitted means shown. */
  pastMastersPublic?: boolean;
  /** Root-relative path to a home-page hero image. When set, used instead of the first gallery photo. */
  heroImage?: string;
  heroImageAlt?: string;
  heroImageCaption?: string;
  /** Public Facebook page URL. When set, the home page can show a CTA button. */
  facebookUrl?: string;
  /** Anchor text for the Facebook link in the home intro. Default: “Facebook”. An explicit empty string hides the intro text link but keeps the CTA button. */
  facebookLinkText?: string;
  /** Home-page CTA button label. Default: “Visit us on Facebook”. */
  facebookButtonText?: string;
  /** Wording before "Petition for the Degrees of Masonry" on /join (e.g. "the official Grand Lodge of Iowa"). */
  petitionJurisdictionLabel?: string;
  /** Intro sentence in the PDF card on /join. */
  petitionPdfIntro?: string;
  /** External Grand Lodge path-to-membership URL for /join and /what-is-masonry. */
  jurisdictionPathUrl?: string;
  /** Anchor text for jurisdictionPathUrl on /join. */
  jurisdictionPathLinkText?: string;
  /** Anchor text for jurisdictionPathUrl on /what-is-masonry. */
  whatIsMasonryJurisdictionText?: string;
};

export function getPublicCopy(tenant?: TenantConfig): PublicCopy {
  const t = tenant ?? loadTenantFile();
  const resolved = resolveJurisdiction(hintsFromTenant(t));
  return overlayDefined(publicCopyFromEntry(resolved.entry), t.publicCopy ?? {});
}

export function lodgeDisplayName(tenant?: TenantConfig): string {
  const t = tenant ?? loadTenantFile();
  return `${t.name} No. ${t.number}`;
}

export function lodgeStyleLabel(tenant?: TenantConfig): string | null {
  const t = tenant ?? loadTenantFile();
  const resolved = resolveJurisdiction(hintsFromTenant(t), { log: false });
  const fromCopyOrTenant = (t.style ?? "").trim();
  return fromCopyOrTenant || resolved.style || null;
}

export function defaultHeaderLine(tenant?: TenantConfig): string {
  const t = tenant ?? loadTenantFile();
  const copy = getPublicCopy(t);
  if (copy.headerLine) return copy.headerLine;
  const style = lodgeStyleLabel(t);
  return style ? `${style} · ${t.city}, ${t.state}` : `${t.city}, ${t.state}`;
}

export function defaultFooterLine(tenant?: TenantConfig): string {
  const t = tenant ?? loadTenantFile();
  const copy = getPublicCopy(t);
  if (copy.footerLine) return copy.footerLine;
  const style = lodgeStyleLabel(t);
  const name = `${t.name} No. ${t.number}`;
  return style
    ? `${name} ${style} · ${t.city}, ${t.state}`
    : `${name} · ${t.city}, ${t.state}`;
}

/** Accept only https Facebook URLs for public links and the home CTA. */
export function safeFacebookUrl(raw?: string | null): string | null {
  const u = (raw ?? "").trim();
  if (!u) return null;
  try {
    const url = new URL(u);
    if (url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase();
    const allowed = new Set([
      "www.facebook.com",
      "facebook.com",
      "m.facebook.com",
      "fb.com",
      "www.fb.com",
    ]);
    if (!allowed.has(host)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Whether the home intro should include a Facebook text link.
 *  An explicit empty facebookLinkText hides that link; the CTA button still uses facebookUrl.
 */
export function showInlineFacebookLink(
  facebookUrl: string | null | undefined,
  linkText?: string | null,
): boolean {
  if (!facebookUrl) return false;
  if (linkText !== undefined && linkText !== null && linkText.trim() === "") return false;
  return true;
}

/** Build a tel: href from a displayed phone number. */
export function telHref(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "");
  if (!digits) return "tel:";
  if (digits.startsWith("+")) return `tel:${digits}`;
  if (digits.length === 10) return `tel:+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `tel:+${digits}`;
  return `tel:${digits}`;
}

/** Allow only a safe root-relative path for configured public images. */
export function safePublicImageSrc(raw?: string | null): string | null {
  const u = (raw ?? "").trim();
  if (!u) return null;
  if (!u.startsWith("/") || u.startsWith("//") || u.includes("\\") || u.includes("..")) {
    return null;
  }
  if (!/^\/[A-Za-z0-9/_.:-]+$/.test(u)) return null;
  return u;
}
