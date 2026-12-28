import { NextResponse } from "next/server";
import { resolveAppBaseUrl } from "@/lib/security/appBaseUrl";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { recordTermsAcceptance } from "@/lib/termsAcceptance";
import {
  resolveOrCreateUser,
  SESSION_COOKIE_NAME,
  SESSION_EXPIRY_MS,
  signSessionToken,
} from "@/lib/authSession";
import {
  extractGoogleStateCookieFromRequest,
  getGoogleOAuthConfig,
  GOOGLE_OAUTH_COOKIE_NAME,
  verifyGoogleOAuthState,
} from "@/lib/security/googleOAuth";
import { isSuspended } from "@/lib/security/sessionControl";

export const runtime = "nodejs";

function clearOAuthStateCookie(response: NextResponse) {
  response.cookies.set({
    name: GOOGLE_OAUTH_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

function redirectWithGoogleError(baseUrl: string, originPath: string, errorCode: string) {
  const response = NextResponse.redirect(
    `${baseUrl}${originPath}?googleError=${encodeURIComponent(errorCode)}`
  );
  clearOAuthStateCookie(response);
  return applyNoStoreHeaders(response);
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const returnedState = searchParams.get("state");
  const oauthError = searchParams.get("error");

  const appBaseUrl = resolveAppBaseUrl(req);
  const stateCookie = extractGoogleStateCookieFromRequest(req);
  const verifiedState = verifyGoogleOAuthState(stateCookie, returnedState);
  const fallbackOrigin = "/auth/student/login";

  if (oauthError) {
    return redirectWithGoogleError(
      appBaseUrl,
      verifiedState?.originPath || fallbackOrigin,
      oauthError
    );
  }

  if (!code || !verifiedState) {
    return redirectWithGoogleError(
      appBaseUrl,
      verifiedState?.originPath || fallbackOrigin,
      "invalid_state"
    );
  }

  const config = getGoogleOAuthConfig();
  if (!config) {
    return redirectWithGoogleError(appBaseUrl, verifiedState.originPath, "not_configured");
  }

  try {
    // 1. Exchange authorization code + PKCE verifier for Google tokens
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: `${appBaseUrl}/api/auth/google/callback`,
        grant_type: "authorization_code",
        code_verifier: verifiedState.codeVerifier,
      }).toString(),
    });

    const tokenData = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: unknown;
    };
    const accessToken =
      typeof tokenData.access_token === "string" ? tokenData.access_token : null;

    if (!tokenRes.ok || !accessToken) {
      console.error("[Google OAuth] Token exchange failed:", tokenRes.status);
      return redirectWithGoogleError(
        appBaseUrl,
        verifiedState.originPath,
        "token_exchange_failed"
      );
    }

    // 2. Fetch verified OpenID user profile directly from Google over HTTPS
    const userInfoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
    });

    const userInfo = (await userInfoRes.json().catch(() => ({}))) as {
      email?: unknown;
      email_verified?: unknown;
    };

    const email =
      typeof userInfo.email === "string" ? userInfo.email.trim().toLowerCase() : "";
    if (!userInfoRes.ok || !email || userInfo.email_verified !== true) {
      console.error("[Google OAuth] Unverified or missing email in Google profile");
      return redirectWithGoogleError(
        appBaseUrl,
        verifiedState.originPath,
        "email_not_verified"
      );
    }

    // 3. Resolve existing user or auto-create a student account cleanly
    const user = await resolveOrCreateUser(email);
    if (await isSuspended(user.id)) {
      return redirectWithGoogleError(appBaseUrl, verifiedState.originPath, "suspended");
    }
    // The Google button says that continuing accepts the terms.
    await recordTermsAcceptance(user.email, "google").catch((error: unknown) =>
      console.error("[Google OAuth] Could not record the accepted terms:", error)
    );
    const sessionToken = signSessionToken({
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    const response = NextResponse.redirect(`${appBaseUrl}/auth/google/complete`);
    clearOAuthStateCookie(response);
    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: sessionToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(SESSION_EXPIRY_MS / 1000),
    });

    return applyNoStoreHeaders(response);
  } catch (error) {
    console.error("[Google OAuth] Callback failed:", error);
    return redirectWithGoogleError(appBaseUrl, verifiedState.originPath, "oauth_failed");
  }
}
