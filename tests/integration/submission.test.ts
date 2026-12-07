import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApplicationPreparationAgent } from "@/agents/preparation";
import { ApplicationSubmissionAgent, startOfTodayIST } from "@/agents/submission";
import { ApplicationVerificationAgent, analyzeConfirmationPage, matchConfirmationEmail } from "@/agents/verification";
import { preparedSessions } from "@/automation/sessions";
import { FileStore } from "@/services/files";
import { renderResumePdf } from "@/services/resume/render";
import { proposeProfileFromResume } from "@/services/resume/resumeService";
import { SEED_PROFILE } from "@/types/profile";
import type { Repositories } from "@/database";
import { SAMPLE_RESUME } from "../fixtures/sampleResume";
import { erroringForm, greenhouseLikeForm, silentPage, thankYouPage } from "../fixtures/forms";
import { chromePath, serve, testBrowser } from "../browser";
import { makeJob, memoryRepos } from "../helpers";

const browser = testBrowser();
let srv: Awaited<ReturnType<typeof serve>>;
beforeAll(async () => {
  srv = await serve({
    "/job-ok": greenhouseLikeForm().replace('action="/submit"', 'action="/thanks"').replace('method="post"', 'method="get"'),
    "/job-silent": greenhouseLikeForm().replace('action="/submit"', 'action="/careers"').replace('method="post"', 'method="get"'),
    "/job-error": erroringForm,
    "/thanks": thankYouPage,
    "/careers": silentPage,
  });
});
afterAll(async () => { await browser.closeAll(); await srv.close(); });

function enableAuto(repos: Repositories) {
  const s = repos.settings.get();
  repos.settings.save({ ...s, applications: { ...s.applications, autonomousSubmission: true, dailyLimit: 5 }, platforms: { ...s.platforms, greenhouse: { ...s.platforms.greenhouse, autoSubmit: true } } });
}

async function prepared(pathname: string, opts: { auto?: boolean; score?: number } = {}) {
  const { repos } = memoryRepos();
  const files = new FileStore(fs.mkdtempSync(path.join(os.tmpdir(), "ja-sub-")));
  const profile = proposeProfileFromResume(SEED_PROFILE, SAMPLE_RESUME);
  profile.sensitive = { ...profile.sensitive, noticePeriodDays: 0, willingToRelocate: true };
  profile.confirmedByCandidateAt = new Date().toISOString();
  repos.profiles.save(profile);
  if (opts.auto !== false) enableAuto(repos);
  const ins = repos.applications.insertDiscovered(1, makeJob({ url: `${srv.base}${pathname}`, applyUrl: null, companyName: "Acme Software", title: "Frontend Engineer", externalJobId: pathname }));
  if (!ins.inserted) throw new Error();
  const score = opts.score ?? 88;
  repos.applications.saveMatch(ins.id, { score, band: "Strong", decision: score >= 80 ? "auto_apply" : "shortlist", explanation: "", breakdown: {}, method: "rules", model: null });
  const pdf = files.write("resumes/customized/r.pdf", await renderResumePdf(SAMPLE_RESUME));
  const v = repos.resumes.create({ candidateId: 1, kind: "customized", parentId: null, applicationId: ins.id, label: "r", filePath: pdf.path, mimeType: "application/pdf", sha256: pdf.sha256, extractedText: null, contentJson: null, keywords: [], changeNotes: null, isActive: false });
  repos.applications.linkResume(ins.id, v.id, pdf.path);
  const r = await new ApplicationPreparationAgent().run({ applicationId: ins.id }, { repos, services: { browser, files }, trigger: "test" });
  expect(r.output?.outcome).toBe("ready");
  return { repos, files, id: ins.id };
}

describe("submission policy gates (no browser)", () => {
  it("blocks when autonomous submission is off, score is low, or platform forbids it", () => {
    const { repos } = memoryRepos();
    const ins = repos.applications.insertDiscovered(1, makeJob());
    if (!ins.inserted) throw new Error();
    repos.applications.saveMatch(ins.id, { score: 75, band: "Good", decision: "shortlist", explanation: "", breakdown: {}, method: "rules", model: null });
    const g = ApplicationSubmissionAgent.gates({ applicationId: ins.id }, { repos });
    expect(g.join("\n")).toMatch(/turned off/);
    expect(g.join("\n")).toMatch(/not auto-apply/);
    const li = repos.applications.insertDiscovered(1, makeJob({ platform: "linkedin", externalJobId: "9", url: "https://www.linkedin.com/jobs/view/999999999", title: "React Dev" }));
    if (!li.inserted) throw new Error();
    expect(ApplicationSubmissionAgent.gates({ applicationId: li.id, approvedByUser: true }, { repos }).join()).toMatch(/does not permit automated submission/);
  });

  it("never submits before the candidate confirms their profile, even when approved", () => {
    const { repos } = memoryRepos();
    const ins = repos.applications.insertDiscovered(1, makeJob());
    if (!ins.inserted) throw new Error();
    expect(repos.profiles.get().confirmedByCandidateAt).toBeFalsy();
    expect(ApplicationSubmissionAgent.gates({ applicationId: ins.id, approvedByUser: true }, { repos }).join()).toMatch(/profile is not confirmed/);
    repos.profiles.save({ ...repos.profiles.get(), confirmedByCandidateAt: new Date().toISOString() });
    expect(ApplicationSubmissionAgent.gates({ applicationId: ins.id, approvedByUser: true }, { repos }).join()).not.toMatch(/profile is not confirmed/);
  });
  it("computes IST day start", () => {
    expect(startOfTodayIST(new Date("2026-12-07T02:00:00Z"))).toBe("2026-12-06T18:30:00.000Z");
  });
});

