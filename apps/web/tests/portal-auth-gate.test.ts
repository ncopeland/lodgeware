import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { middleware } from "../src/middleware.ts";
import {
  findProtectedContent,
  isInternalListenHost,
  isMembersApiPath,
  isMembersOnlyPath,
  isMembersPagePath,
  isSafeLoginLocation,
  loginCallbackUrl,
  loginRedirectLocation,
  loginRedirectPath,
  requestPublicOrigin,
} from "../src/lib/members-auth-gate.ts";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "app");
const TEST_ORIGIN = "https://lodge.example";

function discoverRoutes(folder: string, fileNames: Set<string>): string[] {
  const root = join(APP_DIR, folder);
  const routes: string[] = [];

  function walk(dir: string) {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile() || !fileNames.has(entry.name)) continue;
      const rel = relative(root, dir).replace(/\\/g, "/");
      const segs = [folder, ...(rel && rel !== "." ? rel.split("/") : [])]
        .flatMap((seg) => {
          if (!seg || (seg.startsWith("(") && seg.endsWith(")"))) return [];
          if (seg.startsWith("[") && seg.endsWith("]")) return ["x"];
          return [seg];
        });
      routes.push(`/${segs.join("/")}`);
    }
  }

  walk(root);
  return [...new Set(routes)].sort();
}

function portalPageRoutes(): string[] {
  return discoverRoutes("portal", new Set(["page.tsx", "page.ts", "page.jsx", "page.js"]));
}

function portalApiRoutes(): string[] {
  return discoverRoutes("api/portal", new Set(["route.ts", "route.js"]));
}

function otherMembersPageRoutes(): string[] {
  return [
    ...discoverRoutes("setup", new Set(["page.tsx", "page.ts"])),
    ...discoverRoutes("admin", new Set(["page.tsx", "page.ts"])),
  ];
}

function otherMembersApiRoutes(): string[] {
  return [
    ...discoverRoutes("api/push", new Set(["route.ts", "route.js"])),
    ...discoverRoutes("api/admin", new Set(["route.ts", "route.js"])),
  ];
}

async function runMiddleware(
  path: string,
  init?: { headers?: Record<string, string>; method?: string; origin?: string },
) {
  if (!process.env.NEXTAUTH_SECRET) {
    process.env.NEXTAUTH_SECRET = "portal-auth-gate-test-secret";
  }
  process.env.NEXTAUTH_URL = init?.origin ? undefined as never : (process.env.NEXTAUTH_URL || TEST_ORIGIN);
  if (init && "origin" in init) {
    if (init.origin) process.env.NEXTAUTH_URL = init.origin;
    else delete process.env.NEXTAUTH_URL;
  }
  const url = new URL(path, "http://localhost:3047");
  const req = new NextRequest(url, {
    method: init?.method ?? "GET",
    headers: init?.headers,
  });
  const res = await middleware(req);
  const body = await res.text();
  return { res, body, status: res.status, location: res.headers.get("location") ?? "" };
}

test("loginCallbackUrl drops RSC prefetch query keys", () => {
  assert.equal(loginCallbackUrl("/portal/officers"), "/portal/officers");
  const rsc = new URLSearchParams({ _rsc: "abc", tab: "1" });
  assert.equal(loginCallbackUrl("/portal/officers", rsc), "/portal/officers?tab=1");
});

test("login redirect helpers build an absolute public Location", () => {
  assert.equal(loginRedirectPath("/portal/officers"), "/login?callbackUrl=%2Fportal%2Fofficers");
  assert.equal(
    loginRedirectLocation("/portal/officers", undefined, "https://lodge.example.org"),
    "https://lodge.example.org/login?callbackUrl=%2Fportal%2Fofficers",
  );
  const rsc = new URLSearchParams({ _rsc: "abc", tab: "1" });
  assert.equal(
    loginRedirectLocation("/portal/officers", rsc, "https://other.example.org"),
    "https://other.example.org/login?callbackUrl=%2Fportal%2Fofficers%3Ftab%3D1",
  );
  // Next.js middleware does `new URL(location)` with no base — it must parse.
  assert.equal(new URL(loginRedirectLocation("/portal", undefined, "https://lodge.example")).pathname, "/login");
  assert.equal(isSafeLoginLocation("/login?callbackUrl=%2Fportal"), false);
  assert.equal(isSafeLoginLocation("https://localhost:5103/login?callbackUrl=%2Fportal", "https://lodge.example.org"), false);
});

