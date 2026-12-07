import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AgentServices } from "@/agents/base";
import { classifyEmail, formatSummary } from "@/agents/tracking";
import { DisabledLLMClient } from "@/integrations/claude/client";
import type { ApiDiscoverySource } from "@/integrations/platforms/types";
import type { MailboxReader, MailMessage } from "@/integrations/email/types";
import { JobApplicationOrchestrator } from "@/orchestrator/orchestrator";
import { FileStore } from "@/services/files";
import { Notifier } from "@/services/notifier";
import { renderResumePdf } from "@/services/resume/render";
import { extractResumeText } from "@/services/resume/extract";
import { proposeProfileFromResume } from "@/services/resume/resumeService";
import { SEED_PROFILE } from "@/types/profile";
import { SAMPLE_RESUME } from "../fixtures/sampleResume";
import { greenhouseLikeForm, thankYouPage } from "../fixtures/forms";
import { chromePath, serve, testBrowser } from "../browser";
import { makeJob, memoryRepos } from "../helpers";

const browser = testBrowser();
let srv: Awaited<ReturnType<typeof serve>>;
beforeAll(async () => {
  srv = await serve({
    "/jobs/1": greenhouseLikeForm().replace('action="/submit"', 'action="/thanks"').replace('method="post"', 'method="get"'),
    "/thanks": thankYouPage,
  });
});
afterAll(async () => { await browser.closeAll(); await srv.close(); });

describe.skipIf(!chromePath())("end-to-end pipeline (real Chromium, local ATS fixture, Claude disabled)", () => {
  it("discovers, scores, tailors, prepares, submits and verifies one job; tracks an interview email; summarises", async () => {
    const { repos } = memoryRepos();
    const files = new FileStore(fs.mkdtempSync(path.join(os.tmpdir(), "ja-e2e-")));
    // Candidate with an uploaded original resume.
    const profile = proposeProfileFromResume(SEED_PROFILE, SAMPLE_RESUME);
    profile.totalExperienceYears = 3;
    profile.sensitive = { ...profile.sensitive, noticePeriodDays: 0, willingToRelocate: true };
    profile.confirmedByCandidateAt = new Date().toISOString();
    repos.profiles.save(profile);
    const pdf = await renderResumePdf(SAMPLE_RESUME);
    const stored = files.write("resumes/original/o.pdf", pdf);
    const orig = repos.resumes.create({ candidateId: 1, kind: "original", parentId: null, applicationId: null, label: "o.pdf", filePath: stored.path, mimeType: "application/pdf", sha256: stored.sha256, extractedText: await extractResumeText(pdf, "application/pdf"), contentJson: JSON.stringify(SAMPLE_RESUME), keywords: [], changeNotes: null, isActive: false });
    repos.resumes.setActiveOriginal(orig.id);
    // Autonomous submission explicitly enabled for Greenhouse-hosted forms.
    const s = repos.settings.get();
    repos.settings.save({ ...s, atsBoards: { ...s.atsBoards, greenhouse: ["acme"] }, applications: { ...s.applications, autonomousSubmission: true }, platforms: { ...s.platforms, greenhouse: { ...s.platforms.greenhouse, autoSubmit: true } } });

    const source: ApiDiscoverySource = {
      info: { platform: "greenhouse", label: "test", accessMode: "api", submitMode: "auto_allowed", notes: "" },
      discover: async () => ({ jobs: [makeJob({
        url: `${srv.base}/jobs/1`, applyUrl: null, companyName: "Acme Software", title: "Frontend Engineer", externalJobId: "acme:1",
        description: "Frontend Engineer (React). 2-4 years of experience with React.js, TypeScript and Next.js, Tailwind CSS, Vite and Jest. Build workflow dashboards. Remote within India.".repeat(2),
        location: "Remote, India", workMode: "remote",
      })], errors: [] }),
    };
    const inbox: MailMessage[] = [];
    const mailbox: MailboxReader = { fetchSince: async () => inbox };
    const services: AgentServices = { llm: new DisabledLLMClient(), files, browser, email: mailbox, notifier: new Notifier(repos.notifications, null, () => null) };
    const orch = new JobApplicationOrchestrator(repos, services);

    const report = await orch.runPipeline("test", { apiSources: [source], emailSources: [] });
    expect(report.errors).toEqual([]);
    expect(report).toMatchObject({ discovered: 1, scored: 1, prepared: 1, submitted: 1, verified: 1 });
    const [app] = repos.applications.list();
    expect(app.status).toBe("Applied");
    expect(app.matchScore).toBeGreaterThanOrEqual(80);
    expect(app.applicationReferenceId).toBe("GH-48213");
    expect(repos.resumes.listForApplication(app.id)).toHaveLength(1);

    // Second run: nothing new, nothing re-submitted.
    const again = await orch.runPipeline("test", { apiSources: [source], emailSources: [] });
    expect(again).toMatchObject({ discovered: 0, submitted: 0 });

    // Recruiter email moves it to Interview Scheduled.
    inbox.push({ messageId: "x", from: "talent@acme.example", subject: "Acme Software - Interview for Frontend Engineer", date: new Date().toISOString(), html: null, text: "Hi, we'd like to schedule a technical round. Please share your availability." });
    await orch.handle({ id: 1, type: "check_email", payload: {}, status: "running", result: null, createdAt: "" });
    expect(repos.applications.get(app.id)!.status).toBe("Interview Scheduled");

    const out = await orch.handle({ id: 2, type: "daily_summary", payload: {}, status: "running", result: null, createdAt: "" });
    const summary = JSON.parse(out);
    expect(summary).toMatchObject({ discovered: 1, submitted: 0 }); // status moved on from Applied
    expect(repos.notifications.list().some((n) => n.kind === "daily_summary")).toBe(true);
    expect(repos.audit.recent().some((a) => a.action === "application.submit_click")).toBe(true);
  });
});

describe("tracking", () => {
  const apps = [makeJob({ companyName: "Acme Software" }), makeJob({ companyName: "Globex", externalJobId: "2" })].map((j, i) => ({ ...j, id: i + 1, companyName: j.companyName, jobTitle: j.title, status: "Applied" })) as never[];
  it("classifies interview, offer and rejection only for a single matching company", () => {
    const m = (subject: string, text: string) => ({ messageId: "m", from: "x@y", subject, date: "", html: null, text });
    expect(classifyEmail(m("Acme Software update", "Unfortunately we will not be moving forward."), apps)?.to).toBe("Rejected");
    expect(classifyEmail(m("Offer from Globex", "We are pleased to offer you the role"), apps)?.to).toBe("Offer Received");
    expect(classifyEmail(m("Hello", "Acme Software and Globex interview"), apps)).toBeNull();
  });
  it("formats the summary", () => {
    expect(formatSummary({ date: "7 Dec", discovered: 3, matched: 2, submitted: 1, verified: 1, needsAssistance: 0, failed: 0, newInterviews: 0, offers: 0, topMatches: [] })).toContain("Applications submitted: 1 (1 verified)");
  });
});
