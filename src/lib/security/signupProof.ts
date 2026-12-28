import crypto from "crypto";
import type { NextResponse } from "next/server";
import { getSessionSecret } from "@/lib/security/sessionSecret";

/**
 * Ties a sign-up to the browser that started it.
 *
 * Anyone can type someone else's email and a password of their own into the
 * sign-up form. The emailed code proves who owns the email, but not who chose
 * the password. So the browser that chose it keeps a private cookie, and the
 * password is saved only when the code comes back from that same browser.
 */

const SIGNUP_COOKIE = "makemistakes_signup";
const SIGNUP_COOKIE_SECONDS = 60 * 60;

function proofFor(email: string, passwordHash: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(JSON.stringify(["signup", email, passwordHash]))
    .digest("hex");
}

function setCookie(response: NextResponse, value: string, maxAge: number) {
  response.cookies.set({
    name: SIGNUP_COOKIE,
    value,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge,
  });
}

export function rememberSignupBrowser(response: NextResponse, email: string, passwordHash: string) {
  setCookie(response, proofFor(email, passwordHash), SIGNUP_COOKIE_SECONDS);
}

export function forgetSignupBrowser(response: NextResponse) {
  setCookie(response, "", 0);
}

export function isSignupBrowser(req: Request, email: string, passwordHash: string): boolean {
  const cookies = (req.headers?.get("cookie") ?? "").split(";").map((part) => part.trim());
  const found = cookies.find((part) => part.startsWith(`${SIGNUP_COOKIE}=`));
  const given = Buffer.from(found?.slice(SIGNUP_COOKIE.length + 1) ?? "");
  const expected = Buffer.from(proofFor(email, passwordHash));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

/** True when another website's page made the visitor's browser send this request. */
export function isFromAnotherSite(req: Request): boolean {
  return req.headers?.get("sec-fetch-site") === "cross-site";
}
