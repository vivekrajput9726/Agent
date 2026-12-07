/**
 * API responses shaped after the public docs:
 * - Greenhouse: https://developers.greenhouse.io/job-board.html
 * - Lever: https://github.com/lever/postings-api
 * - Ashby: https://developers.ashbyhq.com/docs/public-job-posting-api
 * Companies and jobs are fictional.
 */
export const greenhouseBoard = { name: "Acme Software" };
export const greenhouseJobs = {
  jobs: [
    {
      id: 4001, internal_job_id: 1, title: "Frontend Engineer (React)", updated_at: "2026-12-06T10:00:00Z", requisition_id: "R1", language: "en",
      absolute_url: "https://boards.greenhouse.io/acme/jobs/4001", location: { name: "Bengaluru, India (Hybrid)" }, metadata: null,
      content: "&lt;p&gt;We are looking for a Frontend Engineer with 2-4 years of experience in React, TypeScript and Next.js.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Build reusable components with Tailwind CSS&lt;/li&gt;&lt;li&gt;Write tests with Jest and Playwright&lt;/li&gt;&lt;/ul&gt;&lt;p&gt;Experience with design systems is a plus. We work in a hybrid model from our Bengaluru office.&lt;/p&gt;",
      departments: [{ id: 1, name: "Engineering", parent_id: null, child_ids: [] }], offices: [{ id: 1, name: "Bengaluru", location: "Bengaluru, India", parent_id: null, child_ids: [] }],
    },
    {
      id: 4002, internal_job_id: 2, title: "Engineering Manager", updated_at: "2026-12-06T10:00:00Z", requisition_id: "R2", language: "en",
      absolute_url: "https://boards.greenhouse.io/acme/jobs/4002", location: { name: "Bengaluru, India" }, metadata: null,
      content: "&lt;p&gt;Lead a team. 10+ years of experience.&lt;/p&gt;", departments: [], offices: [],
    },
    {
      id: 4003, internal_job_id: 3, title: "Senior Frontend Engineer", updated_at: "2026-12-06T10:00:00Z", requisition_id: "R3", language: "en",
      absolute_url: "https://boards.greenhouse.io/acme/jobs/4003", location: { name: "Remote - US" }, metadata: null,
      content: "&lt;p&gt;Remote in the United States only. 5+ years React.&lt;/p&gt;", departments: [], offices: [],
    },
  ],
  meta: { total: 3 },
};

export const leverPostings = [
  {
    id: "a1b2c3", text: "Software Engineer - Frontend", hostedUrl: "https://jobs.lever.co/bharatpay/a1b2c3", applyUrl: "https://jobs.lever.co/bharatpay/a1b2c3/apply",
    createdAt: 1764950400000, workplaceType: "remote", country: "IN",
    categories: { team: "Web", department: "Engineering", location: "Remote, India", allLocations: ["Remote, India"], commitment: "Full-time" },
    descriptionPlain: "Join our web team building a payments dashboard used by thousands of merchants. You will own features end to end.",
    lists: [{ text: "Requirements", content: "<li>3+ years of experience with React and TypeScript</li><li>Experience with Redux Toolkit or Zustand</li><li>Comfortable with REST APIs and Node.js</li>" }],
    additionalPlain: "Compensation: 14-20 LPA.",
    salaryRange: { min: 1400000, max: 2000000, currency: "INR", interval: "per-year-salary" },
  },
  {
    id: "d4e5f6", text: "Backend Engineer (Golang)", hostedUrl: "https://jobs.lever.co/bharatpay/d4e5f6", applyUrl: "https://jobs.lever.co/bharatpay/d4e5f6/apply",
    workplaceType: "onsite", categories: { location: "Mumbai", commitment: "Full-time" }, descriptionPlain: "Go services.", lists: [],
  },
];

export const ashbyBoard = {
  apiVersion: "1",
  jobs: [
    {
      id: "e7f8", title: "Product Engineer, Frontend", location: "Pune, India", secondaryLocations: [{ location: "Remote (India)" }], department: "Engineering", team: "Product",
      isRemote: true, workplaceType: "Hybrid", descriptionHtml: "<p>...</p>",
      descriptionPlain: "We need a product engineer comfortable with Next.js, React and TypeScript. 2-5 years of experience building SaaS dashboards. Bonus: AI-assisted development with tools like Claude Code or Cursor.",
      publishedAt: "2026-12-05T08:00:00Z", employmentType: "FullTime", jobUrl: "https://jobs.ashbyhq.com/kite/e7f8", applyUrl: "https://jobs.ashbyhq.com/kite/e7f8/application", isListed: true,
      compensation: { compensationTierSummary: "₹10L – ₹16L", summaryComponents: [{ compensationType: "Salary", interval: "1 YEAR", currencyCode: "INR", minValue: 1000000, maxValue: 1600000 }] },
    },
  ],
};
