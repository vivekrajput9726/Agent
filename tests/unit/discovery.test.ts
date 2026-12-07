import { describe, expect, it } from "vitest";
import { JobDiscoveryAgent } from "@/agents/discovery";
import { mapAshbyJob, ashbySource } from "@/integrations/platforms/ashby";
import { greenhouseSource } from "@/integrations/platforms/greenhouse";
import { leverSource, mapLeverPosting, type LeverPosting } from "@/integrations/platforms/lever";
import { indeedEmailSource, linkedinEmailSource, naukriEmailSource, unwrapRedirect } from "@/integrations/platforms/emailAlerts";
import { jobFromHtml } from "@/automation/capture";
import { preFilter } from "@/services/discovery/filters";
import { SEED_PROFILE } from "@/types/profile";
import type { MailboxReader } from "@/integrations/email/types";
import { ashbyBoard, greenhouseBoard, greenhouseJobs, leverPostings } from "../fixtures/ats";
import { indeedAlert, linkedinAlert, naukriAlert } from "../fixtures/emails";
import { makeJob, memoryRepos } from "../helpers";

function fakeFetch(routes: Record<string, unknown>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    const key = Object.keys(routes).find((k) => url.startsWith(k) && (url === k || url.length - k.length < 40));
    const exact = routes[url] ?? (key ? routes[key] : undefined);
    if (exact === undefined) return new Response("not found", { status: 404 });
    return new Response(JSON.stringify(exact), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

const fetchImpl = fakeFetch({
  "https://boards-api.greenhouse.io/v1/boards/acme": greenhouseBoard,
  "https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true": greenhouseJobs,
  "https://api.lever.co/v0/postings/bharatpay?mode=json": leverPostings,
  "https://api.ashbyhq.com/posting-api/job-board/kite?includeCompensation=true": ashbyBoard,
});

describe("ATS mappers", () => {
  it("maps Greenhouse jobs including double-escaped HTML", async () => {
    const { jobs, errors } = await greenhouseSource.discover(["acme"], fetchImpl);
    expect(errors).toEqual([]);
    const fe = jobs.find((j) => j.title.startsWith("Frontend"))!;
    expect(fe.companyName).toBe("Acme Software");
    expect(fe.description).toContain("Build reusable components");
    expect(fe.description).not.toContain("<");
    expect(fe.workMode).toBe("hybrid");
    expect(fe.requiredExperience).toMatchObject({ minYears: 2, maxYears: 4 });
  });
  it("maps Lever postings with salary range", () => {
    const j = mapLeverPosting("bharatpay", leverPostings[0] as LeverPosting);
    expect(j.workMode).toBe("remote");
    expect(j.salary).toMatchObject({ disclosed: true, minLpa: 14, maxLpa: 20 });
    expect(j.requiredExperience?.minYears).toBe(3);
  });
  it("maps Ashby compensation", () => {
    const j = mapAshbyJob("kite", ashbyBoard.jobs[0] as Parameters<typeof mapAshbyJob>[1]);
    expect(j.salary).toMatchObject({ minLpa: 10, maxLpa: 16 });
    expect(j.workMode).toBe("hybrid");
  });
  it("reports a missing board as an error without failing the run", async () => {
    const res = await ashbySource.discover(["nope"], fetchImpl);
    expect(res.jobs).toEqual([]);
    expect(res.errors[0]).toMatch(/ashby:nope/);
  });
});

describe("alert email parsing", () => {
  it("LinkedIn: one job per job id, ignores generic links", () => {
    const jobs = linkedinEmailSource.parse(linkedinAlert);
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({ externalJobId: "4123456789", title: "React.js Developer", companyName: "Globex Technologies", workMode: "hybrid", descriptionComplete: false });
    expect(jobs[0].url).toBe("https://www.linkedin.com/jobs/view/4123456789");
  });
  it("Naukri: unwraps click tracking and reads salary/experience", () => {
    const [j] = naukriEmailSource.parse(naukriAlert);
    expect(j).toMatchObject({ externalJobId: "061226500123", companyName: "Umbrella Corp", location: "Pune" });
    expect(j.salary).toMatchObject({ minLpa: 12, maxLpa: 18 });
    expect(j.requiredExperience).toMatchObject({ minYears: 3, maxYears: 6 });
  });
  it("Indeed: reads jk id", () => {
    const [j] = indeedEmailSource.parse(indeedAlert);
    expect(j).toMatchObject({ externalJobId: "0123456789abcdef", companyName: "Hooli India", title: "Software Developer - React" });
    expect(j.salary.disclosed).toBe(true);
  });
  it("unwraps nested redirects", () => {
    expect(unwrapRedirect("https://t.example/c?u=https%3A%2F%2Fx.example%2Fjob%3Fid%3D1")).toBe("https://x.example/job?id=1");
  });
});

describe("assisted capture", () => {
  it("reads schema.org JobPosting JSON-LD", () => {
    const html = `<html><head><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org", "@type": "JobPosting", title: "React Developer", description: "<p>Build UIs with React and TypeScript. 2+ years.</p>".repeat(6),
      hiringOrganization: { "@type": "Organization", name: "Vandelay Industries" }, datePosted: "2026-12-01",
      jobLocation: [{ "@type": "Place", address: { addressLocality: "Surat", addressRegion: "Gujarat", addressCountry: "IN" } }],
      baseSalary: { currency: "INR", value: { minValue: 1200000, maxValue: 1500000, unitText: "YEAR" } }, employmentType: "FULL_TIME",
    })}</script></head></html>`;
    const j = jobFromHtml("https://www.naukri.com/job-listings-react-developer-vandelay-surat-2-to-5-years-011226901234", html)!;
    expect(j).toMatchObject({ platform: "naukri", externalJobId: "011226901234", companyName: "Vandelay Industries", descriptionComplete: true });
    expect(j.salary).toMatchObject({ minLpa: 12, maxLpa: 15 });
  });
});

describe("pre-filter", () => {
  it("keeps target roles in India/remote and drops others", () => {
    expect(preFilter(makeJob(), SEED_PROFILE, 2).keep).toBe(true);
    expect(preFilter(makeJob({ title: "Engineering Manager" }), SEED_PROFILE, 2).keep).toBe(false);
    expect(preFilter(makeJob({ location: "Remote - US", workMode: "remote" }), SEED_PROFILE, 2).keep).toBe(false);
    expect(preFilter(makeJob({ location: "Remote (India)", workMode: "remote" }), SEED_PROFILE, 2).keep).toBe(true);
    expect(preFilter(makeJob({ location: "Berlin, Germany", workMode: "onsite" }), SEED_PROFILE, 2).keep).toBe(false);
    expect(preFilter(makeJob({ requiredExperience: { minYears: 8, maxYears: null, raw: "8+" } }), SEED_PROFILE, 2).keep).toBe(false);
  });
});

describe("JobDiscoveryAgent", () => {
  it("collects from APIs and alert emails, filters, stores and de-duplicates", async () => {
    const { repos } = memoryRepos();
    const s = repos.settings.get();
    repos.settings.save({ ...s, atsBoards: { greenhouse: ["acme"], lever: ["bharatpay"], ashby: ["kite"] } });
    const mailbox: MailboxReader = { fetchSince: async () => [linkedinAlert, naukriAlert, indeedAlert] };
    const agent = new JobDiscoveryAgent();

    const r1 = await agent.run({ fetchImpl }, { repos, services: { email: mailbox }, trigger: "test" });
    expect(r1.ok).toBe(true);
    // greenhouse 1 kept (manager + US-remote filtered), lever 1 kept (golang filtered), ashby 1, emails 2+1+1
    expect(r1.output!.inserted).toHaveLength(7);
    expect(r1.output!.filteredOut.map((f) => f.title)).toEqual(expect.arrayContaining(["Engineering Manager", "Senior Frontend Engineer", "Backend Engineer (Golang)"]));

    const r2 = await agent.run({ fetchImpl }, { repos, services: { email: mailbox }, trigger: "test" });
    expect(r2.output!.inserted).toHaveLength(0); // emails already processed, API jobs are duplicates
    expect(r2.output!.duplicates).toBe(3);
    expect(repos.agentLogs.recentRuns(5)[0].status).toBe("succeeded");
  });
});

import { boardFromUrl } from "@/integrations/platforms/boards";
describe("board tokens from URLs", () => {
  it.each([
    ["https://job-boards.greenhouse.io/easyship/jobs/4574454006", "greenhouse", "easyship"],
    ["https://boards.greenhouse.io/embed/job_board?for=acme", "greenhouse", "acme"],
    ["https://jobs.lever.co/100ms/b55ab086-5f57", "lever", "100ms"],
    ["https://jobs.ashbyhq.com/kite/e7f8", "ashby", "kite"],
  ])("%s", (url, platform, board) => {
    expect(boardFromUrl(url)).toEqual({ platform, board });
  });
  it("rejects other hosts", () => expect(boardFromUrl("https://example.com/jobs/1")).toBeNull());
});
