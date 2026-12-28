import assert from "node:assert/strict";
import test from "node:test";
import { installMemoryMongo } from "../nova/routeFixtures/memoryMongo.mjs";

process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "google-oauth-test-secret-0123456789abcdef";

const [
  {
    createGoogleOAuthState,
    verifyGoogleOAuthState,
    sanitizeAuthOriginPath,
    GOOGLE_OAUTH_COOKIE_NAME,
  },
  { GET: googleStart },
  { GET: googleCallback },
  { GET: getAuthSessionRoute },
  { verifySessionToken, SESSION_COOKIE_NAME },
] = await Promise.all([
  import("../../src/lib/security/googleOAuth.ts"),
  import("../../src/app/api/auth/google/start/route.ts"),
  import("../../src/app/api/auth/google/callback/route.ts"),
  import("../../src/app/api/auth/session/route.ts"),
  import("../../src/lib/authSession.ts"),
]);

function extractSetCookieValue(headers, name) {
  const raw =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie().join("\n")
      : headers.get("set-cookie") || "";
  const match = new RegExp(`${name}=([^;\\r\\n]+)`).exec(raw);
  return match ? match[1] : null;
}

test("Google OAuth state signing, PKCE verification, and open-redirect sanitization", () => {
  assert.equal(sanitizeAuthOriginPath("/auth/student/signup"), "/auth/student/signup");
  assert.equal(sanitizeAuthOriginPath("https://evil.example"), "/auth/student/login");
  assert.equal(sanitizeAuthOriginPath("//evil.example"), "/auth/student/login");

  const created = createGoogleOAuthState("/auth/student/signup");
  const verified = verifyGoogleOAuthState(created.cookieToken, created.state);
  assert.ok(verified);
  assert.equal(verified.originPath, "/auth/student/signup");
  assert.ok(verified.codeVerifier.length >= 20);

  // Wrong state rejected
  assert.equal(verifyGoogleOAuthState(created.cookieToken, "wrong-state"), null);
  // Tampered signature rejected
  const tampered = `${created.cookieToken.split(".")[0]}.tampered`;
  assert.equal(verifyGoogleOAuthState(tampered, created.state), null);
});

test("GET /api/auth/google/start handles missing env config cleanly and builds PKCE redirect when configured", async () => {
  const prevId = process.env.GOOGLE_CLIENT_ID;
  const prevSecret = process.env.GOOGLE_CLIENT_SECRET;

  try {
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;

    const unconfiguredRes = await googleStart(
      new Request("https://makemistakes.in/api/auth/google/start?from=/auth/student/login")
    );
    assert.equal(unconfiguredRes.status, 307);
    assert.equal(
      unconfiguredRes.headers.get("location"),
      "https://makemistakes.in/auth/student/login?googleError=not_configured"
    );

    process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
    process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";

    const configuredRes = await googleStart(
      new Request("https://makemistakes.in/api/auth/google/start?from=/auth/student/signup")
    );
    assert.equal(configuredRes.status, 307);
    const location = new URL(configuredRes.headers.get("location"));
    assert.equal(location.origin, "https://accounts.google.com");
    assert.equal(location.searchParams.get("client_id"), "test-google-client-id");
    assert.equal(location.searchParams.get("code_challenge_method"), "S256");
    assert.equal(
      location.searchParams.get("redirect_uri"),
      "https://makemistakes.in/api/auth/google/callback"
    );

    const cookieValue = extractSetCookieValue(configuredRes.headers, GOOGLE_OAUTH_COOKIE_NAME);
    assert.ok(cookieValue, "OAuth state cookie should be set");
    assert.ok(verifyGoogleOAuthState(cookieValue, location.searchParams.get("state")));
  } finally {
    if (prevId !== undefined) process.env.GOOGLE_CLIENT_ID = prevId;
    else delete process.env.GOOGLE_CLIENT_ID;
    if (prevSecret !== undefined) process.env.GOOGLE_CLIENT_SECRET = prevSecret;
    else delete process.env.GOOGLE_CLIENT_SECRET;
  }
});

