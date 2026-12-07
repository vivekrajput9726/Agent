import type { Page } from "playwright";
import type { Platform, SubmitMode } from "@/types/domain";

/**
 * Per-platform behaviour of the application agent.
 *
 * - "fill": the agent may read and fill the hosted application form (ATS career pages).
 * - "kit":  the agent only opens the job page for the user and prepares an application kit
 *           (tailored resume + verified answers). It does not type into or click through the site,
 *           because the platform's terms prohibit automated applying.
 */
export interface PlatformFlow {
  mode: "fill" | "kit";
  submitMode: SubmitMode;
  /** Navigate from the job page to the form, if needed. Only for "fill". */
  openForm?: (page: Page, applyUrl: string | null) => Promise<void>;
  submitSelector?: string;
}

async function clickApplyIfNoForm(page: Page) {
  if (await page.locator('form input[type="file"]').first().isVisible().catch(() => false)) return;
  const btn = page.getByRole("button", { name: /^apply( for this job| now)?$/i }).or(page.getByRole("link", { name: /^apply( for this job| now)?$/i })).first();
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    await page.waitForLoadState("domcontentloaded");
  }
}

export const FLOWS: Record<Platform, PlatformFlow> = {
  greenhouse: {
    mode: "fill", submitMode: "auto_allowed",
    openForm: async (page) => clickApplyIfNoForm(page),
    submitSelector: 'form button[type="submit"], #submit_app, input[type="submit"]',
  },
  lever: {
    mode: "fill", submitMode: "auto_allowed",
    openForm: async (page, applyUrl) => {
      if (applyUrl && !page.url().includes("/apply")) await page.goto(applyUrl, { waitUntil: "domcontentloaded" });
    },
    submitSelector: 'button[type="submit"]#btn-submit, form button[type="submit"]',
  },
  ashby: {
    mode: "fill", submitMode: "auto_allowed",
    openForm: async (page, applyUrl) => {
      if (applyUrl && !page.url().includes("/application")) await page.goto(applyUrl, { waitUntil: "domcontentloaded" });
    },
    submitSelector: 'button[type="submit"], button:has-text("Submit Application")',
  },
  manual: {
    mode: "fill", submitMode: "user_submits",
    openForm: async (page) => clickApplyIfNoForm(page),
  },
  linkedin: { mode: "kit", submitMode: "user_submits" },
  naukri: { mode: "kit", submitMode: "user_submits" },
  indeed: { mode: "kit", submitMode: "user_submits" },
};
