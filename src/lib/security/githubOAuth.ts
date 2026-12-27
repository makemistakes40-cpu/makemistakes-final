import crypto from "crypto";

// GitHub is no longer used. This stays so that accounts connected earlier can be
// disconnected and their stored keys never reach the browser.
const TOKEN_PREFIX = "enc:v1:";

function getEncryptionKey(): Buffer {
  const configured = process.env.GITHUB_TOKEN_ENCRYPTION_KEY;
  if (!configured) {
    throw new Error("GITHUB_TOKEN_ENCRYPTION_KEY is not configured.");
  }

  const key = Buffer.from(configured, "base64");
  if (key.length !== 32) {
    throw new Error("GITHUB_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  }
  return key;
}

export function validateGithubTokenEncryptionConfiguration(): void {
  getEncryptionKey();
}

export function encryptGithubAccessToken(token: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${TOKEN_PREFIX}${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptGithubAccessToken(value: string): {
  token: string;
  wasEncrypted: boolean;
} {
  if (!value.startsWith(TOKEN_PREFIX)) {
    return { token: value, wasEncrypted: false };
  }

  const [ivValue, tagValue, encryptedValue] = value.slice(TOKEN_PREFIX.length).split(".");
  if (!ivValue || !tagValue || !encryptedValue) {
    throw new Error("Stored GitHub credential is invalid.");
  }

  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    Buffer.from(ivValue, "base64url")
  );
  decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
  const token = Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, "base64url")),
    decipher.final(),
  ]).toString("utf8");

  return { token, wasEncrypted: true };
}

export function redactGithubAccessToken(
  phases: Record<string, unknown>
): Record<string, unknown> {
  const deploy = phases.deploy;
  if (!deploy || typeof deploy !== "object" || Array.isArray(deploy)) {
    return phases;
  }

  const safeDeploy = { ...(deploy as Record<string, unknown>) };
  delete safeDeploy.githubAccessToken;
  return { ...phases, deploy: safeDeploy };
}
