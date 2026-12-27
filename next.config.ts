import type { NextConfig } from "next";
const config: NextConfig = {
  devIndicators: false,
  headers: async () => [{ source: "/:path*", headers: [
    { key: "Referrer-Policy", value: "no-referrer" }, // sign-in links must not leak to other sites
    { key: "X-Frame-Options", value: "SAMEORIGIN" }, { key: "X-Content-Type-Options", value: "nosniff" },
  ] }],
  serverExternalPackages: ["better-sqlite3", "pg", "mammoth", "unpdf"],
  experimental: { serverActions: { bodySizeLimit: "12mb" } },
};
export default config;
