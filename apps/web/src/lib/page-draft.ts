export const PAGE_DRAFT_PREFIX = "lodgeware:page-draft:";

export function pageDraftKey(slug: string): string {
  return `${PAGE_DRAFT_PREFIX}${slug}`;
}

export type PageDraft = {
  title: string;
  body: string;
  savedAt: number;
};

export function parsePageDraft(raw: string | null | undefined): PageDraft | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PageDraft>;
    if (typeof value?.title !== "string" || typeof value?.body !== "string") {
      return null;
    }
    return {
      title: value.title,
      body: value.body,
      savedAt: typeof value.savedAt === "number" ? value.savedAt : 0,
    };
  } catch {
    return null;
  }
}

export function serializePageDraft(draft: PageDraft): string {
  return JSON.stringify({
    title: draft.title,
    body: draft.body,
    savedAt: draft.savedAt,
  });
}

export function draftDiffersFromSaved(
  draft: Pick<PageDraft, "title" | "body">,
  saved: { title: string; body: string },
): boolean {
  return draft.title !== saved.title || draft.body !== saved.body;
}
