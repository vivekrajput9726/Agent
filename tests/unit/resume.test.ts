import { describe, expect, it } from "vitest";
import { renderResumePdf } from "@/services/resume/render";
import { detectMime, extractResumeText } from "@/services/resume/extract";
import { checkCustomizedAgainstOriginal, checkExtractionAgainstText } from "@/services/resume/factCheck";
import { proposeProfileFromResume } from "@/services/resume/resumeService";
import { SEED_PROFILE } from "@/types/profile";
import { SAMPLE_RESUME } from "../fixtures/sampleResume";

describe("resume pipeline", () => {
  it("renders an ATS-friendly PDF whose text can be read back", async () => {
    const pdf = await renderResumePdf(SAMPLE_RESUME);
    expect(detectMime("x.pdf", pdf)).toBe("application/pdf");
    const text = await extractResumeText(pdf, "application/pdf");
    expect(text).toContain("Test Candidate");
    expect(text).toContain("Migrated the build from CRA to Vite");
    expect(checkExtractionAgainstText(SAMPLE_RESUME, text)).toEqual([]);
  });

  it("flags extracted facts that are not in the resume", () => {
    const fake = structuredClone(SAMPLE_RESUME);
    fake.experience[0].company = "Google";
    fake.skills[0].items.push("Kubernetes");
    const issues = checkExtractionAgainstText(fake, "Test Candidate Example Labs Software Developer React.js TypeScript");
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(["experience[0].company", "skills[0].items[4]"]));
  });

  it("allows reordering/rephrasing but rejects invented facts in a customized resume", async () => {
    const text = await extractResumeText(await renderResumePdf(SAMPLE_RESUME), "application/pdf");
    const ok = structuredClone(SAMPLE_RESUME);
    ok.skills.reverse();
    ok.experience[0].bullets = [
      "Migrated the build from CRA to Vite, cutting build time by 40%.",
      "Built workflow management dashboard features in React.js and TypeScript.",
    ];
    expect(checkCustomizedAgainstOriginal(ok, SAMPLE_RESUME, text, [])).toEqual([]);

    const bad = structuredClone(SAMPLE_RESUME);
    bad.experience[0].startDate = "Jan 2021"; // stretched dates
    bad.experience[0].bullets.push("Improved performance by 70% using GraphQL."); // invented number/claim
    bad.skills[0].items.push("GraphQL"); // skill not in resume
    bad.certifications.push("AWS Certified Developer");
    const issues = checkCustomizedAgainstOriginal(bad, SAMPLE_RESUME, text, []);
    const msgs = issues.map((i) => i.message).join("\n");
    expect(msgs).toMatch(/does not match the original/);
    expect(msgs).toMatch(/GraphQL/);
    expect(msgs).toMatch(/AWS Certified/);
  });

  it("accepts skills the candidate confirmed on their profile", async () => {
    const text = await extractResumeText(await renderResumePdf(SAMPLE_RESUME), "application/pdf");
    const c = structuredClone(SAMPLE_RESUME);
    c.skills[1].items.push("Playwright");
    expect(checkCustomizedAgainstOriginal(c, SAMPLE_RESUME, text, ["Playwright"])).toEqual([]);
  });

  it("proposes a profile from resume content without confirming it", () => {
    const p = proposeProfileFromResume(SEED_PROFILE, SAMPLE_RESUME);
    expect(p.contact.fullName).toBe("Test Candidate");
    expect(p.experience[0].current).toBe(true);
    expect(p.confirmedByCandidateAt).toBeNull();
    expect(p.skills.technical).toContain("Vite");
  });
});
