import { NextResponse, type NextRequest } from "next/server";
import { SECURITY_HEADERS } from "@/lib/security-headers";
import { clientIpFrom, rateLimitLogin } from "@/lib/auth-rate-limit";

function withSecurityHeaders(res: NextResponse) {
  for (const h of SECURITY_HEADERS) {
    res.headers.set(h.key, h.value);
  }
  return res;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isLoginPost =
    req.method === "POST" &&
    (pathname === "/api/auth/callback/credentials" ||
      pathname === "/api/auth/signin/credentials");

  if (isLoginPost) {
    let email: string | undefined;
    try {
      const form = await req.clone().formData();
      const raw = form.get("email") ?? form.get("username");
      if (typeof raw === "string") email = raw;
    } catch {
      /* body may not be form-encoded */
    }
    const limit = rateLimitLogin(clientIpFrom(req.headers), email);
    if (!limit.ok) {
      return withSecurityHeaders(
        NextResponse.json(
          { error: "Too many sign-in attempts. Try again later." },
          {
            status: 429,
            headers: { "Retry-After": String(limit.retryAfterSec) },
          },
        ),
      );
    }
  }

  return withSecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico|icon-|.*\\.(?:png|jpg|svg|ico|webmanifest)$).*)",
    },
  ],
};
