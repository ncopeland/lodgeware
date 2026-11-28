import { Suspense } from "react";
import { lodgeDisplayName } from "@/lib/public-copy";
import { ResetForm } from "./ResetForm";

export const dynamic = "force-dynamic";

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetForm lodgeName={lodgeDisplayName()} />
    </Suspense>
  );
}
