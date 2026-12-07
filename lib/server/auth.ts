import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { getEnv } from "@/config/env";
import { safeEqual } from "@/utils/crypto";

export const SESSION_COOKIE = "ja_session";
const TTL_SECONDS = 7 * 24 * 3600;

function secret(): string {
  const env = getEnv();
  // Derived from the dashboard password and the session key, so rotating either logs everyone out.
  return crypto.createHash("sha256").update(`${env.DASHBOARD_PASSWORD ?? ""}|${env.SESSION_ENCRYPTION_KEY ?? "dev"}|ja-dashboard`).digest("hex");
}

export function authEnabled(): boolean {
  const env = getEnv();
  if (env.NODE_ENV === "production" && !env.DASHBOARD_PASSWORD) throw new Error("DASHBOARD_PASSWORD must be set in production");
  return !!env.DASHBOARD_PASSWORD;
}

export function signSession(expiresAt: number): string {
  const sig = crypto.createHmac("sha256", secret()).update(String(expiresAt)).digest("base64url");
  return `${expiresAt}.${sig}`;
}

export function verifySession(token: string | undefined): boolean {
  if (!token) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  const expected = crypto.createHmac("sha256", secret()).update(exp).digest("base64url");
  return safeEqual(sig, expected);
}

export async function isAuthenticated(): Promise<boolean> {
  await connection();
  if (!authEnabled()) return true; // local development without a password
  const c = await cookies();
  return verifySession(c.get(SESSION_COOKIE)?.value);
}

/** Call at the top of every page and every server action. */
export async function requireAuth(): Promise<void> {
  if (!(await isAuthenticated())) redirect("/login");
}

/** Brute-force protection: after MAX_FAILURES wrong passwords within the window, refuse all logins until it passes. */
const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
let failures: number[] = [];

export function loginLockedUntil(now = Date.now()): number | null {
  failures = failures.filter((t) => now - t < WINDOW_MS);
  return failures.length >= MAX_FAILURES ? failures[0] + WINDOW_MS : null;
}

export function resetLoginThrottleForTests(): void {
  failures = [];
}

export type LoginResult = "ok" | "wrong" | "locked";

export async function login(password: string): Promise<LoginResult> {
  const env = getEnv();
  if (loginLockedUntil()) return "locked";
  if (!env.DASHBOARD_PASSWORD || !safeEqual(password, env.DASHBOARD_PASSWORD)) {
    failures.push(Date.now());
    return "wrong";
  }
  failures = [];
  const exp = Math.floor(Date.now() / 1000) + TTL_SECONDS;
  (await cookies()).set(SESSION_COOKIE, signSession(exp), { httpOnly: true, sameSite: "strict", secure: env.NODE_ENV === "production", path: "/", maxAge: TTL_SECONDS });
  return "ok";
}

export async function logout(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}
