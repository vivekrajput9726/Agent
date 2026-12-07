import type { Page } from "playwright";
import { normalizeText } from "@/utils/text";

const CLOSED = /no longer accepting applications|job (is )?(closed|expired|no longer available)|position (has been )?(filled|closed)|this job (posting )?(has )?expired|page not found|404 not found|job not found|we couldn'?t find (that|this) job/i;

export async function pageText(page: Page): Promise<string> {
  return page.evaluate(() => document.body?.innerText ?? "").catch(() => "");
}

export function isJobClosed(text: string, status: number | null): boolean {
  if (status === 404 || status === 410) return true;
  return CLOSED.test(text.slice(0, 20000));
}

/** The page must mention the job title (or most of its words) and the company. */
export function verifyIdentity(text: string, title: string, company: string): { ok: boolean; titleFound: boolean; companyFound: boolean } {
  const t = normalizeText(text);
  const titleWords = normalizeText(title).split(" ").filter((w) => w.length > 2);
  const hits = titleWords.filter((w) => t.includes(w)).length;
  const titleFound = t.includes(normalizeText(title)) || (titleWords.length > 0 && hits / titleWords.length >= 0.75);
  const companyNorm = normalizeText(company);
  const companyFound = companyNorm.length === 0 || t.includes(companyNorm) || companyNorm.split(" ").filter((w) => w.length > 2).some((w) => t.includes(w));
  return { ok: titleFound && companyFound, titleFound, companyFound };
}
