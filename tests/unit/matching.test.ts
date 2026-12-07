import { describe, expect, it } from "vitest";
import { JobMatchingAgent } from "@/agents/matching";
import { DisabledLLMClient } from "@/integrations/claude/client";
import { bandFor, decide, ruleBreakdown, weightedTotal } from "@/services/matching/rules";
import { extractSkills } from "@/services/matching/skills";
import { SEED_PROFILE, salaryFloorFor } from "@/types/profile";
import { AgentError } from "@/utils/errors";
import { FakeLLM } from "../fakes";
import { makeJob, memoryRepos } from "../helpers";

const profile = { ...SEED_PROFILE, sensitive: { ...SEED_PROFILE.sensitive, willingToRelocate: true } };
const asApp = (j: ReturnType<typeof makeJob>) => ({
  jobTitle: j.title, jobDescription: j.description, location: j.location, workMode: j.workMode, salary: j.salary,
  requiredExperienceMinYears: j.requiredExperience?.minYears ?? null, requiredExperienceMaxYears: j.requiredExperience?.maxYears ?? null,
  descriptionComplete: j.descriptionComplete,
});

describe("scoring rules", () => {
  it("bands", () => {
    expect([95, 85, 75, 65, 10].map(bandFor)).toEqual(["Excellent", "Strong", "Good", "Moderate", "Low"]);
  });
  it("extracts canonical skills", () => {
    expect(extractSkills("Strong ReactJS, TS and Next JS; RTK; MUI; node")).toEqual(expect.arrayContaining(["react", "next.js", "redux", "material ui", "node.js"]));
  });
  it("weights components 35/25/20/10/10", () => {
    const b = { skills: { score: 100, reason: "" }, experience: { score: 0, reason: "" }, role: { score: 100, reason: "" }, location: { score: 0, reason: "" }, salary: { score: 0, reason: "" } };
    expect(weightedTotal(b)).toBe(55);
  });
  it("salary floors by location and remote", () => {
    expect(salaryFloorFor(profile, "Surat, Gujarat").minLpa).toBe(8);
    expect(salaryFloorFor(profile, "Ahmedabad").minLpa).toBe(9);
    expect(salaryFloorFor(profile, "Pune").minLpa).toBe(10);
    expect(salaryFloorFor(profile, "India", "remote").minLpa).toBe(7);
  });
  it("disclosed salary below floor is flagged; undisclosed is neutral", () => {
    const low = ruleBreakdown(asApp(makeJob({ location: "Pune", salary: { minLpa: 6, maxLpa: 9, currency: "INR", raw: "6-9 LPA", disclosed: true } })), profile);
    expect(low.belowSalaryFloor).toBe(true);
    const remote = ruleBreakdown(asApp(makeJob({ location: "Remote, India", workMode: "remote", salary: { minLpa: 6, maxLpa: 8, currency: "INR", raw: "6-8", disclosed: true } })), profile);
    expect(remote.belowSalaryFloor).toBe(false);
    const none = ruleBreakdown(asApp(makeJob()), profile);
    expect(none.belowSalaryFloor).toBe(false);
    expect(none.breakdown.salary.score).toBe(60);
  });
  it("decision rules", () => {
    const base = { breakdown: {} as never, belowSalaryFloor: false, experienceTooHigh: false, irrelevant: false, descriptionComplete: true, autoApplyMinScore: 80, shortlistMinScore: 70 };
    expect(decide({ ...base, score: 85 }).decision).toBe("auto_apply");
    expect(decide({ ...base, score: 75 }).decision).toBe("shortlist");
    expect(decide({ ...base, score: 65 }).decision).toBe("low_priority");
    expect(decide({ ...base, score: 95, belowSalaryFloor: true }).decision).toBe("reject");
    expect(decide({ ...base, score: 95, experienceTooHigh: true }).decision).toBe("reject");
    expect(decide({ ...base, score: 85, descriptionComplete: false }).decision).toBe("needs_details");
  });
});

