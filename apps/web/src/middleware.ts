import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { SECURITY_HEADERS } from "@/lib/security-headers";
import { clientIpFrom, rateLimitLogin } from "@/lib/auth-rate-limit";
import {
  isMembersApiPath,
  isMembersPagePath,
  loginRedirectLocation,
  requestPublicOrigin,
} from "@/lib/members-auth-gate";
import { BUILDER_ROBOTS, isSiteBuilderPath } from "@/lib/site-builder";
import { EDIT_COOKIE } from "@/lib/site-regions";
import { demoSessionMayOpen } from "@/lib/demo-access";

function withSecurityHeaders(res: NextResponse) {
  for (const h of SECURITY_HEADERS) {
    res.headers.set(h.key, h.value);
  }
  return res;
}

function finish(req: NextRequest, res: NextResponse) {
  const editing =
    req.cookies.get(EDIT_COOKIE)?.value === "edit" ||
    req.cookies.get(EDIT_COOKIE)?.value === "preview";
  if (isSiteBuilderPath(req.nextUrl.pathname) || editing) {
    res.headers.set("X-Robots-Tag", BUILDER_ROBOTS);
    res.headers.set("Cache-Control", "private, no-store");
  }
  return withSecurityHeaders(res);
}

async function hasSessionJwt(req: NextRequest): Promise<boolean> {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) return false;
  const token = await getToken({ req, secret });
  return Boolean(token);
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
      return finish(
        req,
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

  const secret = process.env.NEXTAUTH_SECRET;
  if (secret) {
    const token = await getToken({ req, secret });
    const email = typeof token?.email === "string" ? token.email : "";
    if (email && !demoSessionMayOpen(email, pathname)) {
      if (isMembersApiPath(pathname) || pathname.startsWith("/api/")) {
        return finish(req, NextResponse.json({ error: "Demo mode hides member records." }, { status: 403 }));
      }
      const home = req.nextUrl.clone();
      home.pathname = "/portal";
      home.search = "?demo=private";
      return finish(req, NextResponse.redirect(home));
    }
  }

  if (isMembersPagePath(pathname) || isMembersApiPath(pathname)) {
    if (!(await hasSessionJwt(req))) {
      if (isMembersApiPath(pathname)) {
        return finish(req, NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
      }
      // Next.js middleware requires an absolute Location. Build it from the
      // configured public site URL (NEXTAUTH_URL), not the internal listen
      // host. X-Forwarded-Host is only a fallback when NEXTAUTH_URL is unset;
      // a spoofed header must not override the configured origin.
      const origin = requestPublicOrigin({
        nextAuthUrl: process.env.NEXTAUTH_URL,
        forwardedHost: req.headers.get("x-forwarded-host"),
        forwardedProto: req.headers.get("x-forwarded-proto"),
        host: req.headers.get("host"),
        requestOrigin: req.nextUrl.origin,
      });
      const location = loginRedirectLocation(pathname, req.nextUrl.searchParams, origin);
      return finish(req, NextResponse.redirect(location));
    }
  }

  return finish(req, NextResponse.next());
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico|icon-|.*\\.(?:png|jpg|svg|ico|webmanifest)$).*)",
    },
  ],
};
