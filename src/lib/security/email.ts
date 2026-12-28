const ONE_ADDRESS =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/**
 * Lowercases an email address, or returns "" when it isn't exactly one address.
 * Mail software reads commas, semicolons and angle brackets as several people,
 * so none of them are allowed.
 */
export function normalizeEmail(value: unknown): string {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length <= 254 && ONE_ADDRESS.test(email) ? email : "";
}
