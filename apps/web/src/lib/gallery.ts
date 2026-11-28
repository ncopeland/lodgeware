export const PER_PAGE_OPTIONS = [12, 24, 48, 96] as const;
export type PerPage = (typeof PER_PAGE_OPTIONS)[number];
export const DEFAULT_PER_PAGE: PerPage = 24;

const MONTHS: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

const MONTH = Object.keys(MONTHS)
  .map((m) => m[0].toUpperCase() + m.slice(1))
  .join("|");

const DATE_ONLY = new RegExp(`^(${MONTH})\\s+(\\d{1,2}),\\s+(\\d{4})$`);
const UNTITLED = new RegExp(
  `^Untitled album \\(\\d+ items\\),\\s+(${MONTH})\\s+(\\d{1,2}),\\s+(\\d{4})$`,
  "i",
);
const NAMED_DATE = new RegExp(
  `^(.+),\\s+(${MONTH})\\s+(\\d{1,2}),\\s+(\\d{4})$`,
);
const PHOTO_N = /^(.+?) \(photo \d+\)$/i;
const TRAILING_YEAR = /^(.+), (\d{4})$/;

export function isYearAlbum(name: string): boolean {
  return /^\d{4}$/.test(name);
}

/** Album label from an import title of the form 'Album / caption'. Null if it is not grouping. */
export function albumFromImportTitle(title: string): string | null {
  const t = (title || "").trim();
  if (!t) return null;
  const untitled = t.match(UNTITLED);
  if (untitled) return untitled[3];
  const dateOnly = t.match(DATE_ONLY);
  if (dateOnly) return dateOnly[3];
  const named = t.match(NAMED_DATE);
  if (named) return named[1];
  const photo = t.match(PHOTO_N);
  if (photo) return photo[1];
  const yearOnly = t.match(TRAILING_YEAR);
  if (yearOnly) return t;
  return null;
}

function utcDate(year: number, month: number, day: number): Date | null {
  if (!Number.isInteger(year) || year < 1800 || year > 2100) return null;
  if (month < 1 || month > 12) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > last) return null;
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
}

function parseNamedDate(
  monthName: string,
  dayRaw: string,
  yearRaw: string,
): Date | null {
  const month = MONTHS[monthName.toLowerCase()];
  if (!month) return null;
  return utcDate(Number(yearRaw), month, Number(dayRaw));
}

/** Pull a taken date from an import title or Facebook-style attribution. */
export function takenAtFromImport(
  title: string,
  attribution?: string | null,
  createdAt?: Date | null,
): Date | null {
  const t = (title || "").trim();
  const parsed =
    parseTitleDate(t) ?? parseAttributionDate(attribution || "") ?? null;
  if (!parsed) return null;
  if (createdAt && sameUtcDay(createdAt, parsed)) return createdAt;
  return parsed;
}

function parseTitleDate(t: string): Date | null {
  const untitled = t.match(UNTITLED);
  if (untitled) return parseNamedDate(untitled[1], untitled[2], untitled[3]);
  const dateOnly = t.match(DATE_ONLY);
  if (dateOnly) return parseNamedDate(dateOnly[1], dateOnly[2], dateOnly[3]);
  const named = t.match(NAMED_DATE);
  if (named) return parseNamedDate(named[2], named[3], named[4]);
  const yearOnly = t.match(TRAILING_YEAR);
  if (yearOnly) return utcDate(Number(yearOnly[2]), 1, 1);
  const photo = t.match(PHOTO_N);
  if (photo) {
    const inner = photo[1].match(TRAILING_YEAR);
    if (inner) return utcDate(Number(inner[2]), 1, 1);
  }
  return null;
}

function parseAttributionDate(attr: string): Date | null {
  const m = attr.trim().match(new RegExp(`(${MONTH})\\s+(\\d{1,2}),\\s+(\\d{4})`));
  if (!m) return null;
  return parseNamedDate(m[1], m[2], m[3]);
}

function sameUtcDay(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

export function albumSlug(name: string): string {
  const s = name
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return s || "album";
}

/** Stable unique slugs; later collisions get -2, -3, … */
export function uniqueAlbumSlugs(names: string[]): Map<string, string> {
  const used = new Set<string>();
  const map = new Map<string, string>();
  for (const name of [...names].sort((a, b) => a.localeCompare(b))) {
    let s = albumSlug(name);
    if (used.has(s)) {
      let i = 2;
      while (used.has(`${s}-${i}`)) i += 1;
      s = `${s}-${i}`;
    }
    used.add(s);
    map.set(name, s);
  }
  return map;
}

function firstString(
  sp: Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  const v = sp[key];
  if (Array.isArray(v)) return v[0];
  return v;
}

export function parseGalleryQuery(
  sp: Record<string, string | string[] | undefined> = {},
): { page: number; per: PerPage; albumSlug: string | null } {
  const perRaw = Number(firstString(sp, "per"));
  const per = (PER_PAGE_OPTIONS as readonly number[]).includes(perRaw)
    ? (perRaw as PerPage)
    : DEFAULT_PER_PAGE;
  const pageRaw = Number(firstString(sp, "page"));
  const page =
    Number.isInteger(pageRaw) && pageRaw > 0 ? Math.trunc(pageRaw) : 1;
  const album = (firstString(sp, "album") || "").trim();
  return { page, per, albumSlug: album || null };
}

export function galleryHref(opts: {
  page?: number;
  per?: number;
  album?: string | null;
}): string {
  const params = new URLSearchParams();
  if (opts.album) params.set("album", opts.album);
  if (opts.per && opts.per !== DEFAULT_PER_PAGE) {
    params.set("per", String(opts.per));
  }
  if (opts.page && opts.page > 1) params.set("page", String(opts.page));
  const q = params.toString();
  return q ? `/gallery?${q}` : "/gallery";
}

export function pageWindow(
  current: number,
  total: number,
): Array<number | "ellipsis"> {
  if (total <= 1) return total === 1 ? [1] : [];
  const set = new Set<number>();
  set.add(1);
  set.add(total);
  for (let p = current - 2; p <= current + 2; p += 1) {
    if (p >= 1 && p <= total) set.add(p);
  }
  const nums = [...set].sort((a, b) => a - b);
  const out: Array<number | "ellipsis"> = [];
  let prev = 0;
  for (const n of nums) {
    if (prev && n > prev + 1) {
      if (n === prev + 2) out.push(prev + 1);
      else out.push("ellipsis");
    }
    out.push(n);
    prev = n;
  }
  return out;
}

export function galleryThumbSrc(imagePath: string): string {
  if (!imagePath) return imagePath;
  const join = imagePath.includes("?") ? "&" : "?";
  return `${imagePath}${join}thumb=1`;
}

/**
 * Newest first by takenAt (photo / taken date), then createdAt, then
 * the original import sequence. Callers should backfill takenAt so new
 * and historic rows both have a value; COALESCE(takenAt, createdAt) is
 * the intended sort key.
 */
export const galleryNewestFirst = [
  { takenAt: "desc" as const },
  { createdAt: "desc" as const },
  { sortOrder: "asc" as const },
];

export type AlbumOption = {
  name: string;
  slug: string;
  count: number;
  sort: number;
};

export function arrangeAlbumOptions(
  rows: Array<{ name: string; slug: string; count: number; sort: number }>,
): AlbumOption[] {
  const named = rows
    .filter((r) => !isYearAlbum(r.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  const years = rows
    .filter((r) => isYearAlbum(r.name))
    .sort((a, b) => Number(b.name) - Number(a.name));
  return [...named, ...years];
}
