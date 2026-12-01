import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

const SALT = "lodgeware-mail-smtp-v1";

function key(secret: string): Buffer {
  return scryptSync(secret, SALT, 32);
}

/** Encrypt an SMTP password with the app secret. The result is not the password. */
export function encryptMailSecret(plain: string, appSecret: string): string {
  const secret = appSecret.trim();
  if (!secret) throw new Error("The server secret is not set, so a password cannot be saved.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(secret), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${data.toString("base64url")}`;
}

export function decryptMailSecret(cipherText: string, appSecret: string): string {
  const secret = appSecret.trim();
  const parts = cipherText.split(":");
  if (!secret || parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Saved SMTP password could not be read.");
  }
  const iv = Buffer.from(parts[1], "base64url");
  const tag = Buffer.from(parts[2], "base64url");
  const data = Buffer.from(parts[3], "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key(secret), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}
