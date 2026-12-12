import { NextResponse } from "next/server";
import { resolveAppBaseUrl } from "@/lib/security/appBaseUrl";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import {
  createGoogleOAuthState,
  getGoogleOAuthConfig,
  GOOGLE_OAUTH_COOKIE_NAME,
  sanitizeAuthOriginPath,
} from "@/lib/security/googleOAuth";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const originPath = sanitizeAuthOriginPath(searchParams.get("from"));
  const appBaseUrl = resolveAppBaseUrl(req);
  const config = getGoogleOAuthConfig();

  if (!config) {
    return applyNoStoreHeaders(
      NextResponse.redirect(
        `${appBaseUrl}${originPath}?googleError=not_configured`
      )
    );
  }

  const { state, codeChallenge, cookieToken } = createGoogleOAuthState(originPath);
  const redirectUri = `${appBaseUrl}/api/auth/google/callback`;

  const googleParams = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });

  const response = NextResponse.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${googleParams.toString()}`
  );

  response.cookies.set({
    name: GOOGLE_OAUTH_COOKIE_NAME,
    value: cookieToken,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600, // 10 minutes
  });

  return applyNoStoreHeaders(response);
}
