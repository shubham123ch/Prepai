import type { NextConfig } from "next";

const apiOrigin = process.env.INTERNAL_API_ORIGIN?.trim() || "http://127.0.0.1:8000";
const authEmulatorOrigin =
  process.env.INTERNAL_AUTH_EMULATOR_ORIGIN?.trim() || "http://127.0.0.1:9099";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@prepai/shared-types", "@prepai/api-client"],
  async rewrites() {
    return [
      // Same-origin proxy for FastAPI backend
      {
        source: "/backend/health",
        destination: `${apiOrigin}/health`,
      },
      {
        source: "/backend/api/:path*",
        destination: `${apiOrigin}/api/:path*`,
      },
      // Same-origin proxy for local Firebase Auth Emulator
      {
        source: "/identitytoolkit.googleapis.com/:path*",
        destination: `${authEmulatorOrigin}/identitytoolkit.googleapis.com/:path*`,
      },
      {
        source: "/securetoken.googleapis.com/:path*",
        destination: `${authEmulatorOrigin}/securetoken.googleapis.com/:path*`,
      },
      {
        source: "/emulator/:path*",
        destination: `${authEmulatorOrigin}/emulator/:path*`,
      },
    ];
  },
};

export default nextConfig;
