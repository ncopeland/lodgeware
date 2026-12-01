"use client";

import { usePathname } from "next/navigation";
import { setEditMode } from "@/lib/site-draft-actions";
import type { EditMode } from "@/lib/site-regions";
import { useEditChrome } from "@/components/EditMode";

export function EditModeBar({ mode }: { mode: EditMode }) {
  const path = usePathname() || "/";
  const chrome = useEditChrome();
  if (!chrome) return null;
  const shown = mode === "preview" ? "preview" : "edit";
  return (
    <div className="edit-mode-bar" role="region" aria-label="Website edit mode">
      <p>
        {shown === "preview"
          ? "Preview of drafts. Visitors still see the saved page until you confirm."
          : "Edit mode. Save as a draft, then confirm before it goes live."}
      </p>
      <form action={setEditMode}>
        <input type="hidden" name="returnTo" value={path} />
        <button type="submit" name="mode" value={shown === "preview" ? "edit" : "preview"}>
          {shown === "preview" ? "Back to editing" : "Preview drafts"}
        </button>
      </form>
      <a href="/portal/site/builder">Review and confirm</a>
    </div>
  );
}
