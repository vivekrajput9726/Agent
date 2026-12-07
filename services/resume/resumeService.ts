import path from "node:path";
import type { Repositories } from "@/database/repositories/types";
import type { LLMClient } from "@/integrations/claude/client";
import { RESUME_EXTRACTION_SYSTEM } from "@/prompts/resumeExtraction";
import type { FileStore } from "@/services/files";
import { safeFileName } from "@/services/files";
import { ResumeContentSchema, type ResumeContent } from "@/types/resume";
import type { CandidateProfile } from "@/types/profile";
import { AgentError } from "@/utils/errors";
import { sha256 } from "@/utils/crypto";
import { detectMime, extractResumeText } from "./extract";
import { checkExtractionAgainstText, type FactIssue } from "./factCheck";

export interface UploadResult {
  versionId: number;
  textLength: number;
}

export class ResumeService {
  constructor(
    private repos: Pick<Repositories, "resumes" | "audit">,
    private files: FileStore,
  ) {}

  /** Store a new original resume, extract its text and make it the active source of truth. */
  async uploadOriginal(candidateId: number, fileName: string, data: Buffer): Promise<UploadResult> {
    if (data.length > 10 * 1024 * 1024) throw new AgentError("resume_too_large", "Resume file is larger than 10 MB.");
    const mime = detectMime(fileName, data);
    const text = await extractResumeText(data, mime);
    if (text.length < 200) {
      throw new AgentError("resume_unreadable", "Could not read text from this resume. If it is a scanned image, please upload a text-based PDF or DOCX.");
    }
    const ext = mime === "application/pdf" ? ".pdf" : ".docx";
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const rel = path.join("resumes", "original", `${stamp}_${safeFileName(path.parse(fileName).name)}${ext}`);
    const stored = this.files.write(rel, data);
    const existing = this.repos.resumes.list(candidateId, "original").find((v) => v.sha256 === stored.sha256);
    if (existing) {
      this.repos.resumes.setActiveOriginal(existing.id);
      return { versionId: existing.id, textLength: text.length };
    }
    const v = this.repos.resumes.create({
      candidateId, kind: "original", parentId: null, applicationId: null, label: fileName, filePath: stored.path,
      mimeType: mime, sha256: sha256(data.toString("base64")), extractedText: text, contentJson: null, keywords: [],
      changeNotes: null, isActive: false,
    });
    this.repos.resumes.setActiveOriginal(v.id);
    this.repos.audit.record("user", "resume.upload", `resume:${v.id}`, { fileName, bytes: data.length });
    return { versionId: v.id, textLength: text.length };
  }

  /**
   * Turn the original resume into structured content with Claude, then verify every extracted fact
   * against the raw text. Facts that can't be found are dropped and reported.
   */
  async structureOriginal(versionId: number, llm: LLMClient): Promise<{ content: ResumeContent; issues: FactIssue[] }> {
    const v = this.repos.resumes.get(versionId);
    if (!v || v.kind !== "original" || !v.extractedText) throw new AgentError("resume_missing", "Original resume not found.");
    const pdf = v.mimeType === "application/pdf" ? this.files.read(v.filePath).toString("base64") : undefined;
    const { data } = await llm.structured({
      purpose: "resume_extraction",
      system: RESUME_EXTRACTION_SYSTEM,
      input: `Extract the resume into the schema.\n\n<resume_text>\n${v.extractedText}\n</resume_text>`,
      pdfBase64: pdf,
      schema: ResumeContentSchema,
      effort: "medium",
    });
    const issues = checkExtractionAgainstText(data, v.extractedText);
    const cleaned = dropUngrounded(data, issues);
    this.repos.resumes.updateParsed(versionId, { contentJson: JSON.stringify(cleaned) });
    return { content: cleaned, issues };
  }

  getActiveOriginal(candidateId: number) {
    return this.repos.resumes.getActiveOriginal(candidateId);
  }

  getStructured(versionId: number): ResumeContent | null {
    const v = this.repos.resumes.get(versionId);
    if (!v?.contentJson) return null;
    return ResumeContentSchema.parse(JSON.parse(v.contentJson));
  }
}

/** Remove the items that failed grounding (bullets, skills, certifications) so they never propagate. */
function dropUngrounded(c: ResumeContent, issues: FactIssue[]): ResumeContent {
  const bad = new Set(issues.filter((i) => i.severity === "error").map((i) => i.path));
  return {
    ...c,
    name: bad.has("name") ? null : c.name,
    contact: { ...c.contact, email: bad.has("contact.email") ? null : c.contact.email },
    experience: c.experience
      .filter((_, i) => !bad.has(`experience[${i}].company`) && !bad.has(`experience[${i}].title`))
      .map((e) => ({ ...e, bullets: e.bullets.filter((_, j) => !bad.has(`experience[${c.experience.indexOf(e)}].bullets[${j}]`)) })),
    education: c.education.filter((_, i) => !bad.has(`education[${i}].institution`)),
    skills: c.skills.map((g, i) => ({ ...g, items: g.items.filter((_, j) => !bad.has(`skills[${i}].items[${j}]`)) })).filter((g) => g.items.length),
    certifications: c.certifications.filter((_, i) => !bad.has(`certifications[${i}]`)),
  };
}

/**
 * Build a profile *proposal* from verified resume content. Returned to the dashboard for the
 * candidate to review; it is not saved until they confirm.
 */
export function proposeProfileFromResume(current: CandidateProfile, c: ResumeContent): CandidateProfile {
  const link = (re: RegExp) => c.contact.links.find((l) => re.test(l)) ?? null;
  const resumeSkills = c.skills.flatMap((g) => g.items);
  const mergedSkills = [...new Set([...current.skills.technical, ...resumeSkills])];
  return {
    ...current,
    contact: {
      ...current.contact,
      fullName: c.name ?? current.contact.fullName,
      email: c.contact.email ?? current.contact.email,
      phone: c.contact.phone ?? current.contact.phone,
      city: c.contact.location ?? current.contact.city,
      linkedinUrl: link(/linkedin\.com/i) ?? current.contact.linkedinUrl,
      githubUrl: link(/github\.com/i) ?? current.contact.githubUrl,
      portfolioUrl: c.contact.links.find((l) => !/linkedin|github/i.test(l)) ?? current.contact.portfolioUrl,
    },
    headline: c.headline ?? current.headline,
    summary: c.summary ?? current.summary,
    skills: { ...current.skills, technical: mergedSkills },
    experience: c.experience.map((e) => ({
      company: e.company, title: e.title, location: e.location, startDate: e.startDate, endDate: e.endDate,
      current: !e.endDate || /present|current|till date|now/i.test(e.endDate), highlights: e.bullets, technologies: [],
    })),
    education: c.education.map((e) => ({ institution: e.institution, degree: e.degree, field: e.field, startDate: e.startDate, endDate: e.endDate, grade: e.grade })),
    projects: c.projects.map((p) => ({ name: p.name, description: p.description, highlights: p.bullets, technologies: p.technologies, url: null })),
    certifications: c.certifications,
    confirmedByCandidateAt: null,
  };
}
