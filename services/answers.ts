import type { FormField } from "@/automation/forms";
import type { ApplicationRecord, HumanActionType } from "@/types/domain";
import type { CandidateProfile } from "@/types/profile";
import { normalizeText } from "@/utils/text";

/**
 * Decides what (if anything) to put in each application field, using ONLY the verified profile and the
 * candidate's pre-approved answer bank. Every decision says where the value came from.
 *
 * Outcomes:
 *  - fill:    a verified value
 *  - upload:  the tailored resume
 *  - skip:    optional field we have no verified answer for (left blank)
 *  - handoff: needs the candidate (required + unknown, legal/consent, sensitive)
 */
export type FieldDecision =
  | { action: "fill"; value: string; source: string }
  | { action: "upload"; source: "tailored_resume" }
  | { action: "skip"; reason: string }
  | { action: "handoff"; reason: string; type: HumanActionType };

const LEGAL = /\b(i agree|agree to|terms|privacy (policy|notice)|consent|certify|declare|declaration|acknowledge|attest|accurate and complete|true and correct|background (check|verification)|authori[sz]e .* (to|verify)|gdpr|data processing|non-?disclosure|nda|arbitration)\b/i;
const DEMOGRAPHIC = /\b(gender|sex|race|ethnicity|veteran|disability|disabled|caste|religion|sexual orientation|pronouns?|marital|date of birth|\bdob\b|age)\b/i;

interface Rule {
  test: RegExp;
  value: (p: CandidateProfile, app: ApplicationRecord) => string | null;
  source: string;
  /** If true and the value is null, hand off instead of skipping when required. */
  sensitive?: boolean;
}

const yesNo = (b: boolean | null) => (b == null ? null : b ? "Yes" : "No");
const first = (p: CandidateProfile) => p.contact.fullName?.split(/\s+/)[0] ?? null;
const last = (p: CandidateProfile) => {
  const parts = p.contact.fullName?.split(/\s+/) ?? [];
  return parts.length > 1 ? parts.slice(1).join(" ") : null;
};
const current = (p: CandidateProfile) => p.experience.find((e) => e.current) ?? null;

const RULES: Rule[] = [
  { test: /\bfirst\s*name|given name\b/i, value: first, source: "profile.contact.fullName" },
  { test: /\blast\s*name|surname|family name\b/i, value: last, source: "profile.contact.fullName" },
  { test: /^(full\s*)?name\b|\byour name\b|^name\s*\*?$|legal name/i, value: (p) => p.contact.fullName, source: "profile.contact.fullName" },
  { test: /e-?mail/i, value: (p) => p.contact.email, source: "profile.contact.email" },
  { test: /phone|mobile|contact number|whatsapp/i, value: (p) => p.contact.phone, source: "profile.contact.phone" },
  { test: /linkedin/i, value: (p) => p.contact.linkedinUrl, source: "profile.contact.linkedinUrl" },
  { test: /github/i, value: (p) => p.contact.githubUrl, source: "profile.contact.githubUrl" },
  { test: /portfolio|personal (web)?site|website|other url/i, value: (p) => p.contact.portfolioUrl, source: "profile.contact.portfolioUrl" },
  { test: /notice period|when can you (join|start)|earliest start|joining time/i, value: (p) => (p.sensitive.noticePeriodDays == null ? null : p.sensitive.noticePeriodDays === 0 ? "Immediate (0 days)" : `${p.sensitive.noticePeriodDays} days`), source: "profile.sensitive.noticePeriodDays", sensitive: true },
  { test: /current (ctc|salary|compensation|package)|present (ctc|salary)/i, value: (p) => (p.sensitive.currentCtcLpa == null ? null : `${p.sensitive.currentCtcLpa} LPA`), source: "profile.sensitive.currentCtcLpa", sensitive: true },
  // Expected salary depends on the job; always the candidate's call unless in the answer bank.
  { test: /expected (ctc|salary|compensation|package)|salary expectation|desired (salary|pay)/i, value: () => null, source: "candidate", sensitive: true },
  { test: /relocat/i, value: (p) => yesNo(p.sensitive.willingToRelocate), source: "profile.sensitive.willingToRelocate", sensitive: true },
  { test: /sponsorship|visa/i, value: (p) => yesNo(p.sensitive.requiresSponsorship), source: "profile.sensitive.requiresSponsorship", sensitive: true },
  { test: /(authori[sz]ed|eligible|legally) to work|work (authori[sz]ation|permit)/i, value: (p) => yesNo(p.sensitive.workAuthorizationIndia), source: "profile.sensitive.workAuthorizationIndia", sensitive: true },
  { test: /current (company|employer|organi[sz]ation)/i, value: (p) => current(p)?.company ?? null, source: "profile.experience[current].company" },
  { test: /current (title|role|designation|position)/i, value: (p) => current(p)?.title ?? null, source: "profile.experience[current].title" },
  { test: /(total|overall|years of) (professional |work |relevant )?experience|how many years/i, value: (p) => (p.totalExperienceYears == null ? null : String(p.totalExperienceYears)), source: "profile.totalExperienceYears", sensitive: true },
  { test: /^(?!.*\b(preferred|desired|willing|open to)\b).*(\b(current )?(city|location)\b|where are you (based|located)|\baddress\b)/i, value: (p) => p.contact.city, source: "profile.contact.city" },
  { test: /how did you (hear|find|learn)|source of application|where did you (see|find)/i, value: (_p, a) => sourceLabel(a), source: "application.platform" },
];

