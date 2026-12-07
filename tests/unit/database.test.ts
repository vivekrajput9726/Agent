import { describe, expect, it } from "vitest";
import { makeJob, memoryRepos } from "../helpers";

describe("application repository", () => {
  it("inserts a discovered job and detects duplicates by external id, URL and company+title", () => {
    const { repos } = memoryRepos();
    const first = repos.applications.insertDiscovered(1, makeJob());
    expect(first.inserted).toBe(true);

    const sameId = repos.applications.insertDiscovered(1, makeJob({ url: "https://boards.greenhouse.io/acme/jobs/123?gh_src=x&utm_source=y" }));
    expect(sameId).toMatchObject({ inserted: false, reason: "external_id" });

    const sameUrl = repos.applications.insertDiscovered(1, makeJob({ externalJobId: "999", url: "https://www.boards.greenhouse.io/acme/jobs/123/?utm_campaign=z" }));
    expect(sameUrl).toMatchObject({ inserted: false, reason: "url" });

    const repost = repos.applications.insertDiscovered(1, makeJob({ externalJobId: "456", url: "https://boards.greenhouse.io/acme/jobs/456", companyName: "ACME Private Limited", title: "Frontend  Engineer" }));
    expect(repost).toMatchObject({ inserted: false, reason: "company_title" });

    const other = repos.applications.insertDiscovered(1, makeJob({ externalJobId: "789", url: "https://boards.greenhouse.io/acme/jobs/789", title: "Backend Engineer" }));
    expect(other.inserted).toBe(true);
    expect(repos.applications.count()).toBe(2);
  });

  it("tracks status, match, submission and errors", () => {
    const { repos } = memoryRepos();
    const r = repos.applications.insertDiscovered(1, makeJob());
    if (!r.inserted) throw new Error("expected insert");
    repos.applications.saveMatch(r.id, { score: 86, band: "Strong", decision: "auto_apply", explanation: "x", breakdown: {}, method: "rules", model: null });
    repos.applications.updateStatus(r.id, "Ready to Apply");
    repos.applications.appendError(r.id, "first");
    repos.applications.appendError(r.id, "second");
    repos.applications.markSubmitted(r.id, { confirmation: "Thanks for applying", referenceId: null, method: "confirmation_page", verified: true });
    const app = repos.applications.get(r.id)!;
    expect(app.matchScore).toBe(86);
    expect(app.status).toBe("Applied");
    expect(app.errorLog?.split("\n")).toHaveLength(2);
    expect(repos.applications.countSubmittedSince(new Date(Date.now() - 60_000).toISOString())).toBe(1);
    expect(repos.applications.hasSubmittedSimilar(1, "Acme", "frontend engineer", -1)).toBe(true);
  });

  it("stores profile and settings with validation and defaults", () => {
    const { repos } = memoryRepos();
    const p = repos.profiles.get();
    expect(p.preferences.expectedSalaryMinLpa).toBe(12);
    expect(p.contact.fullName).toBeNull(); // never invented
    const s = repos.settings.get();
    expect(s.applications.autonomousSubmission).toBe(false);
    expect(() => repos.settings.save({ ...s, matching: { ...s.matching, autoApplyMinScore: 140 } })).toThrow();
  });

  it("command queue claims in order exactly once", () => {
    const { repos } = memoryRepos();
    repos.commands.enqueue("run_discovery");
    repos.commands.enqueue("run_matching");
    expect(repos.commands.claimNext()?.type).toBe("run_discovery");
    expect(repos.commands.claimNext()?.type).toBe("run_matching");
    expect(repos.commands.claimNext()).toBeNull();
  });
});
