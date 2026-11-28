import { randomBytes } from "crypto";

/** A unique id for imported rows (not a source-host id). */
export function createId(): string {
  return "c" + Date.now().toString(36) + randomBytes(8).toString("hex");
}