describe("JobMatchingAgent", () => {
  const goodJob = makeJob({
    description: "Frontend Engineer, 2-4 years. React, TypeScript, Next.js, Redux Toolkit, Tailwind CSS, Jest. Remote within India. ".repeat(3),
    location: "Remote, India", workMode: "remote",
  });

  it("uses Claude for qualitative components and rules for facts, then decides in code", async () => {
    const { repos } = memoryRepos();
    repos.profiles.save(profile);
    const ins = repos.applications.insertDiscovered(1, goodJob);
    if (!ins.inserted) throw new Error();
    const llm = new FakeLLM({
      job_matching: {
        skills: { score: 92, reason: "React, TS, Next.js all match" }, experience: { score: 100, reason: "2-4 years vs 3" }, role: { score: 100, reason: "frontend" },
        requiredYearsMin: 2, requiredYearsMax: 4, isRelevantRole: true, matchedSkills: ["React"], mustHaveGaps: [], summary: "Strong fit.",
      },
    });
    const r = await new JobMatchingAgent().run({ applicationIds: [ins.id] }, { repos, services: { llm }, trigger: "test" });
    expect(r.ok).toBe(true);
    const app = repos.applications.get(ins.id)!;
    // 92*.35 + 100*.25 + 100*.2 + 100*.1 + 60*.1 = 93.2
    expect(app.matchScore).toBe(93);
    expect(app.matchDecision).toBe("auto_apply");
    expect(app.status).toBe("Shortlisted");
    expect(app.matchExplanation).toContain("Skills 92 × 35%");
    expect(llm.calls[0].input).not.toContain("@"); // no contact details sent
  });

  it("rejects when Claude says the role is irrelevant even with a high score", async () => {
    const { repos } = memoryRepos();
    const ins = repos.applications.insertDiscovered(1, goodJob);
    if (!ins.inserted) throw new Error();
    const llm = new FakeLLM({ job_matching: { skills: { score: 90, reason: "" }, experience: { score: 90, reason: "" }, role: { score: 90, reason: "" }, requiredYearsMin: null, requiredYearsMax: null, isRelevantRole: false, matchedSkills: [], mustHaveGaps: [], summary: "" } });
    await new JobMatchingAgent().run({ applicationIds: [ins.id] }, { repos, services: { llm }, trigger: "test" });
    expect(repos.applications.get(ins.id)!.status).toBe("Rejected");
  });

  it("falls back to rules when Claude fails, and asks for details on teaser-only jobs", async () => {
    const { repos } = memoryRepos();
    repos.profiles.save(profile);
    const a = repos.applications.insertDiscovered(1, goodJob);
    const b = repos.applications.insertDiscovered(1, makeJob({ externalJobId: "t1", url: "https://www.linkedin.com/jobs/view/111111111", platform: "linkedin", title: "React.js Developer", companyName: "Globex", description: "Globex\nAhmedabad", descriptionComplete: false, location: "Ahmedabad, Gujarat", requiredExperience: null }));
    if (!a.inserted || !b.inserted) throw new Error();
    const llm = new FakeLLM({ job_matching: new AgentError("llm_connection", "down", { retryable: true }) });
    const r = await new JobMatchingAgent().run({ applicationIds: [a.id, b.id] }, { repos, services: { llm }, trigger: "test" });
    expect(r.output!.results.every((x) => x.method === "rules")).toBe(true);
    expect(repos.applications.get(a.id)!.matchExplanation).toContain("rules only");
    expect(repos.applications.get(b.id)!.status).toBe("Action Required");
    expect(repos.humanActions.list("open")[0].type).toBe("capture_job_details");
  });

  it("works with Claude disabled", async () => {
    const { repos } = memoryRepos();
    const a = repos.applications.insertDiscovered(1, makeJob({ salary: { minLpa: 5, maxLpa: 7, currency: "INR", raw: "5-7 LPA", disclosed: true } }));
    if (!a.inserted) throw new Error();
    await new JobMatchingAgent().run({ applicationIds: [a.id] }, { repos, services: { llm: new DisabledLLMClient() }, trigger: "test" });
    const app = repos.applications.get(a.id)!;
    expect(app.status).toBe("Rejected");
    expect(app.matchExplanation).toMatch(/below your 10 LPA minimum/);
  });
});
