import type { DiscoveredJob, Platform } from "@/types/domain";
import type { MailMessage } from "@/integrations/email/types";
import { detectWorkMode, emptySalary, parseExperience, parseSalary } from "@/utils/parsing";
import type { EmailAlertSource } from "./types";

/**
 * Job-alert email parsing for LinkedIn, Naukri and Indeed.
 *
 * These platforms prohibit scraping and automated applying and offer no public job-search API, so the
 * supported route is the alert emails the user already subscribes to. Alert emails carry a teaser
 * (title, company, location, sometimes salary/experience) and a link. The full description is
 * captured later only when the user opens the job in the agent's browser window.
 *
 * Email layouts change often. Parsing is anchored on the job URL patterns, which are stable, and the
 * surrounding text is read heuristically. Anything not confidently parsed is left null.
 */

interface JobLinkPattern {
  platform: Extract<Platform, "linkedin" | "naukri" | "indeed">;
  match: RegExp; // capture group 1 = job id
  canonical: (id: string) => string;
}

const PATTERNS: JobLinkPattern[] = [
  { platform: "linkedin", match: /linkedin\.com\/(?:comm\/)?jobs\/view\/(?:[^/?#]*-)?(\d{6,})/i, canonical: (id) => `https://www.linkedin.com/jobs/view/${id}` },
  { platform: "naukri", match: /naukri\.com\/job-listings-[a-z0-9-]*?-(\d{9,})/i, canonical: (id) => `https://www.naukri.com/job-listings-${id}` },
  { platform: "indeed", match: /indeed\.(?:com|co\.in)\/(?:rc\/clk|viewjob|pagead\/clk|m\/viewjob)[^"'\s]*?[?&]jk=([a-f0-9]{12,})/i, canonical: (id) => `https://in.indeed.com/viewjob?jk=${id}` },
];

/** Click-tracking links often wrap the real URL in a query parameter. */
export function unwrapRedirect(href: string): string {
  let current = href.replace(/&amp;/g, "&");
  for (let i = 0; i < 3; i++) {
    try {
      const u = new URL(current);
      const inner = [...u.searchParams.values()].find((v) => /^https?%3A|^https?:\/\//i.test(v));
      if (!inner) break;
      current = decodeURIComponent(inner);
    } catch {
      break;
    }
  }
  return current;
}

interface Anchor { href: string; text: string; index: number }

function anchors(html: string): Anchor[] {
  const out: Anchor[] = [];
  const re = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    out.push({ href: unwrapRedirect(m[1]), text: m[2].replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim(), index: m.index + m[0].length });
  }
  return out;
}

/** Visible text lines that follow a position in the HTML, up to `n` lines. */
function linesAfter(html: string, from: number, n: number): string[] {
  const chunk = html.slice(from, from + 4000)
    .replace(/<(br|\/p|\/div|\/td|\/tr|\/li|\/h\d|\/a)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/&#\d+;/g, " ");
  return chunk.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l.length > 1 && l.length < 160).slice(0, n);
}

const GENERIC_TEXT = /^(view job|apply( now)?|see (all )?jobs|easy apply|view|more|save|unsubscribe|see more jobs|show more|new|actively recruiting|promoted|\d+ (applicants|connections?).*)$/i;
const LOCATION_HINT = /(india|remote|hybrid|on-?site|bengaluru|bangalore|mumbai|pune|hyderabad|chennai|delhi|gurgaon|gurugram|noida|kolkata|ahmedabad|surat|jaipur|kochi)/i;

export function parseAlertEmail(platform: JobLinkPattern["platform"], msg: MailMessage): DiscoveredJob[] {
  const html = msg.html ?? (msg.text ?? "").replace(/(https?:\/\/\S+)/g, '<a href="$1">$1</a>').replace(/\n/g, "<br>");
  const pattern = PATTERNS.find((p) => p.platform === platform)!;
  const byId = new Map<string, { anchors: Anchor[] }>();
  for (const a of anchors(html)) {
    const m = a.href.match(pattern.match);
    if (!m) continue;
    const entry = byId.get(m[1]) ?? { anchors: [] };
    entry.anchors.push(a);
    byId.set(m[1], entry);
  }

  const jobs: DiscoveredJob[] = [];
  for (const [id, { anchors: as }] of byId) {
    const titled = as.find((a) => a.text && !GENERIC_TEXT.test(a.text) && !/^https?:/i.test(a.text));
    if (!titled) continue;
    const following = linesAfter(html, titled.index, 6).filter((l) => !GENERIC_TEXT.test(l) && l !== titled.text);
    // Typical alert card: Title / Company / Location [/ salary / experience]
    // The line right after the title is the company in all three alert layouts. Company names can
    // contain place names ("Hooli India"), so position wins over the location hint.
    const META = /\d+\s*(?:-|to)\s*\d+\s*(?:yrs|years)|lpa|lacs?|₹|salary|posted|ago|applicants?/i;
    const companyIdx = following.findIndex((l) => !META.test(l));
    const company = companyIdx >= 0 ? following[companyIdx] : null;
    const location = following.slice(companyIdx + 1).find((l) => LOCATION_HINT.test(l) && !META.test(l)) ?? null;
    const salaryLine = following.find((l) => /lpa|lakh|lac|₹|inr|per annum|salary/i.test(l)) ?? null;
    const expLine = following.find((l) => /\d+\s*(?:-|to)\s*\d+\s*(?:yrs|years)|\d+\+?\s*(?:yrs|years)/i.test(l)) ?? null;
    if (!company) continue; // without a company we can't dedupe or verify; skip rather than guess
    jobs.push({
      platform,
      externalJobId: id,
      url: pattern.canonical(id),
      applyUrl: null,
      companyName: company,
      companyInfo: null,
      title: titled.text,
      description: following.join("\n") || null,
      descriptionComplete: false,
      location,
      workMode: detectWorkMode(location, titled.text),
      salary: salaryLine ? parseSalary(salaryLine) : emptySalary(),
      requiredExperience: parseExperience(expLine),
      employmentType: null,
      postedAt: msg.date,
      source: `email:${platform}`,
    });
  }
  return jobs;
}

const info = (platform: "linkedin" | "naukri" | "indeed", label: string) => ({
  platform,
  label,
  accessMode: "email_alerts" as const,
  submitMode: "user_submits" as const,
  notes: `${label}'s terms prohibit scraping and automated applying. Jobs come from your ${label} job-alert emails; the agent prepares the application in a browser window and you click Submit.`,
});

export const linkedinEmailSource: EmailAlertSource = {
  info: info("linkedin", "LinkedIn"),
  senderDomains: ["linkedin.com"],
  parse: (m) => parseAlertEmail("linkedin", m),
};
export const naukriEmailSource: EmailAlertSource = {
  info: info("naukri", "Naukri"),
  senderDomains: ["naukri.com", "naukrigulf.com"],
  parse: (m) => parseAlertEmail("naukri", m),
};
export const indeedEmailSource: EmailAlertSource = {
  info: info("indeed", "Indeed"),
  senderDomains: ["indeed.com", "indeedemail.com"],
  parse: (m) => parseAlertEmail("indeed", m),
};

export function detectPlatformFromUrl(url: string): JobLinkPattern["platform"] | "greenhouse" | "lever" | "ashby" | "manual" {
  for (const p of PATTERNS) if (p.match.test(url)) return p.platform;
  if (/greenhouse\.io|gh_jid=/i.test(url)) return "greenhouse";
  if (/jobs\.lever\.co/i.test(url)) return "lever";
  if (/jobs\.ashbyhq\.com/i.test(url)) return "ashby";
  return "manual";
}

export function externalIdFromUrl(url: string): string | null {
  for (const p of PATTERNS) {
    const m = unwrapRedirect(url).match(p.match);
    if (m) return m[1];
  }
  return null;
}
