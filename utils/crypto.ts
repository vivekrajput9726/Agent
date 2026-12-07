import crypto from "node:crypto";

/**
 * AES-256-GCM helpers used to encrypt browser storage state (cookies, localStorage) at rest.
 * The key comes from SESSION_ENCRYPTION_KEY (32 bytes, base64 or hex). Passwords are never stored:
 * the user logs in by hand inside the agent's browser window, and only the resulting session is kept.
 */
export function parseKey(raw: string | undefined): Buffer {
  if (!raw) throw new Error("SESSION_ENCRYPTION_KEY is not set. Generate one with `npm run gen:key`.");
  const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("SESSION_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  return key;
}

export function encrypt(plaintext: Buffer, key: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  // layout: version(1) | iv(12) | tag(16) | ciphertext
  return Buffer.concat([Buffer.from([1]), iv, tag, enc]);
}

export function decrypt(blob: Buffer, key: Buffer): Buffer {
  if (blob[0] !== 1) throw new Error("Unknown encrypted blob version");
  const iv = blob.subarray(1, 13);
  const tag = blob.subarray(13, 29);
  const data = blob.subarray(29);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

export function sha256(s: string): string {
  return crypto.createHash("sha256").update(s).digest("hex");
}

/** Constant-time string comparison for passwords/tokens. */
export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}
