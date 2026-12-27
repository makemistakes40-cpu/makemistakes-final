import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["mongodb", "pdf-parse", "pdfjs-dist", "@napi-rs/canvas"],
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  // The old onboarding screens are out of the sign-up flow. The dashboard sends
  // anyone who still owes their personal details to /auth/profile.
  async redirects() {
    return [
      { source: "/onboarding", destination: "/dashboard", permanent: false },
      { source: "/philosophy", destination: "/dashboard", permanent: false },
    ];
  },
  outputFileTracingIncludes: {
    "/api/buildos/**/*": ["./templates/**/*"],
    "/api/github/push": ["./templates/**/*"],
  },
};

export default nextConfig;
