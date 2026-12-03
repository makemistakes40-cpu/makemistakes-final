import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["mongodb"],
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  outputFileTracingIncludes: {
    "/api/buildos/**/*": ["./templates/**/*"],
    "/api/github/push": ["./templates/**/*"],
  },
};

export default nextConfig;
