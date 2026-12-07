import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApplicationPreparationAgent } from "@/agents/preparation";
import { preparedSessions } from "@/automation/sessions";
import { readFormFields } from "@/automation/forms";
import { FileStore } from "@/services/files";
import { renderResumePdf } from "@/services/resume/render";
import { proposeProfileFromResume } from "@/services/resume/resumeService";
import { SEED_PROFILE } from "@/types/profile";
import { SAMPLE_RESUME } from "../fixtures/sampleResume";
import { captchaPage, closedPage, greenhouseLikeForm, otherJobPage } from "../fixtures/forms";
import { chromePath, serve, testBrowser } from "../browser";
import { makeJob, memoryRepos } from "../helpers";

const hasChrome = !!chromePath();
const browser = testBrowser();
let srv: Awaited<ReturnType<typeof serve>>;

beforeAll(async () => {
  srv = await serve({
    "/clean": greenhouseLikeForm(),
    "/sensitive": greenhouseLikeForm({ expectedCtc: true, consent: true }),
    "/captcha": captchaPage,
    "/closed": closedPage,
    "/other": otherJobPage,
  });
});
afterAll(async () => { await browser.closeAll(); await srv.close(); });

async function setup(pathname: string, platform: "greenhouse" | "linkedin" = "greenhouse") {
  const { repos } = memoryRepos();
  const files = new FileStore(fs.mkdtempSync(path.join(os.tmpdir(), "ja-data-")));
  const profile = proposeProfileFromResume(SEED_PROFILE, SAMPLE_RESUME);
  profile.sensitive = { ...profile.sensitive, noticePeriodDays: 0, currentCtcLpa: 6.5, willingToRelocate: true };
  repos.profiles.save(profile);
  const ins = repos.applications.insertDiscovered(1, makeJob({ platform, url: `${srv.base}${pathname}`, applyUrl: null, companyName: "Acme Software", title: "Frontend Engineer", externalJobId: pathname }));
  if (!ins.inserted) throw new Error();
  const resume = files.write("resumes/customized/r.pdf", await renderResumePdf(SAMPLE_RESUME));
  const v = repos.resumes.create({ candidateId: 1, kind: "customized", parentId: null, applicationId: ins.id, label: "r", filePath: resume.path, mimeType: "application/pdf", sha256: resume.sha256, extractedText: null, contentJson: null, keywords: [], changeNotes: null, isActive: false });
  repos.applications.linkResume(ins.id, v.id, resume.path);
  return { repos, files, id: ins.id };
}

describe.skipIf(!hasChrome)("ApplicationPreparationAgent (real Chromium, local fixtures)", () => {
  it("fills a clean form from verified data and marks it Ready to Apply", async () => {
    const { repos, files, id } = await setup("/clean");
    const r = await new ApplicationPreparationAgent().run({ applicationId: id }, { repos, services: { browser, files }, trigger: "test" });
    expect(r.error).toBeUndefined();
    expect(r.output!.outcome).toBe("ready");
    expect(repos.applications.get(id)!.status).toBe("Ready to Apply");
    const s = preparedSessions.get(id)!;
    const vals = Object.fromEntries((await readFormFields(s.page)).map((f) => [f.label, f.value]));
    expect(vals["First Name *"]).toBe("Test");
    expect(vals["Last Name *"]).toBe("Candidate");
    expect(vals["Email *"]).toBe("test@example.com");
    expect(vals["What is your notice period? *"]).toBe("Immediate (0 days)");
    expect(vals["How did you hear about this job?"]).toBe("Company website");
    expect(vals["Are you willing to relocate? *"]).toBe("Yes");
    expect(vals["Resume/CV *"]).toBe("r.pdf");
    expect(vals["Gender"]).toBeNull(); // voluntary demographic: left blank
    expect(vals["Cover Letter"]).toBeNull();
    expect(repos.attempts.listForApplication(id)[0].screenshotPath).toMatch(/prepared\.png$/);
    preparedSessions.delete(id);
  });

  it("never ticks consent and hands expected CTC to the user", async () => {
    const { repos, files, id } = await setup("/sensitive");
    const r = await new ApplicationPreparationAgent().run({ applicationId: id }, { repos, services: { browser, files }, trigger: "test" });
    expect(r.output!.outcome).toBe("needs_user");
    const items = r.output!.handoffs.join("\n");
    expect(items).toMatch(/Expected CTC/);
    expect(items).toMatch(/Declaration needs your explicit consent/);
    const s = preparedSessions.get(id)!;
    expect(await s.page.locator('input[name="consent"]').isChecked()).toBe(false);
    expect(repos.applications.get(id)!.status).toBe("Action Required");
    expect(repos.humanActions.openForApplication(id)[0].type).toBe("legal_declaration");
    preparedSessions.delete(id);
  });

  it("stops at a CAPTCHA and asks for help", async () => {
    const { repos, files, id } = await setup("/captcha");
    const r = await new ApplicationPreparationAgent().run({ applicationId: id }, { repos, services: { browser, files }, trigger: "test" });
    expect(r.humanAction?.actionType).toBe("captcha");
    expect(repos.applications.get(id)!.status).toBe("Action Required");
  });

  it("marks closed listings and does not proceed", async () => {
    const { repos, files, id } = await setup("/closed");
    const r = await new ApplicationPreparationAgent().run({ applicationId: id }, { repos, services: { browser, files }, trigger: "test" });
    expect(r.output!.outcome).toBe("closed");
    expect(repos.applications.get(id)!.status).toBe("Rejected");
  });

  it("refuses to fill a page for a different job", async () => {
    const { repos, files, id } = await setup("/other");
    const r = await new ApplicationPreparationAgent().run({ applicationId: id }, { repos, services: { browser, files }, trigger: "test" });
    expect(r.humanAction?.actionType).toBe("automation_unsupported");
  });

  it("LinkedIn: prepares a kit without opening the site", async () => {
    const { repos, files, id } = await setup("/clean", "linkedin");
    const r = await new ApplicationPreparationAgent().run({ applicationId: id }, { repos, services: { browser, files }, trigger: "test" });
    expect(r.output!.outcome).toBe("kit_ready");
    const action = repos.humanActions.openForApplication(id)[0];
    expect(action.type).toBe("user_submit_required");
    expect(JSON.stringify(action.details)).toContain("Immediate (0 days)");
  });
});
