import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/config/env";

const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (cookieJar.has(k) ? { value: cookieJar.get(k) } : undefined),
    set: (k: string, v: string) => cookieJar.set(k, v),
    delete: (k: string) => cookieJar.delete(k),
  }),
}));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));

const auth = await import("@/lib/server/auth");

describe("dashboard auth", () => {
  beforeEach(() => {
    process.env.DASHBOARD_PASSWORD = "correct horse battery";
    process.env.SESSION_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    resetEnvCache();
    cookieJar.clear();
    auth.resetLoginThrottleForTests();
  });
  afterEach(() => {
    delete process.env.DASHBOARD_PASSWORD;
    resetEnvCache();
  });

  it("signs sessions that verify, and rejects tampered or expired ones", () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    const token = auth.signSession(exp);
    expect(auth.verifySession(token)).toBe(true);
    expect(auth.verifySession(`${exp + 1000}.${token.split(".")[1]}`)).toBe(false);
    expect(auth.verifySession(auth.signSession(Math.floor(Date.now() / 1000) - 1))).toBe(false);
    expect(auth.verifySession("garbage")).toBe(false);
    expect(auth.verifySession(undefined)).toBe(false);
  });

  it("invalidates sessions when the password changes", () => {
    const token = auth.signSession(Math.floor(Date.now() / 1000) + 60);
    process.env.DASHBOARD_PASSWORD = "a new password";
    resetEnvCache();
    expect(auth.verifySession(token)).toBe(false);
  });

  it("logs in with the right password and sets an httpOnly session", async () => {
    expect(await auth.isAuthenticated()).toBe(false);
    await expect(auth.requireAuth()).rejects.toThrow("redirect:/login");
    expect(await auth.login("correct horse battery")).toBe("ok");
    expect(await auth.isAuthenticated()).toBe(true);
    await auth.logout();
    expect(await auth.isAuthenticated()).toBe(false);
  });

  it("locks login after 5 wrong attempts, even for the right password", async () => {
    for (let i = 0; i < 5; i++) expect(await auth.login("nope")).toBe("wrong");
    expect(await auth.login("correct horse battery")).toBe("locked");
    expect(auth.loginLockedUntil()).not.toBeNull();
  });

  it("refuses to run in production without a password", () => {
    delete process.env.DASHBOARD_PASSWORD;
    const prev = process.env.NODE_ENV;
    (process.env as Record<string, string>).NODE_ENV = "production";
    resetEnvCache();
    try {
      expect(() => auth.authEnabled()).toThrow(/DASHBOARD_PASSWORD/);
    } finally {
      (process.env as Record<string, string>).NODE_ENV = prev ?? "test";
      resetEnvCache();
    }
  });
});

describe("secrets and files", async () => {
  const { encrypt, decrypt, parseKey, safeEqual } = await import("@/utils/crypto");
  const { FileStore, safeFileName } = await import("@/services/files");
  const { safeErrorMessage, AgentError } = await import("@/utils/errors");
  const os = await import("node:os");
  const fs = await import("node:fs");
  const path = await import("node:path");

  it("encrypts browser sessions with AES-GCM and detects tampering", () => {
    const key = parseKey(Buffer.alloc(32, 3).toString("base64"));
    const blob = encrypt(Buffer.from('{"cookies":[]}'), key);
    expect(blob.toString()).not.toContain("cookies");
    expect(decrypt(blob, key).toString()).toBe('{"cookies":[]}');
    blob[blob.length - 1] ^= 1;
    expect(() => decrypt(blob, key)).toThrow();
    expect(() => parseKey("too-short")).toThrow();
  });

  it("compares secrets without throwing on length mismatch", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });

  it("keeps every file inside the data directory, private to the owner", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ja-files-"));
    const store = new FileStore(root);
    expect(() => store.resolve("../etc/passwd")).toThrow(/escapes/);
    expect(() => store.read("/etc/passwd")).toThrow();
    const { path: written } = store.write("resumes/a.pdf", Buffer.from("x"));
    expect(fs.statSync(written).mode & 0o777).toBe(0o600);
    expect(safeFileName("../../evil name;rm -rf.pdf")).not.toMatch(/[/;\\]|\.\./);
  });

  it("never exposes internal error details to the dashboard", () => {
    expect(safeErrorMessage(new Error("SQLITE_ERROR: no such table at /home/x/db"))).not.toContain("/home/x");
    const url = "Fetch failed for https://boards-api.greenhouse.io/v1/boards/acme/jobs";
    expect(safeErrorMessage(new Error(url))).toBe(url);
    expect(safeErrorMessage(new Error("bad key sk-ant-api03-abc_DEF"))).not.toContain("abc_DEF");
    expect(safeErrorMessage(new AgentError("resume_unreadable", "Could not read text"))).toBe("Could not read text");
  });
});
