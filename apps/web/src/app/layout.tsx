import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { getLodge, loadTenantFile } from "@/lib/tenant";
import { prisma } from "@/lib/db";
import {
  defaultFooterLine,
  defaultHeaderLine,
  getPublicCopy,
  lodgeDisplayName,
  lodgeStyleLabel,
  safePublicImageSrc,
} from "@/lib/public-copy";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { Providers } from "@/components/Providers";
import { RegisterSW } from "@/components/RegisterSW";
import { getModules } from "@/lib/tenant";
import "./globals.css";

// Bundled latin fonts (SIL Open Font License). Build does not fetch Google Fonts.
const dmSans = localFont({
  src: [
    { path: "../fonts/dm-sans-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../fonts/dm-sans-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "../fonts/dm-sans-latin-600-normal.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-sans",
  display: "swap",
});

const sourceSerif = localFont({
  src: [
    { path: "../fonts/source-serif-4-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../fonts/source-serif-4-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "../fonts/source-serif-4-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-serif",
  display: "swap",
});

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  try {
    const lodge = await getLodge();
    const tenant = loadTenantFile();
    const copy = getPublicCopy(tenant);
    const display = lodgeDisplayName(tenant);
    const titleDefault =
      copy.titleDefault ?? `${display} | ${lodge.city}, ${lodge.state}`;
    const titleTemplate = copy.titleTemplate ?? `%s | ${display}`;
    const schedule = [lodge.statedMeeting, lodge.meetingTime].filter(Boolean).join(" ");
    const style = lodgeStyleLabel(tenant);
    const description =
      copy.metaDescription ??
      `${display}${style ? ` ${style}` : ""}, ${lodge.city}, ${lodge.state}.${schedule ? ` Stated meetings ${schedule}.` : ""}`.trim();
    return {
      title: { default: titleDefault, template: titleTemplate },
      description,
      applicationName: copy.applicationName ?? "LodgeWare",
      manifest: "/manifest.webmanifest",
      appleWebApp: {
        capable: true,
        statusBarStyle: "default",
        title: copy.shortName ?? display,
      },
      icons: {
        icon: [
          { url: "/favicon.ico", sizes: "48x48" },
          { url: "/icon-32.png", sizes: "32x32", type: "image/png" },
          { url: "/icon.svg", type: "image/svg+xml" },
          { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
        ],
        shortcut: ["/favicon.ico"],
        apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
      },
      formatDetection: {
        telephone: false,
        email: false,
        address: true,
      },
    };
  } catch {
    return { title: "LodgeWare", manifest: "/manifest.webmanifest" };
  }
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#1a2744" },
    { media: "(prefers-color-scheme: dark)", color: "#1a2744" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  let lodge: Awaited<ReturnType<typeof getLodge>> | null = null;
  try {
    lodge = await getLodge();
  } catch {
    lodge = null;
  }

  const tenant = (() => {
    try {
      return loadTenantFile();
    } catch {
      return null;
    }
  })();
  const copy = tenant ? getPublicCopy(tenant) : {};
  let navPages: { slug: string; title: string }[] = [];
  if (lodge) {
    try {
      navPages = await prisma.contentPage.findMany({
        where: { lodgeId: lodge.id, custom: true, published: true },
        orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
        select: { slug: true, title: true },
      });
    } catch {
      navPages = [];
    }
  }
  const modules = lodge ? getModules(lodge) : null;

  const style = lodge
    ? ({
        ["--primary" as string]: lodge.primaryColor,
        ["--accent" as string]: lodge.accentColor,
        ["--bg" as string]: lodge.bgColor,
        ["--ink" as string]: lodge.inkColor,
      } as React.CSSProperties)
    : undefined;

  const theme = lodge?.primaryColor ?? "#1a2744";

  return (
    <html lang="en" className={`${dmSans.variable} ${sourceSerif.variable}`}>
      <head>
        <meta name="theme-color" content={theme} />
        {/* Hotfix: if the address bar carries embedded credentials
            (https://user:pass@host/...), Firefox rejects every script fetch
            ("url with embedded credentials"), so saves and sign-in checks fail.
            Reload the same address without them; the browser keeps the
            basic-auth login cached, so no new prompt appears. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var u=new URL(document.URL);if(u.username||u.password){u.username='';u.password='';window.location.replace(u.href);}}catch(e){}})();",
          }}
        />
      </head>
      <body style={style}>
        <Providers>
          <RegisterSW />
          <SiteHeader
            lodgeName={lodge?.name ?? tenant?.name ?? "Lodge"}
            number={lodge?.number ?? tenant?.number ?? ""}
            headerLine={tenant ? defaultHeaderLine(tenant) : ""}
            showCalendar={modules ? modules.calendar : true}
            pages={navPages}
            markSrc={safePublicImageSrc(tenant?.branding?.mark) ?? "/brand-mark-72.webp"}
          />
          <main>{children}</main>
          <SiteFooter
            footerLine={tenant ? defaultFooterLine(tenant) : ""}
            jurisdictionUrl={copy.jurisdictionUrl}
            jurisdictionLinkText={copy.jurisdictionLinkText}
            showCalendar={modules ? modules.calendar : true}
          />
        </Providers>
      </body>
    </html>
  );
}