test("requestPublicOrigin prefers NEXTAUTH_URL over forwarded or listen hosts", () => {
  assert.equal(isInternalListenHost("localhost:5103"), true);
  assert.equal(isInternalListenHost("127.0.0.1:3047"), true);
  assert.equal(isInternalListenHost("lodge.example.org"), false);

  assert.equal(
    requestPublicOrigin({
      nextAuthUrl: "https://lodge.example.org",
      forwardedHost: "evil.example",
      forwardedProto: "https",
      host: "localhost:5103",
      requestOrigin: "http://localhost:5103",
    }),
    "https://lodge.example.org",
  );

  assert.equal(
    requestPublicOrigin({
      nextAuthUrl: null,
      forwardedHost: "lodge.example.org",
      forwardedProto: "https",
      host: "localhost:5103",
      requestOrigin: "http://localhost:5103",
    }),
    "https://lodge.example.org",
  );

  assert.equal(
    requestPublicOrigin({
      nextAuthUrl: null,
      forwardedHost: "localhost:5103",
      forwardedProto: "https",
      host: "localhost:5103",
      requestOrigin: "http://localhost:5103",
    }),
    "http://localhost:5103",
  );
});

test("members path helpers classify portal, setup, admin, and APIs", () => {
  for (const path of ["/portal", "/portal/", "/portal/officers", "/portal/chat/x", "/setup", "/admin/users"]) {
    assert.equal(isMembersPagePath(path), true, path);
    assert.equal(isMembersOnlyPath(path), true, path);
    assert.equal(isMembersApiPath(path), false, path);
  }
  for (const path of ["/api/portal", "/api/portal/minutes/x", "/api/push/subscribe", "/api/admin/x"]) {
    assert.equal(isMembersApiPath(path), true, path);
    assert.equal(isMembersOnlyPath(path), true, path);
    assert.equal(isMembersPagePath(path), false, path);
  }
  for (const path of ["/", "/login", "/officers", "/past-masters", "/api/auth/session", "/portal-of-foo", "/api/auth/signin"]) {
    assert.equal(isMembersOnlyPath(path), false, path);
  }
});

test("discovers at least the known members-portal pages", () => {
  const pages = portalPageRoutes();
  assert.ok(pages.includes("/portal"), pages.join(", "));
  assert.ok(pages.includes("/portal/officers"), pages.join(", "));
  assert.ok(pages.length >= 8, `expected a full portal tree, got ${pages.join(", ")}`);
});

test("crawls every portal route signed-out and finds no protected content (plain, RSC header, ?_rsc=)", async () => {
  process.env.NEXTAUTH_URL = TEST_ORIGIN;
  const pages = portalPageRoutes();
  assert.ok(pages.length > 0, "no portal pages discovered");

  for (const path of pages) {
    const variants: { label: string; url: string; headers?: Record<string, string> }[] = [
      { label: "plain", url: path },
      { label: "RSC header", url: path, headers: { RSC: "1", "Next-Router-Prefetch": "1" } },
      { label: "?_rsc=", url: `${path}?_rsc=1`, headers: { RSC: "1" } },
    ];
    for (const variant of variants) {
      const { status, location, body } = await runMiddleware(variant.url, { headers: variant.headers });
      const ctx = `${path} (${variant.label})`;
      assert.ok(status === 307 || status === 308, `${ctx}: expected redirect, got ${status}`);
      assert.equal(isSafeLoginLocation(location, TEST_ORIGIN), true, `${ctx}: Location ${location}`);
      assert.equal(location.includes("localhost"), false, `${ctx}: Location ${location}`);
      const expectedCb = loginCallbackUrl(path, new URL(variant.url, "http://localhost:3047").searchParams);
      assert.equal(new URL(location).searchParams.get("callbackUrl"), expectedCb, `${ctx}: callbackUrl`);
      assert.ok(body.length < 2048, `${ctx}: body too large (${body.length})`);
      const hits = findProtectedContent(body);
      assert.deepEqual(hits, [], `${ctx}: protected markers in body: ${hits.join("; ")}`);
      assert.equal(body.includes("Officer chairs"), false, `${ctx}: officers copy leaked`);
    }
  }
});

