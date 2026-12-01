"use client";

import { usePathname } from "next/navigation";
import { setEditMode } from "@/lib/site-draft-actions";
import type { EditMode } from "@/lib/site-regions";

export function EditModeBar({ mode }: { mode: EditMode }) {
  const path = usePathname() || "/";
  return (
    <div className="edit-mode-bar" role="region" aria-label="Website edit mode">
      <p>
        {mode === "preview"
          ? "Preview of drafts. Visitors still see the saved page until you confirm."
          : mode === "edit"
            ? "Edit mode. Save as a draft, then confirm before it goes live."
            : "You can edit this public page. Changes stay drafts until you confirm."}
      </p>
      {mode !== "edit" ? (
        <form action={setEditMode}>
          <input type="hidden" name="returnTo" value={path} />
          <button type="submit" name="mode" value="edit">
            Edit mode
          </button>
        </form>
      ) : null}
      <form action={setEditMode}>
        <input type="hidden" name="returnTo" value={path} />
        <button type="submit" name="mode" value={mode === "preview" ? "edit" : "preview"}>
          {mode === "preview" ? "Back to editing" : "Preview drafts"}
        </button>
      </form>
      {mode !== "off" ? (
        <form action={setEditMode}>
          <input type="hidden" name="returnTo" value={path} />
          <button type="submit" name="mode" value="off">
            Close edit mode
          </button>
        </form>
      ) : null}
      <a href="/portal/site/builder">Review and confirm</a>
    </div>
  );
}
