import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/**
 * Which other sites our pages may use. Only Cashfree, for payments: scripts and
 * connections to anywhere else are blocked. Next.js needs 'unsafe-inline' for
 * its own start-up scripts, and its development tools need the extra two.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://*.cashfree.com${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' https://*.cashfree.com${isDev ? " ws:" : ""}`,
  "frame-src 'self' https://*.cashfree.com",
  "form-action 'self' https://*.cashfree.com",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "object-src 'none'",
].join("; ");

/** Browser rules that apply to every page. */
const securityHeaders = [
  // Other sites can't show our pages inside theirs, which stops trick clicks.
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  serverExternalPackages: ["mongodb"],
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  // The old onboarding screens are out of the sign-up flow. The dashboard sends
  // anyone who still owes their personal details to /auth/profile.
  async redirects() {
    return [
      { source: "/onboarding", destination: "/dashboard", permanent: false },
      { source: "/philosophy", destination: "/dashboard", permanent: false },
    ];
  },
};

export default nextConfig;
