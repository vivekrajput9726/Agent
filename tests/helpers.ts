import { openDatabase } from "@/database/db";
import { createSqliteRepositories } from "@/database/repositories/sqlite";
import type { DiscoveredJob } from "@/types/domain";

export function memoryRepos() {
  const db = openDatabase(":memory:");
  return { db, repos: createSqliteRepositories(db) };
}

export function makeJob(overrides: Partial<DiscoveredJob> = {}): DiscoveredJob {
  return {
    platform: "greenhouse",
    externalJobId: "123",
    url: "https://boards.greenhouse.io/acme/jobs/123",
    applyUrl: "https://boards.greenhouse.io/acme/jobs/123#app",
    companyName: "Acme Pvt Ltd",
    companyInfo: null,
    title: "Frontend Engineer",
    description: "We use React, TypeScript and Next.js. 2-4 years of experience.",
    descriptionComplete: true,
    location: "Bengaluru, India",
    workMode: "hybrid",
    salary: { minLpa: null, maxLpa: null, currency: "INR", raw: null, disclosed: false },
    requiredExperience: { minYears: 2, maxYears: 4, raw: "2-4 years" },
    employmentType: "Full-time",
    postedAt: null,
    source: "test",
    ...overrides,
  };
}
