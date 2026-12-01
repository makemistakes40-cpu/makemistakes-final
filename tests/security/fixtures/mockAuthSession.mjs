// Test-only mock for @/lib/authSession. The real module requires a valid
// JWT_ACCESS_SECRET at import time (src/lib/security/sessionSecret), which is
// not available in the unit-test environment. This mock exposes the same
// named exports the verify routes use, and drives the mock prisma so tests can
// assert account-creation counts (calls.create).
export const SESSION_COOKIE_NAME = "mm_session";
export const SESSION_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;

export function signSessionToken(payload) {
  return `signed-token:${payload.userId}`;
}

export async function resolveOrCreateUser(email) {
  const m = globalThis.__novaPrismaMock;
  if (!m) {
    throw new Error("mock prisma not installed");
  }
  const user = await m.user.create({
    data: {
      email,
      role: "student",
      emailVerified: true,
    },
  });
  return user;
}

export async function getAuthenticatedIdentity() {
  return null;
}
