import crypto from "crypto";
import { getSessionSecret } from "@/lib/security/sessionSecret";

export const GOOGLE_OAUTH_COOKIE_NAME = "makemistakes_google_oauth";
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

const ALLOWED_AUTH_ORIGINS = new Set([
  "/auth/student/login",
  "/auth/student/signup",
  "/auth/login",
  "/auth/signup",
  "/auth/signin",
]);

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
}

export interface GoogleOAuthStatePayload {
  state: string;
  codeVerifier: string;
  originPath: string;
  iat: number;
  exp: number;
}

export function getGoogleOAuthConfig(): GoogleOAuthConfig | null {
  const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) {
    return null;
  }
  return { clientId, clientSecret };
}

export function sanitizeAuthOriginPath(raw: string | null | undefined): string {
  const candidate = (raw || "").trim();
  if (candidate && ALLOWED_AUTH_ORIGINS.has(candidate)) {
    return candidate;
  }
  return "/auth/student/login";
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(input: string): string {
  let base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4) {
    base64 += "=";
  }
  return Buffer.from(base64, "base64").toString("utf-8");
}

export function createPkceChallenge(codeVerifier: string): string {
  const digest = crypto.createHash("sha256").update(codeVerifier).digest();
  return base64UrlEncode(digest);
}

/**
 * Generates an unpredictable CSRF state + PKCE code verifier and signs them into
 * a short-lived cookie token so the callback can verify both without extra DB state.
 */
export function createGoogleOAuthState(originPathInput?: string | null): {
  state: string;
  codeChallenge: string;
  cookieToken: string;
  originPath: string;
} {
  const state = crypto.randomBytes(24).toString("base64url");
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = createPkceChallenge(codeVerifier);
  const originPath = sanitizeAuthOriginPath(originPathInput);
  const now = Math.floor(Date.now() / 1000);

  const payload: GoogleOAuthStatePayload = {
    state,
    codeVerifier,
    originPath,
    iat: now,
    exp: now + Math.floor(OAUTH_STATE_TTL_MS / 1000),
  };

  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = base64UrlEncode(
    crypto.createHmac("sha256", getSessionSecret()).update(encodedPayload).digest()
  );

  return {
    state,
    codeChallenge,
    cookieToken: `${encodedPayload}.${signature}`,
    originPath,
  };
}

/**
 * Verifies the signed OAuth state cookie and checks timing-safe equality
 * against the query string `state` parameter returned by Google.
 */
export function verifyGoogleOAuthState(
  cookieToken: string | null | undefined,
  returnedState: string | null | undefined
): GoogleOAuthStatePayload | null {
  if (!cookieToken || !returnedState) return null;
  const parts = cookieToken.split(".");
  if (parts.length !== 2) return null;

  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  try {
    const expectedSig = base64UrlEncode(
      crypto.createHmac("sha256", getSessionSecret()).update(encodedPayload).digest()
    );
    if (Buffer.byteLength(signature) !== Buffer.byteLength(expectedSig)) {
      return null;
    }
    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig))) {
      return null;
    }

    const parsed = JSON.parse(base64UrlDecode(encodedPayload)) as Partial<GoogleOAuthStatePayload>;
    const now = Math.floor(Date.now() / 1000);
    if (
      typeof parsed.state !== "string" ||
      typeof parsed.codeVerifier !== "string" ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= now
    ) {
      return null;
    }

    if (Buffer.byteLength(parsed.state) !== Buffer.byteLength(returnedState)) {
      return null;
    }
    if (!crypto.timingSafeEqual(Buffer.from(parsed.state), Buffer.from(returnedState))) {
      return null;
    }

    return {
      state: parsed.state,
      codeVerifier: parsed.codeVerifier,
      originPath: sanitizeAuthOriginPath(parsed.originPath),
      iat: typeof parsed.iat === "number" ? parsed.iat : now,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function extractGoogleStateCookieFromRequest(req: Request): string | null {
  const cookieHeader = req.headers.get("cookie");
  if (!cookieHeader) return null;
  const cookies = cookieHeader.split(";").map((c) => c.trim());
  for (const cookie of cookies) {
    if (cookie.startsWith(`${GOOGLE_OAUTH_COOKIE_NAME}=`)) {
      return cookie.substring(GOOGLE_OAUTH_COOKIE_NAME.length + 1).trim();
    }
  }
  return null;
}
