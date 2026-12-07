import type { Page } from "playwright";
import type { HumanActionType } from "@/types/domain";

/**
 * Detects things the agent must never try to get past. When one is found the agent stops and hands
 * the page to the user. There is deliberately no code anywhere in this project that solves, hides
 * from, or works around any of these.
 */
export interface Blocker {
  type: Extract<HumanActionType, "captcha" | "login_required" | "mfa_required">;
  evidence: string;
}

const CAPTCHA_SELECTORS = [
  'iframe[src*="recaptcha"]', 'iframe[src*="hcaptcha"]', 'iframe[src*="challenges.cloudflare.com"]',
  'iframe[title*="captcha" i]', ".g-recaptcha", ".h-captcha", "#cf-challenge-running", '[data-sitekey]',
  'iframe[src*="arkoselabs"]', 'iframe[src*="funcaptcha"]',
];

const CAPTCHA_TEXT = /verify you are (a )?human|i'?m not a robot|security check|unusual traffic|are you a robot|complete the captcha|press (and|&) hold/i;
const MFA_TEXT = /two-step verification|2-step verification|verification code|one-time password|\botp\b|authenticator app|enter the code we sent/i;
const LOGIN_TEXT = /sign in to (continue|apply)|log ?in to (continue|apply)|please (sign|log) ?in|join now to apply/i;

export async function detectBlocker(page: Page): Promise<Blocker | null> {
  for (const sel of CAPTCHA_SELECTORS) {
    const el = await page.$(sel);
    if (el && (await el.isVisible().catch(() => false))) return { type: "captcha", evidence: sel };
  }
  const text = (await page.evaluate(() => document.body?.innerText?.slice(0, 20000) ?? "").catch(() => "")) as string;
  if (CAPTCHA_TEXT.test(text)) return { type: "captcha", evidence: text.match(CAPTCHA_TEXT)?.[0] ?? "captcha text" };
  if (MFA_TEXT.test(text) && (await page.$('input[autocomplete="one-time-code"], input[name*="otp" i], input[name*="code" i]'))) {
    return { type: "mfa_required", evidence: text.match(MFA_TEXT)?.[0] ?? "mfa" };
  }
  const url = page.url();
  if (/\/(login|signin|sign-in|uas\/login|authwall|checkpoint)/i.test(url) || LOGIN_TEXT.test(text)) {
    if (await page.$('input[type="password"]')) return { type: "login_required", evidence: url };
    if (LOGIN_TEXT.test(text)) return { type: "login_required", evidence: text.match(LOGIN_TEXT)?.[0] ?? url };
  }
  return null;
}