function sourceLabel(a: ApplicationRecord): string {
  return { linkedin: "LinkedIn", naukri: "Naukri", indeed: "Indeed", greenhouse: "Company website", lever: "Company website", ashby: "Company website", manual: "Company website" }[a.platform];
}

function answerBank(p: CandidateProfile, label: string): { value: string; id: string } | null {
  const l = normalizeText(label);
  for (const e of p.answerBank) {
    if (e.patterns.some((pat) => l.includes(normalizeText(pat)))) return { value: e.answer, id: e.id };
  }
  return null;
}

function fitsOptions(f: FormField, value: string): string | null {
  if (!["select", "radio", "checkbox", "combobox"].includes(f.kind) || f.kind === "combobox") return value;
  const v = value.toLowerCase();
  const exact = f.options.find((o) => o.toLowerCase() === v);
  if (exact) return exact;
  // Yes/No style options with extra words ("Yes, I can")
  const starts = f.options.filter((o) => o.toLowerCase().startsWith(v));
  return starts.length === 1 ? starts[0] : null;
}

export function decideField(f: FormField, p: CandidateProfile, app: ApplicationRecord): FieldDecision {
  const label = f.label || f.name || "";
  if (f.kind === "file") {
    if (/resume|cv|curriculum/i.test(label) || (!/cover/i.test(label) && f.required)) return { action: "upload", source: "tailored_resume" };
    return f.required ? { action: "handoff", reason: `Required file upload: ${label}`, type: "unknown_question" } : { action: "skip", reason: "optional attachment" };
  }
  if (f.kind === "checkbox" && (LEGAL.test(label) || f.options.some((o) => LEGAL.test(o)))) {
    return f.required
      ? { action: "handoff", reason: `Declaration needs your explicit consent: "${label.slice(0, 160)}"`, type: "legal_declaration" }
      : { action: "skip", reason: "consent/declaration left unticked" };
  }
  if (LEGAL.test(label) && f.kind !== "text") {
    return f.required ? { action: "handoff", reason: `Legal statement: "${label.slice(0, 160)}"`, type: "legal_declaration" } : { action: "skip", reason: "legal statement" };
  }
  if (DEMOGRAPHIC.test(label)) {
    return f.required ? { action: "handoff", reason: `Personal/demographic question: "${label.slice(0, 120)}"`, type: "unknown_question" } : { action: "skip", reason: "voluntary demographic question" };
  }
  if (/cover letter/i.test(label)) {
    return f.required ? { action: "handoff", reason: "Cover letter required", type: "unknown_question" } : { action: "skip", reason: "optional cover letter" };
  }

  const bank = answerBank(p, label);
  if (bank) {
    const v = fitsOptions(f, bank.value);
    if (v) return { action: "fill", value: v, source: `answerBank:${bank.id}` };
  }

  for (const r of RULES) {
    if (!r.test.test(label)) continue;
    const raw = r.value(p, app);
    if (raw == null) {
      return f.required || r.sensitive
        ? { action: f.required ? "handoff" : "skip", reason: `No verified answer for "${label.slice(0, 120)}"`, type: "uncertain_profile_data" } as FieldDecision
        : { action: "skip", reason: "no verified value" };
    }
    const v = fitsOptions(f, raw);
    if (!v) return f.required ? { action: "handoff", reason: `Answer "${raw}" doesn't match options for "${label.slice(0, 100)}"`, type: "unknown_question" } : { action: "skip", reason: "options mismatch" };
    return { action: "fill", value: v, source: r.source };
  }

  if (f.value) return { action: "skip", reason: "already filled" };
  return f.required ? { action: "handoff", reason: `Unrecognised required question: "${label.slice(0, 160)}"`, type: "unknown_question" } : { action: "skip", reason: "optional, no verified answer" };
}
