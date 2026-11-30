"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOfficer } from "@/lib/officer-auth";
import {
  MinutesListenError,
  discardMinutesDraft,
  publishMinutesDraft,
  setMinutesRecordingAllowed,
} from "@/lib/minutes-listen";

function back(raw: FormDataEntryValue | null) {
  const v = String(raw || "");
  if (v === "/portal/sisec" || v === "/portal/minutes") return v;
  return "/portal/minutes";
}

function fail(base: string, e: unknown) {
  const msg = e instanceof Error ? e.message : "Could not save.";
  redirect(`${base}?err=${encodeURIComponent(msg.slice(0, 240))}&at=minutes-listen`);
}

export async function saveMinutesRecordingPermission(formData: FormData) {
  const base = back(formData.get("returnTo"));
  try {
    const ctx = await requireOfficer();
    const allowed = formData.get("allowed") === "1";
    await setMinutesRecordingAllowed(ctx, allowed, formData.get("confirmRules") === "on");
  } catch (e) {
    if (e instanceof MinutesListenError || e instanceof Error) fail(base, e);
    throw e;
  }
  revalidatePath("/portal/minutes");
  revalidatePath("/portal/sisec");
  redirect(`${base}?ok=${encodeURIComponent("Recording permission saved.")}#minutes-listen`);
}

export async function publishMinutesDraftAction(formData: FormData) {
  const base = back(formData.get("returnTo"));
  try {
    const ctx = await requireOfficer();
    await publishMinutesDraft(ctx, String(formData.get("id") || ""), {
      title: String(formData.get("title") || ""),
      meetingDate: String(formData.get("meetingDate") || ""),
      kind: String(formData.get("kind") || ""),
      summary: String(formData.get("summary") || ""),
    });
  } catch (e) {
    fail(base, e);
  }
  revalidatePath("/portal/minutes");
  revalidatePath("/portal/sisec");
  redirect(`${base}?ok=${encodeURIComponent("Draft published into the minutes archive.")}#minutes-listen`);
}

export async function discardMinutesDraftAction(formData: FormData) {
  const base = back(formData.get("returnTo"));
  try {
    const ctx = await requireOfficer();
    await discardMinutesDraft(ctx, String(formData.get("id") || ""));
  } catch (e) {
    fail(base, e);
  }
  revalidatePath("/portal/minutes");
  revalidatePath("/portal/sisec");
  redirect(`${base}?ok=${encodeURIComponent("Draft discarded. It was not published.")}#minutes-listen`);
}
