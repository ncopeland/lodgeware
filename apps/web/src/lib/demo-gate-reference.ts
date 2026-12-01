import { signInDemoSecretary } from "@/lib/demo-mode";

/**
 * Reference for a lodge's existing demo gate.
 * Call this only after that gate's own password check succeeds.
 * This is not a second gate, and it is not mounted as a page or route.
 */
export async function handoffAfterDemoGate(request: Request) {
  return signInDemoSecretary(request);
}
