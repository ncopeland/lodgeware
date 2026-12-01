import { randomBytes } from "node:crypto";
import { decode, encode } from "next-auth/jwt";

const MAX_AGE = 60 * 60 * 8;

export function demoSessionCookieName(nextAuthUrl: string | undefined): string {
  return (nextAuthUrl ?? "").startsWith("https://")
    ? "__Secure-next-auth.session-token"
    : "next-auth.session-token";
}

export function demoSessionCookieSecure(nextAuthUrl: string | undefined): boolean {
  return (nextAuthUrl ?? "").startsWith("https://");
}

/** A NextAuth session for the shared demo account. No gate password is stored in it. */
export async function encodeDemoSession(user: { id: string; email: string; name: string | null }, lodgeId: string) {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("NEXTAUTH_SECRET is required");
  const demoSession = randomBytes(16).toString("hex");
  const token = await encode({
    token: {
      sub: user.id,
      email: user.email,
      name: user.name ?? "Demo Secretary",
      role: "secretary",
      lodgeId,
      demoSession,
    },
    secret,
    maxAge: MAX_AGE,
  });
  return { token, demoSession, maxAge: MAX_AGE };
}

function sessionChunks(cookieHeader: string): string {
  const chunks: { name: string; value: string }[] = [];
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const name = trimmed.slice(0, eq);
    if (
      name === "next-auth.session-token" ||
      name.startsWith("next-auth.session-token.") ||
      name.startsWith("__Secure-next-auth.session-token")
    ) {
      chunks.push({ name, value: decodeURIComponent(trimmed.slice(eq + 1)) });
    }
  }
  chunks.sort((a, b) => a.name.localeCompare(b.name));
  return chunks.map((chunk) => chunk.value).join("");
}

export async function demoSessionId(req: Request, secret: string | undefined): Promise<string> {
  if (!secret) return "";
  const token = sessionChunks(req.headers.get("cookie") || "");
  if (!token) return "";
  try {
    const payload = await decode({ token, secret });
    return typeof payload?.demoSession === "string" ? payload.demoSession : "";
  } catch {
    return "";
  }
}
