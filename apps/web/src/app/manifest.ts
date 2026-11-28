import type { MetadataRoute } from "next";
import { getLodge, loadTenantFile } from "@/lib/tenant";
import { getPublicCopy, lodgeDisplayName } from "@/lib/public-copy";

export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  try {
    const lodge = await getLodge();
    const tenant = loadTenantFile();
    const copy = getPublicCopy(tenant);
    const display = lodgeDisplayName(tenant);
    return {
      name: display,
      short_name: copy.shortName ?? display,
      description:
        copy.manifestDescription ??
        copy.metaDescription ??
        `${display} — trestleboard, calendar, dues, and more.`,
      start_url: "/portal",
      scope: "/",
      display: "standalone",
      orientation: "portrait-primary",
      background_color: lodge.bgColor || "#f4f1e8",
      theme_color: lodge.primaryColor || "#1a2744",
      categories: ["lifestyle", "social"],
      icons: [
        {
          src: "/icon-192.png",
          sizes: "192x192",
          type: "image/png",
          purpose: "any",
        },
        {
          src: "/icon-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        },
        {
          src: "/icon.svg",
          sizes: "any",
          type: "image/svg+xml",
          purpose: "any",
        },
      ],
    };
  } catch {
    return {
      name: "LodgeWare",
      short_name: "LodgeWare",
      start_url: "/",
      display: "standalone",
      icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }],
    };
  }
}
