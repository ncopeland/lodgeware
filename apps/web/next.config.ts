import type { NextConfig } from "next";
import { SECURITY_HEADERS } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // web-push uses Node http/https. Keep it out of the edge bundle.
  serverExternalPackages: ["web-push"],
  experimental: {
    // Contact form attachments (up to ~12 MB)
    serverActions: {
      bodySizeLimit: "15mb",
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: SECURITY_HEADERS,
      },
    ];
  },
};

export default nextConfig;
