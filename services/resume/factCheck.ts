import type { ResumeContent } from "@/types/resume";

/**
 * Grounding checks. These are deterministic and run on every AI output that touches resume facts.
 * The model is never trusted to "be careful": its output is checked against the source.
 */

const norm = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[–—]/g, "-").replace(/[^a-z0-9+#.%-]+/g, " ").replace(/\s+/g, " ").trim();

const STOP = new Set(["a", "an", "the", "and", "or", "of", "to", "in", "for", "with", "on", "by", "at", "as", "from", "using", "into", "across", "via", "&"]);
function tokens(s: string): Set<string> {
  return new Set(norm(s).split(" ").filter((t) => t.length > 1 && !STOP.has(t)));
}

/** Share of b's tokens found in a. */
export function coverage(source: string, candidate: string): number {
  const src = tokens(source);
  const cand = tokens(candidate);
  if (cand.size === 0) return 1;
  let hit = 0;
  for (const t of cand) if (src.has(t)) hit++;
  return hit / cand.size;
}

/** Numbers (incl. percentages, 10x, 2.5k) mentioned in a string. */
export function numbersIn(s: string): string[] {
  return (s.match(/\d+(?:[.,]\d+)?\s*(?:%|x|k|\+|m)?/gi) ?? []).map((n) => n.replace(/\s+/g, "").toLowerCase());
}

export interface FactIssue {
  severity: "error" | "warning";
  path: string;
  message: string;
}

/** Original extraction: everything must be findable in the raw resume text. */
export function checkExtractionAgainstText(content: ResumeContent, rawText: string): FactIssue[] {
  const issues: FactIssue[] = [];
  const text = norm(rawText);
  const mustAppear = (value: string | null, path: string) => {
    if (!value) return;
    const v = norm(value);
    if (v && !text.includes(v)) issues.push({ severity: "error", path, message: `"${value}" is not in the resume text` });
  };
  mustAppear(content.name, "name");
  mustAppear(content.contact.email, "contact.email");
  content.experience.forEach((e, i) => {
    mustAppear(e.company, `experience[${i}].company`);
    mustAppear(e.title, `experience[${i}].title`);
    e.bullets.forEach((b, j) => {
      if (coverage(rawText, b) < 0.85) issues.push({ severity: "error", path: `experience[${i}].bullets[${j}]`, message: "bullet not found in resume" });
    });
  });
  content.education.forEach((e, i) => mustAppear(e.institution, `education[${i}].institution`));
  content.skills.forEach((g, i) => g.items.forEach((s, j) => mustAppear(s, `skills[${i}].items[${j}]`)));
  content.certifications.forEach((c, i) => {
    if (coverage(rawText, c) < 0.85) issues.push({ severity: "error", path: `certifications[${i}]`, message: "certification not found in resume" });
  });
  return issues;
}

/**
 * Customized resume vs the verified original.
 * - Employers, titles, dates and education must be identical (order may change).
 * - Skills must come from the original resume or the candidate-confirmed skills list.
 * - Each bullet must be a rephrasing of an original bullet (high token coverage) and may not
 *   introduce any number that is not in the original.
 */
export function checkCustomizedAgainstOriginal(custom: ResumeContent, original: ResumeContent, originalText: string, confirmedSkills: string[]): FactIssue[] {
  const issues: FactIssue[] = [];
  const key = (e: { company: string; title: string; startDate: string | null; endDate: string | null }) =>
    `${norm(e.company)}|${norm(e.title)}|${norm(e.startDate ?? "")}|${norm(e.endDate ?? "")}`;
  const origExp = new Map(original.experience.map((e) => [key(e), e]));

  if (custom.experience.length !== original.experience.length) {
    issues.push({ severity: "error", path: "experience", message: "roles were added or removed" });
  }
  const allOrigBullets = [
    ...original.experience.flatMap((e) => e.bullets),
    ...original.projects.flatMap((p) => [...p.bullets, p.description ?? ""]),
    original.summary ?? "",
  ].filter(Boolean);
  const origNumbers = new Set(numbersIn(originalText));

  const checkBullet = (b: string, path: string, pool: string[]) => {
    const best = Math.max(0, ...pool.map((o) => coverage(o, b)));
    if (best < 0.6) issues.push({ severity: "error", path, message: `bullet is not grounded in the original resume: "${b.slice(0, 80)}"` });
    for (const n of numbersIn(b)) {
      if (!origNumbers.has(n)) issues.push({ severity: "error", path, message: `number "${n}" does not appear in the original resume` });
    }
  };

  custom.experience.forEach((e, i) => {
    const o = origExp.get(key(e));
    if (!o) {
      issues.push({ severity: "error", path: `experience[${i}]`, message: `role "${e.title} at ${e.company}" (dates ${e.startDate}–${e.endDate}) does not match the original` });
      return;
    }
    e.bullets.forEach((b, j) => checkBullet(b, `experience[${i}].bullets[${j}]`, [...o.bullets, ...allOrigBullets]));
  });

  const origProjects = new Set(original.projects.map((p) => norm(p.name)));
  custom.projects.forEach((p, i) => {
    if (!origProjects.has(norm(p.name))) issues.push({ severity: "error", path: `projects[${i}]`, message: `project "${p.name}" is not in the original` });
    p.bullets.forEach((b, j) => checkBullet(b, `projects[${i}].bullets[${j}]`, allOrigBullets));
  });

  const eduKey = (e: ResumeContent["education"][number]) => `${norm(e.institution)}|${norm(e.degree ?? "")}|${norm(e.endDate ?? "")}`;
  const origEdu = new Set(original.education.map(eduKey));
  custom.education.forEach((e, i) => {
    if (!origEdu.has(eduKey(e))) issues.push({ severity: "error", path: `education[${i}]`, message: "education entry differs from the original" });
  });

  const allowedSkills = new Set([...original.skills.flatMap((g) => g.items), ...confirmedSkills].map(norm));
  const rawNorm = norm(originalText);
  custom.skills.forEach((g, i) =>
    g.items.forEach((s, j) => {
      if (!allowedSkills.has(norm(s)) && !rawNorm.includes(norm(s))) {
        issues.push({ severity: "error", path: `skills[${i}].items[${j}]`, message: `skill "${s}" is not in the resume or confirmed profile` });
      }
    }),
  );

  const origCerts = new Set(original.certifications.map(norm));
  custom.certifications.forEach((c, i) => {
    if (!origCerts.has(norm(c))) issues.push({ severity: "error", path: `certifications[${i}]`, message: `certification "${c}" is not in the original` });
  });

  if (custom.name && original.name && norm(custom.name) !== norm(original.name)) issues.push({ severity: "error", path: "name", message: "name changed" });
  if (custom.contact.email !== original.contact.email || custom.contact.phone !== original.contact.phone) {
    issues.push({ severity: "error", path: "contact", message: "contact details changed" });
  }
  if (custom.summary) {
    // A summary may combine several facts, so check it against the whole document.
    if (coverage(originalText, custom.summary) < 0.75) issues.push({ severity: "error", path: "summary", message: "summary contains claims not found in the original resume" });
    for (const n of numbersIn(custom.summary)) {
      if (!origNumbers.has(n)) issues.push({ severity: "error", path: "summary", message: `number "${n}" does not appear in the original resume` });
    }
  }
  return issues;
}
