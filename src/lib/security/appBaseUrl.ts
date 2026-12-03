const TRUSTED_HOST_PATTERN =
  /^(?:(?:[a-z0-9-]+\.)*makemistakes\.in|[a-z0-9-]+\.vercel\.app|localhost|127\.0\.0\.1)(?::\d{1,5})?$/i;

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function isLocalOrigin(origin: string): boolean {
  return /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin);
}

/**
 * Resolves the canonical public base URL for OAuth redirects and callbacks.
 *
 * Priority:
 * 1. Explicit `NEXT_PUBLIC_APP_URL` or `APP_URL` environment variable.
 * 2. Trusted forwarded host (`x-forwarded-host` / `host`) or request URL origin
 *    (so `https://makemistakes.in`, `https://www.makemistakes.in`, preview URLs,
 *    and `http://localhost:3000` all resolve to their active origin).
 * 3. Vercel deployment URL env fallback (`VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL`).
 * 4. `"http://localhost:3000"` for local development fallback.
 */
export function resolveAppBaseUrl(req?: Request): string {
  const configured = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    ""
  ).trim();
  if (configured) {
    return stripTrailingSlash(configured);
  }

  if (req) {
    const rawForwardedHost = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
    const host = rawForwardedHost.split(",")[0].trim();
    if (host && TRUSTED_HOST_PATTERN.test(host)) {
      const rawProto = req.headers.get("x-forwarded-proto") || "";
      const proto = rawProto.split(",")[0].trim().toLowerCase();
      const scheme =
        proto === "https" || proto === "http"
          ? proto
          : /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(host)
            ? "http"
            : "https";
      return `${scheme}://${host}`;
    }

    try {
      const origin = new URL(req.url).origin;
      if (origin && origin !== "null") {
        // On serverless runtimes where req.url can appear as localhost behind a proxy,
        // prefer Vercel's production/deployment URL if available.
        if (!isLocalOrigin(origin)) {
          return stripTrailingSlash(origin);
        }
        const vercelFallback =
          process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
        if (!vercelFallback) {
          return stripTrailingSlash(origin);
        }
      }
    } catch {
      /* ignore malformed req.url */
    }
  }

  const vercelHost = (
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    process.env.VERCEL_URL ||
    ""
  ).trim();
  if (vercelHost) {
    const cleanHost = vercelHost.replace(/^https?:\/\//i, "");
    return stripTrailingSlash(`https://${cleanHost}`);
  }

  return "http://localhost:3000";
}