test("crawls other members-only pages signed-out (setup, admin) the same way", async () => {
  process.env.NEXTAUTH_URL = TEST_ORIGIN;
  const pages = otherMembersPageRoutes();
  for (const path of pages) {
    const { status, location, body } = await runMiddleware(path);
    assert.ok(status === 307 || status === 308, `${path}: ${status}`);
    assert.equal(isSafeLoginLocation(location, TEST_ORIGIN), true, `${path}: ${location}`);
    assert.equal(findProtectedContent(body).length, 0, path);
    const rsc = await runMiddleware(`${path}?_rsc=1`, { headers: { RSC: "1" } });
    assert.ok(rsc.status === 307 || rsc.status === 308, `${path} RSC: ${rsc.status}`);
    assert.equal(isSafeLoginLocation(rsc.location, TEST_ORIGIN), true, `${path} RSC: ${rsc.location}`);
    assert.equal(findProtectedContent(rsc.body).length, 0, `${path} RSC`);
  }
});

test("signed-out members APIs return 401 and no protected content, including RSC-style requests", async () => {
  const apis = [...portalApiRoutes(), ...otherMembersApiRoutes()];
  assert.ok(apis.some((p) => p.startsWith("/api/portal")), `expected /api/portal routes, got ${apis.join(", ")}`);
  for (const path of apis) {
    for (const variant of [
      { label: "plain", url: path },
      { label: "RSC header", url: path, headers: { RSC: "1" } as Record<string, string> },
    ]) {
      const { status, body } = await runMiddleware(variant.url, { headers: variant.headers });
      assert.equal(status, 401, `${path} (${variant.label})`);
      assert.equal(findProtectedContent(body).length, 0, `${path} (${variant.label})`);
      assert.match(body, /Unauthorized/);
    }
  }
});

test("public and auth routes are not redirected by the members gate", async () => {
  for (const path of ["/", "/login", "/officers", "/past-masters", "/history", "/api/auth/session"]) {
    const { status, location, body } = await runMiddleware(path);
    assert.equal(status, 200, `${path}: ${status} ${location}`);
    assert.equal(location, "");
    assert.equal(findProtectedContent(body).length, 0, path);
  }
});

test("signed-out redirect uses the configured public host when the request is on an internal listen address", async () => {
  process.env.NEXTAUTH_SECRET = "portal-auth-gate-test-secret";
  process.env.NEXTAUTH_URL = "https://lodge.example.org";
  const url = new URL("/portal/officers", "http://localhost:5103");
  const req = new NextRequest(url, {
    headers: {
      host: "localhost:5103",
      "x-forwarded-host": "evil.example",
      "x-forwarded-proto": "https",
    },
  });
  const res = await middleware(req);
  const location = res.headers.get("location") ?? "";
  assert.ok(res.status === 307 || res.status === 308, String(res.status));
  assert.equal(location, "https://lodge.example.org/login?callbackUrl=%2Fportal%2Fofficers");
  assert.equal(location.includes("localhost"), false);
  assert.equal(location.includes("5103"), false);
  assert.equal(location.includes("evil.example"), false);
  // Must be parseable as an absolute URL (Next.js middleware requirement).
  assert.equal(new URL(location).origin, "https://lodge.example.org");
});