test("GET /api/auth/google/callback verifies state, checks email_verified, auto-creates user, and issues session", async () => {
  const prevId = process.env.GOOGLE_CLIENT_ID;
  const prevSecret = process.env.GOOGLE_CLIENT_SECRET;
  const prevFetch = globalThis.fetch;
  const prevPrisma = globalThis.__novaPrismaMock;

  process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
  process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";

  const db = installMemoryMongo();
  let createdEmail = null;
  globalThis.__novaPrismaMock = {
    user: {
      findUnique: async () => null,
      create: async ({ data }) => {
        createdEmail = data.email;
        return {
          id: "google-user-1",
          email: data.email,
          role: "student",
          emailVerified: true,
        };
      },
    },
    aiCreditBalance: { create: async () => ({ id: "bal-1" }) },
    subscription: { create: async () => ({ id: "sub-1" }) },
  };

  try {
    // 1. Invalid state rejects cleanly
    const badStateRes = await googleCallback(
      new Request("https://makemistakes.in/api/auth/google/callback?code=abc&state=bad")
    );
    assert.equal(badStateRes.status, 307);
    assert.match(badStateRes.headers.get("location") || "", /googleError=invalid_state/);

    // 2. Unverified Google email must be rejected
    const oauthState1 = createGoogleOAuthState("/auth/student/login");
    globalThis.fetch = async (url) => {
      if (String(url).includes("oauth2.googleapis.com/token")) {
        return { ok: true, status: 200, json: async () => ({ access_token: "g-access-1" }) };
      }
      if (String(url).includes("openidconnect.googleapis.com/v1/userinfo")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ email: "student@gmail.com", email_verified: false }),
        };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const unverifiedRes = await googleCallback(
      new Request(
        `https://makemistakes.in/api/auth/google/callback?code=code1&state=${encodeURIComponent(oauthState1.state)}`,
        {
          headers: { cookie: `${GOOGLE_OAUTH_COOKIE_NAME}=${oauthState1.cookieToken}` },
        }
      )
    );
    assert.equal(unverifiedRes.status, 307);
    assert.match(unverifiedRes.headers.get("location") || "", /googleError=email_not_verified/);

    // 3. Verified Google email auto-creates user, issues session cookie, and inspects /api/auth/session
    const oauthState2 = createGoogleOAuthState("/auth/student/login");
    globalThis.fetch = async (url) => {
      if (String(url).includes("oauth2.googleapis.com/token")) {
        return { ok: true, status: 200, json: async () => ({ access_token: "g-access-2" }) };
      }
      if (String(url).includes("openidconnect.googleapis.com/v1/userinfo")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ email: "New.Student@gmail.com", email_verified: true }),
        };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const okRes = await googleCallback(
      new Request(
        `https://makemistakes.in/api/auth/google/callback?code=code2&state=${encodeURIComponent(oauthState2.state)}`,
        {
          headers: { cookie: `${GOOGLE_OAUTH_COOKIE_NAME}=${oauthState2.cookieToken}` },
        }
      )
    );
    assert.equal(okRes.status, 307);
    assert.equal(
      okRes.headers.get("location"),
      "https://makemistakes.in/auth/google/complete"
    );
    assert.equal(createdEmail, "new.student@gmail.com");

    const sessionCookie = extractSetCookieValue(okRes.headers, SESSION_COOKIE_NAME);
    assert.ok(sessionCookie, "Session cookie must be issued");
    const parsedSession = verifySessionToken(sessionCookie);
    assert.equal(parsedSession?.email, "new.student@gmail.com");
    assert.equal(parsedSession?.userId, "google-user-1");

    const sessionApiRes = await getAuthSessionRoute(
      new Request("https://makemistakes.in/api/auth/session", {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionCookie}` },
      })
    );
    assert.equal(sessionApiRes.status, 200);
    const sessionBody = await sessionApiRes.json();
    assert.equal(sessionBody.authenticated, true);
    assert.equal(sessionBody.user.email, "new.student@gmail.com");

    const unauthSessionRes = await getAuthSessionRoute(
      new Request("https://makemistakes.in/api/auth/session")
    );
    assert.equal(unauthSessionRes.status, 401);

    // 4. A suspended account can't come back in through Google
    await db
      .collection("session_blocks")
      .insertOne({ _id: "user:google-user-1", suspended: true });
    const oauthState3 = createGoogleOAuthState("/auth/student/login");
    const suspendedRes = await googleCallback(
      new Request(
        `https://makemistakes.in/api/auth/google/callback?code=code3&state=${encodeURIComponent(oauthState3.state)}`,
        { headers: { cookie: `${GOOGLE_OAUTH_COOKIE_NAME}=${oauthState3.cookieToken}` } }
      )
    );
    assert.match(suspendedRes.headers.get("location") || "", /googleError=suspended/);
    assert.equal(extractSetCookieValue(suspendedRes.headers, SESSION_COOKIE_NAME) || "", "");
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.__novaPrismaMock = prevPrisma;
    if (prevId !== undefined) process.env.GOOGLE_CLIENT_ID = prevId;
    else delete process.env.GOOGLE_CLIENT_ID;
    if (prevSecret !== undefined) process.env.GOOGLE_CLIENT_SECRET = prevSecret;
    else delete process.env.GOOGLE_CLIENT_SECRET;
  }
});
