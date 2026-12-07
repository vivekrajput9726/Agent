import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { ResumeOptimizationAgent } from "@/agents/resumeOptimization";
import { DisabledLLMClient } from "@/integrations/claude/client";
import { FileStore } from "@/services/files";
import { extractResumeText } from "@/services/resume/extract";
import { renderResumePdf } from "@/services/resume/render";
import { ResumeContentSchema } from "@/types/resume";
import { FakeLLM } from "../fakes";
import { SAMPLE_RESUME } from "../fixtures/sampleResume";
import { makeJob, memoryRepos } from "../helpers";

async function setup() {
  const { repos } = memoryRepos();
  const files = new FileStore(fs.mkdtempSync(path.join(os.tmpdir(), "ja-")));
  const pdf = await renderResumePdf(SAMPLE_RESUME);
  const text = await extractResumeText(pdf, "application/pdf");
  const stored = files.write("resumes/original/sample.pdf", pdf);
  const v = repos.resumes.create({ candidateId: 1, kind: "original", parentId: null, applicationId: null, label: "sample.pdf", filePath: stored.path, mimeType: "application/pdf", sha256: stored.sha256, extractedText: text, contentJson: JSON.stringify(SAMPLE_RESUME), keywords: [], changeNotes: null, isActive: false });
  repos.resumes.setActiveOriginal(v.id);
  const ins = repos.applications.insertDiscovered(1, makeJob({ description: "We need Vite and Jest experience, plus React and TypeScript. Build workflow dashboards. ".repeat(4) }));
  if (!ins.inserted) throw new Error();
  repos.applications.updateStatus(ins.id, "Shortlisted");
  return { repos, files, appId: ins.id };
}

describe("ResumeOptimizationAgent", () => {
  it("applies a grounded Claude plan, reverts invented content, renders and versions the PDF", async () => {
    const { repos, files, appId } = await setup();
    const llm = new FakeLLM({
      resume_tailoring: {
        jobKeywords: ["Vite", "Jest", "React"],
        summary: "Frontend developer with 3 years of experience building React and TypeScript applications.",
        skillCategoryOrder: ["Tooling", "Frontend"],
        skillsToShow: ["Vite", "Jest", "React.js", "TypeScript", "GraphQL"],
        experience: [{ roleIndex: 0, bullets: [
          { originalIndex: 1, text: "Migrated the build from CRA to Vite, cutting build time by 40%." },
          { originalIndex: 0, text: "Led a team of 12 engineers and improved revenue by 300%." },
        ] }],
        projectOrder: [0],
        changeNotes: ["Moved Vite migration first"],
      },
    });
    const r = await new ResumeOptimizationAgent().run({ applicationId: appId }, { repos, services: { llm, files }, trigger: "test" });
    expect(r.ok).toBe(true);
    const out = r.output!;
    expect(out.method).toBe("claude");
    expect(out.reverted.join("\n")).toMatch(/GraphQL/);
    expect(out.reverted.join("\n")).toMatch(/bullet 0 reverted/);
    const v = repos.resumes.get(out.resumeVersionId)!;
    const content = ResumeContentSchema.parse(JSON.parse(v.contentJson!));
    expect(content.skills[0].category).toBe("Tooling");
    expect(content.experience[0].bullets[0]).toMatch(/Vite/);
    expect(content.experience[0].bullets.join(" ")).not.toMatch(/team of 12|300%/);
    expect(content.experience[0].startDate).toBe("Jan 2023");
    const text = await extractResumeText(files.read(out.filePath), "application/pdf");
    expect(text).toContain("Test Candidate");
    const app = repos.applications.get(appId)!;
    expect(app.status).toBe("Resume Prepared");
    expect(app.resumeVersionId).toBe(out.resumeVersionId);
  });

  it("falls back to rule-based reordering without Claude", async () => {
    const { repos, files, appId } = await setup();
    const r = await new ResumeOptimizationAgent().run({ applicationId: appId }, { repos, services: { llm: new DisabledLLMClient(), files }, trigger: "test" });
    expect(r.output!.method).toBe("rules");
    expect(r.output!.reverted).toEqual([]);
  });

  it("hands back to the user when no resume is uploaded", async () => {
    const { repos } = memoryRepos();
    const files = new FileStore(fs.mkdtempSync(path.join(os.tmpdir(), "ja-")));
    const ins = repos.applications.insertDiscovered(1, makeJob());
    if (!ins.inserted) throw new Error();
    const r = await new ResumeOptimizationAgent().run({ applicationId: ins.id }, { repos, services: { llm: new DisabledLLMClient(), files }, trigger: "test" });
    expect(r.humanAction?.actionType).toBe("resume_missing");
  });
});
