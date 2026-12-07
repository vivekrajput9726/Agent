# Job Application Agent

A personal, self-hosted agent that finds software jobs in India and remote roles, scores them against
your verified profile, tailors your resume per job, fills applications, verifies submissions and tracks
everything in one dashboard.

Read [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the design and the platform access policy.

## What it does, and what it will not do

| Source | How jobs are found | How applications happen |
|---|---|---|
| Greenhouse, Lever, Ashby company boards | Official public job-board APIs | The agent fills the form. It submits on its own only if you turn on autonomous submission and every safety check passes. Otherwise you approve it. |
| LinkedIn, Naukri, Indeed | Job-alert emails you already receive, read over read-only IMAP | The agent never opens or types into these sites (their terms forbid automation). It prepares a kit (tailored resume and answers) and you apply yourself, then click "I've applied". |
| Any other careers page | You paste the link or the job description | The agent fills the form in a visible browser and you press submit. |

The agent never bypasses CAPTCHA, MFA, bot checks or login walls. It never invents experience,
skills, salary history or notice periods, never ticks legal or consent boxes, and never submits with
an unanswered required question. When it can't do one of these, it hands the job to you under "Needs you".

## Setup

Requirements: Node.js 22+, Google Chrome (or Playwright's Chromium), and a machine that stays on during
your scheduled run times.

```bash
npm install
cp .env.example .env.local
npm run gen:key                 # paste the output into SESSION_ENCRYPTION_KEY
```

Then fill in `.env.local`:

1. **Claude access.** The simplest option is `ant auth login` (browser sign-in to a Claude Console
   account), run once on this machine. Or create an API key in the Claude Console and set
   `ANTHROPIC_API_KEY`. Without either, set `CLAUDE_ENABLED=false`. Matching then falls back to
   rule-based scoring, and resume tailoring only reorders your existing content.
2. **DASHBOARD_PASSWORD**, at least 12 characters. Required in production.
3. **Browser.** Run `npx playwright install chromium`, or set `BROWSER_EXECUTABLE_PATH` to Chrome.
4. **Job alerts (optional).** Create LinkedIn, Naukri and Indeed job alerts that go to one mailbox, then
   set the `IMAP_*` variables. For Gmail, turn on 2-step verification and create an app password. Never
   use your main password. The agent opens the mailbox read-only.
5. **Daily summary email (optional).** Set the `SMTP_*` variables. For Gmail use `smtp.gmail.com`, port 587,
   and an app password.

## Run it

```bash
npm run build && npm start      # dashboard on http://localhost:3000 (npm run dev while developing)
npm run worker                  # second terminal: scheduler, agents and the browser
```

Both processes must be running. The dashboard only queues work, and the worker does it.

First run:

1. Open **Resumes** and upload your resume (PDF or DOCX, under 5 MB). The worker extracts it and checks
   every fact against the original text.
2. Open **Candidate Profile**. Check every field, fill in what's empty, and tick "I confirm this profile is
   accurate". The agent won't apply anywhere until you do.
3. Open **Settings**. Add company job-board URLs (Greenhouse, Lever or Ashby), check the schedule (default
   9:00, 14:00 and 19:00 IST) and set the daily limit.
4. Click **Run discovery now** on the Overview page.

Autonomous submission is off by default. Leave it off until you have reviewed a few prepared applications.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `npm start` | Dashboard (development / production) |
| `npm run worker` | Background worker: schedules, commands, agents |
| `npm test` | Unit and integration tests (integration tests need Chrome) |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint |
| `npm run gen:key` | Generate a SESSION_ENCRYPTION_KEY |
| `npm run cli seed-resume <file>` | Load a resume from the command line |
| `npm run cli export-profile` / `import-profile <file>` | Back up or restore your profile as JSON |

## Security notes

- Secrets live only in `.env.local`, which git ignores. The browser bundle contains no keys and no
  personal data.
- `DATA_DIR` holds your database, resumes, screenshots and browser sign-ins. Files are created owner-only
  (0600/0700). Back it up, and don't sync it to a shared folder.
- The dashboard is meant for `localhost`. To reach it from another device, put it behind HTTPS (for
  example Tailscale or a reverse proxy). Sessions are signed cookies that last 7 days, and changing the
  password signs everyone out. Five wrong passwords lock the login for 15 minutes.
- Every action you take in the dashboard and every submission the agent makes is written to the audit log
  (Agent Monitoring).
- Logs redact contact details, passwords, cookies and API keys.

## Known limitations

- The Greenhouse, Lever and Ashby APIs and the Claude API were tested against recorded fixtures and a fake
  model, not live, because the build environment had no access to them. Run discovery once and check the
  results before you trust the agent with autonomous submission.
- Real ATS forms vary. Custom widgets such as typeahead locations or multi-step wizards can't always be
  filled, and the agent hands those to you.
- Job-alert email layouts change without notice. If a platform's alerts stop showing up, check Agent
  Monitoring for parse errors.
- Teasers from job-alert emails rarely include the full description. Paste it on the job page for an
  accurate score.