describe.skipIf(!chromePath())("submit + verify (real Chromium)", () => {
  it("submits an eligible application and verifies via confirmation page and reference id", async () => {
    const { repos, id } = await prepared("/job-ok");
    const s = await new ApplicationSubmissionAgent().run({ applicationId: id }, { repos, services: { browser }, trigger: "test" });
    expect(s.output).toMatchObject({ submitted: true, blockedBy: [] });
    const v = await new ApplicationVerificationAgent().run({ applicationId: id, mode: "page" }, { repos, services: { email: null }, trigger: "test" });
    expect(v.output).toMatchObject({ verified: true, referenceId: "GH-48213", status: "Applied" });
    const app = repos.applications.get(id)!;
    expect(app.status).toBe("Applied");
    expect(app.applicationReferenceId).toBe("GH-48213");
    expect(app.verificationMethod).toMatch(/confirmation_message/);
    // A second submit is refused.
    expect(ApplicationSubmissionAgent.gates({ applicationId: id, approvedByUser: true }, { repos }).join()).toMatch(/already clicked/);
  });

  it("marks Submission Unverified when no confirmation appears, and never re-clicks", async () => {
    const { repos, id } = await prepared("/job-silent");
    await new ApplicationSubmissionAgent().run({ applicationId: id }, { repos, services: { browser }, trigger: "test" });
    const v = await new ApplicationVerificationAgent().run({ applicationId: id, mode: "page" }, { repos, services: { email: null }, trigger: "test" });
    expect(v.output!.status).toBe("Submission Unverified");
    expect(repos.applications.get(id)!.status).toBe("Submission Unverified");
    expect(repos.attempts.hasSubmitClick(id)).toBe(true);
  });

  it("detects form errors after submit and hands back without retrying", async () => {
    const { repos, id } = await prepared("/job-error");
    await new ApplicationSubmissionAgent().run({ applicationId: id }, { repos, services: { browser }, trigger: "test" });
    const v = await new ApplicationVerificationAgent().run({ applicationId: id, mode: "page" }, { repos, services: { email: null }, trigger: "test" });
    expect(v.output!.status).toBe("Action Required");
    expect(repos.humanActions.openForApplication(id)[0].type).toBe("verification_failed");
  });

  it("does not submit a shortlisted (70-79) job without the user's approval, but does with it", async () => {
    const { repos, id } = await prepared("/job-ok", { score: 75 });
    const s1 = await new ApplicationSubmissionAgent().run({ applicationId: id }, { repos, services: { browser }, trigger: "test" });
    expect(s1.output!.submitted).toBe(false);
    expect(preparedSessions.get(id)).not.toBeNull();
    const s2 = await new ApplicationSubmissionAgent().run({ applicationId: id, approvedByUser: true }, { repos, services: { browser }, trigger: "test" });
    expect(s2.output!.submitted).toBe(true);
    preparedSessions.delete(id);
  });

  it("respects the daily limit", async () => {
    const { repos, id } = await prepared("/job-ok");
    const s = repos.settings.get();
    repos.settings.save({ ...s, applications: { ...s.applications, dailyLimit: 0 } });
    const r = await new ApplicationSubmissionAgent().run({ applicationId: id }, { repos, services: { browser }, trigger: "test" });
    expect(r.output!.blockedBy.join()).toMatch(/daily limit/);
    preparedSessions.delete(id);
  });
});

describe("verification helpers", () => {
  it("analyzes pages", () => {
    expect(analyzeConfirmationPage("https://x/thanks", "", [], false).verified).toBe(true);
    expect(analyzeConfirmationPage("https://x/apply", "Apply now", [], true).verified).toBe(false);
  });
  it("matches confirmation emails by company, title and confirmation wording", () => {
    const msgs = [
      { messageId: "1", from: "no-reply@acme.example", subject: "Thank you for applying to Acme Software", date: "2026-12-07T05:00:00Z", html: null, text: "We've received your application for Frontend Engineer." },
      { messageId: "2", from: "news@other.example", subject: "Thank you for applying", date: "2026-12-07T05:00:00Z", html: null, text: "Backend role at Globex" },
    ];
    expect(matchConfirmationEmail(msgs, "Acme Software", "Frontend Engineer", "2026-12-07T00:00:00Z")?.messageId).toBe("1");
    expect(matchConfirmationEmail(msgs, "Acme Software", "Frontend Engineer", "2026-12-08T00:00:00Z")).toBeNull();
  });
});
