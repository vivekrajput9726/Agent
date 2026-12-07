import type { TailoringPlan } from "@/prompts/resumeTailoring";
import type { ResumeContent } from "@/types/resume";
import { extractSkills, SKILL_ALIASES } from "@/services/matching/skills";
import { checkCustomizedAgainstOriginal, coverage, numbersIn } from "./factCheck";

/**
 * Build a tailored resume from the ORIGINAL content plus a plan. Structure (roles, dates, education,
 * contact) is copied from the original, so it cannot be changed by the plan. Rewritten text is checked
 * line by line and replaced by the original wording if it is not grounded.
 */
export function applyPlan(original: ResumeContent, originalText: string, plan: TailoringPlan, allowedExtraSkills: string[]): { content: ResumeContent; reverted: string[] } {
  const reverted: string[] = [];
  const origNumbers = new Set(numbersIn(originalText));
  const grounded = (text: string, source: string) => coverage(source, text) >= 0.6 && numbersIn(text).every((n) => origNumbers.has(n));

  // Skills: only from the original resume or candidate-confirmed extras.
  const allowed = new Map<string, string>();
  for (const s of [...original.skills.flatMap((g) => g.items), ...allowedExtraSkills]) allowed.set(s.toLowerCase(), s);
  const show = new Set(plan.skillsToShow.map((s) => s.toLowerCase()).filter((s) => allowed.has(s)));
  for (const s of plan.skillsToShow) if (!allowed.has(s.toLowerCase())) reverted.push(`skill "${s}" not allowed`);
  const catOrder = [...plan.skillCategoryOrder, ...original.skills.map((g) => g.category)];
  const skills = [...original.skills]
    .sort((a, b) => catOrder.indexOf(a.category) - catOrder.indexOf(b.category))
    .map((g) => {
      const items = show.size ? g.items.filter((i) => show.has(i.toLowerCase())) : g.items;
      const order = plan.skillsToShow.map((s) => s.toLowerCase());
      return { ...g, items: items.sort((x, y) => rank(order, x) - rank(order, y)) };
    })
    .filter((g) => g.items.length);
  const confirmedExtras = allowedExtraSkills.filter((s) => show.has(s.toLowerCase()) && !skills.some((g) => g.items.some((i) => i.toLowerCase() === s.toLowerCase())));
  if (confirmedExtras.length) skills.push({ category: "Additional", items: confirmedExtras });

  // Experience: same roles in the same order, bullets reordered/rephrased per plan.
  const experience = original.experience.map((role, ri) => {
    const p = plan.experience.find((x) => x.roleIndex === ri);
    if (!p) return role;
    const used = new Set<number>();
    const bullets: string[] = [];
    for (const b of p.bullets) {
      const src = role.bullets[b.originalIndex];
      if (src === undefined || used.has(b.originalIndex)) continue;
      used.add(b.originalIndex);
      if (grounded(b.text, src)) bullets.push(b.text);
      else { bullets.push(src); reverted.push(`role ${ri} bullet ${b.originalIndex} reverted`); }
    }
    role.bullets.forEach((src, i) => { if (!used.has(i)) bullets.push(src); }); // never drop facts silently
    // A leading product/project label ("HRMS (Human Resource Management System)") stays on top.
    if (role.bullets[0] && isHeaderLine(role.bullets[0])) {
      const idx = bullets.indexOf(role.bullets[0]);
      if (idx > 0) { bullets.splice(idx, 1); bullets.unshift(role.bullets[0]); }
    }
    return { ...role, bullets };
  });

  const projectOrder = [...plan.projectOrder.filter((i) => i < original.projects.length), ...original.projects.map((_, i) => i)];
  const projects = [...new Set(projectOrder)].map((i) => original.projects[i]);

  let summary = original.summary;
  if (plan.summary) {
    const allText = [original.summary ?? "", ...original.experience.flatMap((e) => e.bullets), ...original.projects.flatMap((p) => [p.description ?? "", ...p.bullets])].join(" ");
    if (coverage(allText, plan.summary) >= 0.75 && numbersIn(plan.summary).every((n) => origNumbers.has(n))) summary = plan.summary;
    else reverted.push("summary reverted");
  }

  const content: ResumeContent = { ...original, summary, skills, experience, projects };
  // Final whole-document check. If anything still fails, fall back to the original content.
  const issues = checkCustomizedAgainstOriginal(content, original, originalText, allowedExtraSkills);
  if (issues.some((i) => i.severity === "error")) {
    return { content: original, reverted: [...reverted, ...issues.map((i) => `${i.path}: ${i.message}`), "whole document reverted to original"] };
  }
  return { content, reverted };
}

/** Short label lines without a sentence ending, used in some resumes as a project sub-heading. */
export function isHeaderLine(s: string): boolean {
  return !/[.!]$/.test(s.trim()) && s.trim().split(/\s+/).length <= 7;
}

function rank(order: string[], item: string): number {
  const i = order.indexOf(item.toLowerCase());
  return i === -1 ? 1000 : i;
}

/**
 * Deterministic tailoring used when Claude is unavailable: reorder skills and bullets by overlap with
 * the job's technologies. No rewording.
 */
export function ruleBasedPlan(original: ResumeContent, jobText: string): TailoringPlan {
  const jobSkills = new Set(extractSkills(jobText));
  const relevance = (s: string) => {
    const lower = s.toLowerCase();
    let n = 0;
    for (const canon of jobSkills) if ((SKILL_ALIASES[canon] ?? [canon]).some((a) => lower.includes(a))) n++;
    return n;
  };
  const allSkills = original.skills.flatMap((g) => g.items);
  return {
    jobKeywords: [...jobSkills],
    summary: null,
    skillCategoryOrder: [...original.skills].sort((a, b) => relevance(b.items.join(" ")) - relevance(a.items.join(" "))).map((g) => g.category),
    skillsToShow: [...allSkills].sort((a, b) => relevance(b) - relevance(a)),
    experience: original.experience.map((e, ri) => ({
      roleIndex: ri,
      bullets: e.bullets.map((t, i) => ({ originalIndex: i, text: t, r: relevance(t) })).sort((a, b) => b.r - a.r).map(({ originalIndex, text }) => ({ originalIndex, text })),
    })),
    projectOrder: original.projects.map((p, i) => ({ i, r: relevance([p.name, p.description ?? "", ...p.bullets, ...p.technologies].join(" ")) })).sort((a, b) => b.r - a.r).map((x) => x.i),
    changeNotes: ["Reordered skills, bullets and projects by relevance to the job (no rewording)."],
  };
}
